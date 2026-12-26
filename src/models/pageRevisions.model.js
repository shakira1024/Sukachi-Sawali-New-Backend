const { pool } = require('../config/database');

const { parseDatabaseJson: parseJson, parseSnapshot } = require('../utils/databaseJson');

const readSnapshot = async (connection, documentId, adminId, description, revisionType = 'draft') => {
  const [[document]] = await connection.execute(
    'SELECT id, legacy_wp_page_id, title, slug, document_type, show_in_programmes_navigation, navigation_label, navigation_order, description, seo_title, meta_description, featured_media_id, is_trashed, status, published_at, published_by, version FROM admin_page_documents WHERE id = ? FOR UPDATE',
    [documentId],
  );
  if (!document) return null;

  const [sections] = await connection.execute(
    `SELECT section_type, section_order, is_active, content, style, advanced, version,
            created_by, updated_by, created_at, updated_at
     FROM admin_page_sections WHERE document_id = ? ORDER BY section_order FOR UPDATE`,
    [documentId],
  );
  const snapshot = {
    description,
    document,
    sections: sections.map((section) => ({
      ...section,
      content: parseJson(section.content),
      style: parseJson(section.style),
      advanced: parseJson(section.advanced),
    })),
  };
  const [result] = await connection.execute(
    'INSERT INTO admin_page_revisions(document_id, revision_type, snapshot, created_by) VALUES(?, ?, ?, ?)',
    [documentId, revisionType, JSON.stringify(snapshot), adminId],
  );
  return result.insertId;
};

const createSnapshot = async (documentId, adminId, description) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const id = await readSnapshot(connection, documentId, adminId, description);
    if (!id) throw new Error('Document not found');
    await connection.commit();
    return id;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const list = async (documentId) => {
  const [rows] = await pool.execute(
    'SELECT id, document_id, revision_type, snapshot, created_by, created_at FROM admin_page_revisions WHERE document_id = ? ORDER BY id DESC',
    [documentId],
  );
  return rows.map((row, index) => {
    const snapshot = parseSnapshot(row.snapshot, 'revision snapshot');
    return {
      ...row,
      revision_number: rows.length - index,
      description: snapshot.description || 'Document snapshot',
      section_count: Array.isArray(snapshot.sections) ? snapshot.sections.length : 0,
    };
  });
};

const find = async (revisionId) => {
  const [[row]] = await pool.execute(
    'SELECT id, document_id, revision_type, snapshot, created_by, created_at FROM admin_page_revisions WHERE id = ?',
    [revisionId],
  );
  if (!row) return null;
  return { ...row, snapshot: parseSnapshot(row.snapshot, 'revision snapshot') };
};

const compare = async (documentId, fromId, toId) => {
  const [from, to] = await Promise.all([find(fromId), toId ? find(toId) : null]);
  if (!from || from.document_id !== Number(documentId) || (to && to.document_id !== Number(documentId))) {
    return null;
  }
  const current = to
    ? to.snapshot
    : {
        description: 'Current draft',
        document: await pool
          .execute('SELECT id, legacy_wp_page_id, title, slug, document_type, show_in_programmes_navigation, navigation_label, navigation_order, description, seo_title, meta_description, featured_media_id, is_trashed, status, published_at, published_by, version FROM admin_page_documents WHERE id = ?', [documentId])
          .then(([rows]) => rows[0] || null),
        sections: await pool
          .execute('SELECT section_type, section_order, is_active, content, style, advanced FROM admin_page_sections WHERE document_id = ? ORDER BY section_order', [documentId])
          .then(([rows]) => rows.map((row) => ({ ...row, content: parseJson(row.content), style: parseJson(row.style), advanced: parseJson(row.advanced) }))),
      };
  const previous = from.snapshot;
  const changed = JSON.stringify(previous.document || {}) !== JSON.stringify(current.document || {}) ||
    JSON.stringify(previous.sections) !== JSON.stringify(current.sections);
  return {
    from: { id: from.id, description: previous.description, sectionCount: previous.sections?.length || 0 },
    to: { id: to?.id || null, description: current.description, sectionCount: current.sections?.length || 0 },
    changed,
  };
};

const restore = async (revisionId, adminId) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[revision]] = await connection.execute(
      'SELECT * FROM admin_page_revisions WHERE id = ? FOR UPDATE',
      [revisionId],
    );
    if (!revision) return null;
    const snapshot = parseSnapshot(revision.snapshot, 'revision snapshot');
    if (!Array.isArray(snapshot.sections)) throw new Error('Invalid revision snapshot');

    await readSnapshot(connection, revision.document_id, adminId, `Before restoring revision #${revision.id}`);
    await connection.execute('DELETE FROM admin_page_sections WHERE document_id = ?', [revision.document_id]);
    if (Object.prototype.hasOwnProperty.call(snapshot.document, 'seo_title') || Object.prototype.hasOwnProperty.call(snapshot.document, 'meta_description')) {
      const programmeMetadata = Object.prototype.hasOwnProperty.call(snapshot.document, 'document_type') ? [snapshot.document.document_type || 'page', snapshot.document.show_in_programmes_navigation ? 1 : 0, snapshot.document.navigation_label || null, Number(snapshot.document.navigation_order || 0)] : null;
      await connection.execute(`UPDATE admin_page_documents SET title=?,slug=?,description=?,seo_title=?,meta_description=?,featured_media_id=?${programmeMetadata ? ',document_type=?,show_in_programmes_navigation=?,navigation_label=?,navigation_order=?' : ''} WHERE id=?`, [snapshot.document.title, snapshot.document.slug, snapshot.document.description || null, snapshot.document.seo_title || null, snapshot.document.meta_description || null, snapshot.document.featured_media_id || null, ...(programmeMetadata || []), revision.document_id]);
    } else {
      await connection.execute('UPDATE admin_page_documents SET title=?,slug=?,description=?,featured_media_id=? WHERE id=?', [snapshot.document.title, snapshot.document.slug, snapshot.document.description || null, snapshot.document.featured_media_id || null, revision.document_id]);
    }
    for (const section of snapshot.sections) {
      await connection.execute(
        `INSERT INTO admin_page_sections
          (document_id, section_type, section_order, is_active, content, style, advanced, version, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          revision.document_id,
          section.section_type,
          section.section_order,
          section.is_active ? 1 : 0,
          JSON.stringify(section.content || {}),
          JSON.stringify(section.style || {}),
          JSON.stringify(section.advanced || {}),
          section.version || 1,
          section.created_by || adminId,
          adminId,
        ],
      );
    }
    await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [revision.document_id]);
    await connection.commit();
    return { documentId: revision.document_id, restoredRevisionId: revision.id };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

module.exports = { compare, createSnapshot, find, list, readSnapshot, restore };
