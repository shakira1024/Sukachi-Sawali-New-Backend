const { pool } = require('../config/database');
const env = require('../config/env');
const revisions = require('./pageRevisions.model');

const DOCUMENT_ID = 129;
const { parseDatabaseJson, parseSnapshot } = require('../utils/databaseJson');
const parse = (value, fallback = {}) => parseDatabaseJson(value, { fallback });
const mediaUrl = (path) => path ? `${env.media.publicBaseUrl}/${String(path).replaceAll('\\', '/')}` : null;
const memberWidget = (section) => (parse(section.content).widgets || []).find((widget) => widget.type === 'services-grid' || widget.source === 'elementskit-image-box');
// Page Builder edits rich-text widgets through `richText`. The legacy
// `description` value is retained for migration compatibility, but must not
// override newer editor content in the public presentation.
const richTextToDisplayText = (value) => String(value || '')
  .replace(/<\s*br\s*\/?>/gi, '\n')
  .replace(/<\s*\/p\s*>/gi, '\n\n')
  .replace(/<[^>]*>/g, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();
const descriptions = (sections) => sections.filter((section) => section.section_type === 'rich-text').flatMap((section) => (parse(section.content).widgets || [])
  .map((widget) => richTextToDisplayText(widget.content?.richText) || widget.content?.description)
  .filter(Boolean));

function presentation(document, rows, published = false) {
  const sections = rows.map((section) => ({ ...section, content: parse(section.content), style: parse(section.style), advanced: parse(section.advanced) }));
  const heading = sections.find((section) => section.section_type === 'rich-text')?.content?.widgets?.find((widget) => widget.content?.heading)?.content || {};
  const bios = descriptions(sections);
  const members = sections.map((section) => ({ section, widget: memberWidget(section) })).filter(({ widget }) => widget).map(({ section, widget }, index) => {
    const content = widget.content || {};
    const meta = content.teamMember || {};
    const image = content.image || {};
    return { id: Number(section.id ?? section.section_order ?? index + 1), version: Number(section.version), order: Number(meta.order ?? section.section_order), active: Boolean(section.is_active), name: content.heading || '', designation: content.description || '', description: meta.description || bios[index] || '', mediaId: image.mediaId || null, imageUrl: image.url || null, imageAlt: image.alt || image.altText || content.heading || '' };
  }).sort((a, b) => a.order - b.order);
  return { id: Number(document.id), title: document.title, slug: document.slug, description: document.description || '', bannerTitle: heading.heading || document.title, bannerDescription: heading.description || '', bannerImageUrl: document.featured_storage_path ? mediaUrl(document.featured_storage_path) : null, featuredMediaId: document.featured_media_id || null, seoTitle: document.seo_title || '', metaDescription: document.meta_description || '', status: document.status, version: Number(document.version), published, members: published ? members.filter((member) => member.active) : members };
}

async function document(connection = pool) {
  const [[row]] = await connection.execute('SELECT d.*,m.storage_path featured_storage_path FROM admin_page_documents d LEFT JOIN cms_media_assets m ON m.id=d.featured_media_id AND m.is_trashed=0 WHERE d.id=? AND d.is_trashed=0', [DOCUMENT_ID]);
  return row || null;
}
async function rows(connection = pool) { return (await connection.execute('SELECT * FROM admin_page_sections WHERE document_id=? ORDER BY section_order,id', [DOCUMENT_ID]))[0]; }
async function mediaExists(connection, id) { if (!id) return null; const [[media]] = await connection.execute('SELECT id,storage_path FROM cms_media_assets WHERE id=? AND is_trashed=0', [id]); if (!media) { const error = new Error('Selected media is unavailable.'); error.code = 'MEDIA'; throw error; } return media; }
async function draft() { const [doc, sections] = await Promise.all([document(), rows()]); return doc ? presentation(doc, sections) : null; }

async function updatePage(input, adminId) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction(); const doc = await document(connection);
    if (!doc || Number(doc.version) !== Number(input.version)) throw Error('CONFLICT');
    await mediaExists(connection, input.featuredMediaId || null);
    await revisions.readSnapshot(connection, DOCUMENT_ID, adminId, 'Before updating Our Team page');
    await connection.execute('UPDATE admin_page_documents SET title=?,description=?,seo_title=?,meta_description=?,featured_media_id=?,version=version+1 WHERE id=?', [String(input.title || '').trim(), input.description || null, input.seoTitle || null, input.metaDescription || null, input.featuredMediaId || null, DOCUMENT_ID]);
    const [sections] = await connection.execute("SELECT * FROM admin_page_sections WHERE document_id=? AND section_type='rich-text' ORDER BY section_order,id LIMIT 1 FOR UPDATE", [DOCUMENT_ID]);
    if (sections[0]) { const content = parse(sections[0].content); const widget = (content.widgets || []).find((item) => item.content?.heading !== undefined); if (widget) { widget.content.heading = input.bannerTitle || input.title; widget.content.description = input.bannerDescription || ''; await connection.execute('UPDATE admin_page_sections SET content=?,version=version+1,updated_by=? WHERE id=?', [JSON.stringify(content), adminId, sections[0].id]); } }
    await connection.commit(); return draft();
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}

