const { pool } = require('../config/database');
const revisions = require('./pageRevisions.model');
const { parseDatabaseJson, parseSnapshot } = require('../utils/databaseJson');

// CMS document IDs are the only runtime identity for the Page Builder.  A
// legacy WordPress page ID is kept solely as an adoption/migration reference.
const documentById = async (documentId) => {
  const [[document]] = await pool.execute(
    'SELECT * FROM admin_page_documents WHERE id=? AND is_trashed=0',
    [documentId],
  );
  return document || null;
};

const documentByLegacyPageId = async (legacyPageId) => {
  const [[document]] = await pool.execute(
    'SELECT * FROM admin_page_documents WHERE legacy_wp_page_id=? AND is_trashed=0',
    [legacyPageId],
  );
  return document || null;
};

// This is intentionally the only operation that may create an overlay for a
// WordPress page.  Read requests never adopt legacy pages implicitly.
const adoptLegacyDocument = async (legacyPageId, adminId) => {
  const existing = await documentByLegacyPageId(legacyPageId);
  if (existing) return existing;

  const [[page]] = await pool.execute(
    "SELECT ID id, post_title title, post_name slug FROM wp_posts WHERE ID=? AND post_type='page' AND post_status NOT IN ('trash','auto-draft')",
    [legacyPageId],
  );
  if (!page) return null;

  await pool.execute(
    'INSERT IGNORE INTO admin_page_documents(legacy_wp_page_id,title,slug,created_by) VALUES(?,?,?,?)',
    [page.id, page.title, page.slug, adminId],
  );
  return documentByLegacyPageId(legacyPageId);
};

// Explicit, draft-only migration for eligible legacy pages.  It never changes
// wp_posts and does not create a public snapshot; publication remains an admin
// decision after visual verification.
const migrateLegacyDocument = async (legacyPageId, adminId) => withTransaction(async (connection) => {
  const [[page]] = await connection.execute(
    "SELECT ID id,post_title title,post_name slug,post_content content,post_excerpt excerpt FROM wp_posts WHERE ID=? AND post_type='page' AND post_status='publish'",
    [legacyPageId],
  );
  if (!page) return null;
  let [[document]] = await connection.execute('SELECT * FROM admin_page_documents WHERE legacy_wp_page_id=? AND is_trashed=0', [legacyPageId]);
  if (!document) {
    await connection.execute('INSERT INTO admin_page_documents(legacy_wp_page_id,title,slug,description,status,created_by) VALUES(?,?,?,?,\'draft\',?)', [page.id, page.title, page.slug, page.excerpt || null, adminId]);
    [[document]] = await connection.execute('SELECT * FROM admin_page_documents WHERE legacy_wp_page_id=? AND is_trashed=0', [legacyPageId]);
  }
  const [[existing]] = await connection.execute('SELECT COUNT(*) count FROM admin_page_sections WHERE document_id=?', [document.id]);
  if (Number(existing.count) > 0) return { document, created: false, sectionCount: Number(existing.count) };
  const html = String(page.content || '')
    .replace(/https?:\/\/[^/]+\/(?:wordpress\/)?wp-content\/uploads\//gi, '/uploads/')
    .replace(/\[give_form[^\]]*\]/gi, '<p><strong>Online donation form:</strong> The original Give form remains unchanged. <a href="/donate-to-sukachi-sawali-welfare-foundation/">Continue to Donate Now</a> to use the active independent donation journey.</p>');
  await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,is_active,content,style,advanced,created_by,updated_by) VALUES(?,\'rich-text\',1,1,?,?,?, ?,?)', [document.id, JSON.stringify({ widgets: [{ id: 'legacy-rich-text', type: 'text-editor', source: 'legacy-wordpress-migration', content: { richText: html } }] }), JSON.stringify({ maxWidth: '1213px' }), JSON.stringify({}), adminId, adminId]);
  await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [document.id]);
  const [[savedDocument]] = await connection.execute('SELECT * FROM admin_page_documents WHERE id=?', [document.id]);
  return { document: savedDocument, created: true, sectionCount: 1 };
});

const comparable = (section) => ({
  section_type: section.section_type,
  section_order: Number(section.section_order),
  is_active: Number(section.is_active),
  content: parseDatabaseJson(section.content, { field: 'section content', fallback: {} }),
  style: parseDatabaseJson(section.style, { field: 'section style', fallback: {} }),
  advanced: parseDatabaseJson(section.advanced, { field: 'section advanced settings', fallback: {} }),
});

// Publishing state is derived from the latest immutable published snapshot;
// it is never stored on a section, so draft edits cannot change live content.
const sections = async (documentId) => {
  const [rows] = await pool.execute('SELECT * FROM admin_page_sections WHERE document_id=? ORDER BY section_order', [documentId]);
  const [[published]] = await pool.execute("SELECT snapshot FROM admin_page_revisions WHERE document_id=? AND revision_type='published' ORDER BY id DESC LIMIT 1", [documentId]);
  if (!published) return rows.map((section) => ({ ...section, publishing_status: 'draft' }));
  const snapshotSections = parseDatabaseJson(parseSnapshot(published.snapshot).sections, { field: 'published snapshot sections', expected: 'array', required: true });
  return rows.map((section, index) => {
    const before = snapshotSections[index];
    const unchanged = before && JSON.stringify(comparable(section)) === JSON.stringify(comparable(before));
    return { ...section, publishing_status: unchanged ? 'published' : index >= snapshotSections.length ? 'draft' : 'modified' };
  });
};