async function persistMembers(connection, sections, adminId, descriptionsById) {
  for (let index = 0; index < sections.length; index += 1) {
    const section = sections[index]; const content = parse(section.content); const widget = memberWidget(section); if (!widget) continue;
    widget.content.teamMember = { ...(widget.content.teamMember || {}), order: index + 1, description: descriptionsById.get(Number(section.id)) ?? widget.content.teamMember?.description ?? '' };
    await connection.execute('UPDATE admin_page_sections SET content=?,version=version+1,updated_by=? WHERE id=?', [JSON.stringify(content), adminId, section.id]);
  }
}
async function mutateMember(action, input, adminId) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction(); const doc = await document(connection);
    if (!doc || Number(doc.version) !== Number(input.documentVersion)) throw Error('CONFLICT');
    await revisions.readSnapshot(connection, DOCUMENT_ID, adminId, `Before ${action} Our Team member`);
    let memberSections = (await rows(connection)).filter((section) => memberWidget(section));
    const bios = descriptions(await rows(connection)); const byId = new Map(memberSections.map((section, index) => [Number(section.id), memberWidget(section).content?.teamMember?.description || bios[index] || '']));
    if (action === 'create') {
      await mediaExists(connection, input.mediaId); const [[position]] = await connection.execute('SELECT COALESCE(MAX(section_order),0)+1 n FROM admin_page_sections WHERE document_id=? FOR UPDATE', [DOCUMENT_ID]);
      const content = { widgets: [{ id: `team-${Date.now()}`, source: 'team-member', type: 'services-grid', content: { heading: input.name.trim(), description: input.designation.trim(), image: { mediaId: input.mediaId, url: mediaUrl((await mediaExists(connection, input.mediaId)).storage_path), alt: input.imageAlt || input.name.trim() }, teamMember: { description: input.description || '', order: memberSections.length + 1 } } }], importSource: 'admin-team-editor' };
      const [result] = await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,is_active,content,style,advanced,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?)', [DOCUMENT_ID, 'services-grid', position.n, input.active === false ? 0 : 1, JSON.stringify(content), '{}', '{}', adminId, adminId]); byId.set(Number(result.insertId), input.description || '');
    } else if (action === 'update') {
      const section = memberSections.find((item) => Number(item.id) === Number(input.id)); if (!section || Number(section.version) !== Number(input.version)) throw Error('CONFLICT'); await mediaExists(connection, input.mediaId); const content = parse(section.content); const widget = memberWidget(section); widget.content.heading = input.name.trim(); widget.content.description = input.designation.trim(); widget.content.image = { mediaId: input.mediaId, url: mediaUrl((await mediaExists(connection, input.mediaId)).storage_path), alt: input.imageAlt || input.name.trim() }; await connection.execute('UPDATE admin_page_sections SET content=?,is_active=?,version=version+1,updated_by=? WHERE id=?', [JSON.stringify(content), input.active ? 1 : 0, adminId, section.id]); byId.set(Number(section.id), input.description || '');
    } else if (action === 'delete') { const section = memberSections.find((item) => Number(item.id) === Number(input.id)); if (!section || Number(section.version) !== Number(input.version)) throw Error('CONFLICT'); await connection.execute('DELETE FROM admin_page_sections WHERE id=?', [section.id]); byId.delete(Number(section.id)); }
    else if (action === 'reorder') { const ids = input.memberIds.map(Number); if (ids.length !== memberSections.length || new Set(ids).size !== ids.length || ids.some((id) => !memberSections.some((section) => Number(section.id) === id))) throw Error('INVALID_ORDER'); memberSections = ids.map((id) => memberSections.find((section) => Number(section.id) === id)); }
    memberSections = (await rows(connection)).filter((section) => memberWidget(section)); if (action === 'reorder') memberSections = input.memberIds.map((id) => memberSections.find((section) => Number(section.id) === Number(id)));
    await persistMembers(connection, memberSections, adminId, byId); await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [DOCUMENT_ID]);
    await connection.commit(); return draft();
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}

async function published() { const connection = await pool.getConnection(); try { const doc = await document(connection); if (!doc || doc.status !== 'published') return null; const [[revision]] = await connection.execute("SELECT snapshot FROM admin_page_revisions WHERE document_id=? AND revision_type='published' ORDER BY id DESC LIMIT 1", [DOCUMENT_ID]); if (!revision) return null; const snapshot = parseSnapshot(revision.snapshot); const publishedDocument = { ...snapshot.document }; if (publishedDocument.featured_media_id) { const media = await mediaExists(connection, publishedDocument.featured_media_id); publishedDocument.featured_storage_path = media.storage_path; } return presentation(publishedDocument, snapshot.sections || [], true); } finally { connection.release(); } }
module.exports = { DOCUMENT_ID, draft, mutateMember, published, updatePage };