const withTransaction = async (work) => {
  const connection = await pool.getConnection();
  try { await connection.beginTransaction(); const result = await work(connection); await connection.commit(); return result; }
  catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
};
const lockDraftDocument = async (connection, documentId) => {
  const [[document]] = await connection.execute('SELECT id,version FROM admin_page_documents WHERE id=? AND is_trashed=0 FOR UPDATE', [documentId]);
  return document || null;
};

const create = (documentId, payload, adminId) => withTransaction(async (connection) => {
  if (!await lockDraftDocument(connection, documentId)) throw Error('Document not found');
  await revisions.readSnapshot(connection, documentId, adminId, 'Before creating section');
  const [[position]] = await connection.execute('SELECT COALESCE(MAX(section_order),0)+1 n FROM admin_page_sections WHERE document_id=? FOR UPDATE', [documentId]);
  const [result] = await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,content,style,advanced,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?)', [documentId, payload.sectionType, position.n, JSON.stringify(payload.content || {}), JSON.stringify(payload.style || {}), JSON.stringify(payload.advanced || {}), adminId, adminId]);
  await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [documentId]);
  return result.insertId;
});

const update = async (id, payload, adminId) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[location]] = await connection.execute('SELECT document_id FROM admin_page_sections WHERE id=?', [id]);
    if (!location || !await lockDraftDocument(connection, location.document_id)) { await connection.rollback(); return { affectedRows: 0 }; }
    const [[section]] = await connection.execute('SELECT id, document_id, version FROM admin_page_sections WHERE id=? AND document_id=? FOR UPDATE', [id, location.document_id]);
    if (!section || Number(section.version) !== Number(payload.version)) { await connection.rollback(); return { affectedRows: 0 }; }
    await revisions.readSnapshot(connection, section.document_id, adminId, 'Before updating section');
    const [result] = await connection.execute('UPDATE admin_page_sections SET content=?,style=?,advanced=?,is_active=?,version=version+1,updated_by=? WHERE id=? AND version=?', [JSON.stringify(payload.content || {}), JSON.stringify(payload.style || {}), JSON.stringify(payload.advanced || {}), payload.isActive ? 1 : 0, adminId, id, payload.version]);
    await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [section.document_id]);
    await connection.commit(); return result;
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
};

const remove = (id, adminId) => withTransaction(async (connection) => {
  const [[location]] = await connection.execute('SELECT document_id FROM admin_page_sections WHERE id=?', [id]);
  if (!location || !await lockDraftDocument(connection, location.document_id)) return { affectedRows: 0 };
  const [[section]] = await connection.execute('SELECT id, document_id FROM admin_page_sections WHERE id=? AND document_id=? FOR UPDATE', [id, location.document_id]);
  if (!section) return { affectedRows: 0 };
  await revisions.readSnapshot(connection, section.document_id, adminId, 'Before deleting section');
  const [result] = await connection.execute('DELETE FROM admin_page_sections WHERE id=?', [id]);
  await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [section.document_id]);
  return result;
});

const duplicate = (id, adminId) => withTransaction(async (connection) => {
  const [[location]] = await connection.execute('SELECT document_id FROM admin_page_sections WHERE id=?', [id]);
  if (!location || !await lockDraftDocument(connection, location.document_id)) return null;
  const [[section]] = await connection.execute('SELECT * FROM admin_page_sections WHERE id=? AND document_id=? FOR UPDATE', [id, location.document_id]);
  if (!section) return null;
  await revisions.readSnapshot(connection, section.document_id, adminId, 'Before duplicating section');
  const [[position]] = await connection.execute('SELECT COALESCE(MAX(section_order),0)+1 n FROM admin_page_sections WHERE document_id=? FOR UPDATE', [section.document_id]);
  const json = (value, field) => value == null ? value : JSON.stringify(parseDatabaseJson(value, { field }));
  const [result] = await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,is_active,content,style,advanced,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?)', [section.document_id, section.section_type, position.n, section.is_active, json(section.content, 'section content'), json(section.style, 'section style'), json(section.advanced, 'section advanced settings'), adminId, adminId]);
  await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [section.document_id]);
  return result.insertId;
});

const SECTION_ORDER_LIMITS = Object.freeze({ tinyint: 127, smallint: 32767, mediumint: 8388607, int: 2147483647, bigint: Number.MAX_SAFE_INTEGER });
const orderColumnLimit = async (connection) => {
  const [[column]] = await connection.execute("SELECT data_type,column_type FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='admin_page_sections' AND column_name='section_order'");
  const type = String(column?.data_type || 'int').toLowerCase(); const base = SECTION_ORDER_LIMITS[type] || SECTION_ORDER_LIMITS.int;
  return /unsigned/i.test(String(column?.column_type || '')) ? (type === 'bigint' ? Number.MAX_SAFE_INTEGER : (base * 2) + 1) : base;
};
const reorderError = (code, message) => { const error = new Error(message); error.code = code; return error; };
const semantic = (section) => parseDatabaseJson(section.advanced, { field: 'section advanced settings', fallback: {} })?.cmsSemantic || null;
// A semantic parent composition must remain ahead of, and contiguous with,
// its descendants. Sibling order may change, but a child cannot be moved into
// another composition through a direct API request.
const validateSemanticCompositionOrder = (rows, ids) => {
  const byId = new Map(rows.map((row) => [Number(row.id), { row, meta: semantic(row) }]));
  const byRole = new Map([...byId.values()].filter((item) => item.meta?.role).map((item) => [item.meta.role, item]));
  const rootFor = (item) => { const seen = new Set(); let current = item; while (current?.meta?.parentSectionId) { if (seen.has(current.meta.role)) return null; seen.add(current.meta.role); current = byRole.get(current.meta.parentSectionId); } return current?.meta?.role || null; };
  const roots = ids.map((id) => rootFor(byId.get(Number(id)))).filter(Boolean);
  const visited = new Set();
  for (const root of roots) { if (visited.has(root)) continue; visited.add(root); const first = roots.indexOf(root); const last = roots.lastIndexOf(root); for (let index = first; index <= last; index += 1) if (roots[index] !== root) throw reorderError('INVALID_SEMANTIC_ORDER', 'Sections from different Homepage compositions cannot be interleaved.'); }
  ids.forEach((id, index) => { const item = byId.get(Number(id)); const parentRole = item?.meta?.parentSectionId; if (parentRole) { const parentIndex = ids.findIndex((candidate) => byId.get(Number(candidate))?.meta?.role === parentRole); if (parentIndex < 0 || parentIndex >= index) throw reorderError('INVALID_SEMANTIC_ORDER', 'A nested section must remain after its parent composition.'); } });
};

// `uq_section_order(document_id, section_order)` is intentionally retained.
// Every row is first moved above the current maximum, then placed in its final
// position. This prevents an adjacent swap from ever occupying another row's
// unique final order inside the transaction.
const reorder = (documentId, ids, adminId, expectedDocumentVersion) => withTransaction(async (connection) => {
  const id = Number(documentId);
  if (!Number.isSafeInteger(id) || id < 1 || !Array.isArray(ids)) throw reorderError('INVALID_SECTION_ORDER', 'Section IDs are required.');
  const [[document]] = await connection.execute('SELECT id,version FROM admin_page_documents WHERE id=? AND is_trashed=0 FOR UPDATE', [id]);
  if (!document) throw reorderError('DOCUMENT_NOT_FOUND', 'Page not found.');
  if (expectedDocumentVersion !== undefined && expectedDocumentVersion !== null && Number(document.version) !== Number(expectedDocumentVersion)) throw reorderError('DOCUMENT_VERSION_CONFLICT', 'Page changed elsewhere. Reload and try again.');
  const [current] = await connection.execute('SELECT id,section_order,advanced FROM admin_page_sections WHERE document_id=? ORDER BY section_order,id FOR UPDATE', [id]);
  const submittedIds = ids.map(Number);
  const currentIds = current.map((section) => Number(section.id));
  if (!submittedIds.every((sectionId) => Number.isSafeInteger(sectionId) && sectionId > 0) || currentIds.length !== submittedIds.length || new Set(submittedIds).size !== submittedIds.length || submittedIds.some((sectionId) => !currentIds.includes(sectionId))) throw reorderError('INVALID_SECTION_ORDER', 'Section IDs must be a complete, unique ordering for this page.');
  validateSemanticCompositionOrder(current, submittedIds);
  if (currentIds.every((sectionId, index) => sectionId === submittedIds[index])) return { changed: false, version: Number(document.version) };
  const maximum = current.reduce((highest, section) => Math.max(highest, Number(section.section_order)), 0);
  const temporaryStart = maximum + 1; const limit = await orderColumnLimit(connection);
  if (!Number.isSafeInteger(temporaryStart) || temporaryStart + current.length - 1 > limit) throw reorderError('SECTION_ORDER_CAPACITY', 'Unable to reserve a safe temporary section order range.');
  await revisions.readSnapshot(connection, id, adminId, 'Before reordering sections');
  for (let index = 0; index < current.length; index += 1) await connection.execute('UPDATE admin_page_sections SET section_order=? WHERE id=? AND document_id=?', [temporaryStart + index, current[index].id, id]);
  for (let index = 0; index < submittedIds.length; index += 1) await connection.execute('UPDATE admin_page_sections SET section_order=?,version=version+1,updated_by=? WHERE id=? AND document_id=?', [index + 1, adminId, submittedIds[index], id]);
  await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [id]);
  return { changed: true, version: Number(document.version) + 1 };
});

module.exports = {
  adoptLegacyDocument,
  migrateLegacyDocument,
  create,
  documentById,
  documentByLegacyPageId,
  duplicate,
  remove,
  reorder,
  sections,
  update,
};
