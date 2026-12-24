const { pool } = require('../config/database');
const revisions = require('./pageRevisions.model');

const parseJson = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

const normalize = (template) => ({
  ...template,
  content: parseJson(template.content),
  style: parseJson(template.style),
  advanced: parseJson(template.advanced),
});

const list = async ({ search, sectionType }) => {
  const conditions = [];
  const values = [];

  if (search) {
    conditions.push('name LIKE ?');
    values.push(`%${search}%`);
  }
  if (sectionType) {
    conditions.push('section_type = ?');
    values.push(sectionType);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.execute(
    `SELECT id, name, section_type, is_active, created_at, updated_at
     FROM admin_section_templates ${where} ORDER BY updated_at DESC, id DESC`,
    values,
  );
  return rows;
};

const find = async (id) => {
  const [[row]] = await pool.execute(
    'SELECT * FROM admin_section_templates WHERE id = ?',
    [id],
  );
  return row ? normalize(row) : null;
};

const create = async (payload, adminId) => {
  const [result] = await pool.execute(
    `INSERT INTO admin_section_templates
      (name, section_type, content, style, advanced, is_active, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      payload.name,
      payload.sectionType,
      JSON.stringify(payload.content || {}),
      JSON.stringify(payload.style || {}),
      JSON.stringify(payload.advanced || {}),
      payload.isActive === false ? 0 : 1,
      adminId,
    ],
  );
  return find(result.insertId);
};

const update = async (id, payload) => {
  await pool.execute(
    `UPDATE admin_section_templates
     SET name = ?, section_type = ?, content = ?, style = ?, advanced = ?, is_active = ?
     WHERE id = ?`,
    [
      payload.name,
      payload.sectionType,
      JSON.stringify(payload.content || {}),
      JSON.stringify(payload.style || {}),
      JSON.stringify(payload.advanced || {}),
      payload.isActive === false ? 0 : 1,
      id,
    ],
  );
  return find(id);
};

const remove = (id) =>
  pool.execute('DELETE FROM admin_section_templates WHERE id = ?', [id]);

const duplicate = async (id, adminId) => {
  const template = await find(id);
  if (!template) return null;
  return create(
    {
      name: `${template.name} (copy)`,
      sectionType: template.section_type,
      content: template.content,
      style: template.style,
      advanced: template.advanced,
      isActive: Boolean(template.is_active),
    },
    adminId,
  );
};

const fromSection = async (sectionId, name, adminId) => {
  const [[section]] = await pool.execute(
    'SELECT section_type, content, style, advanced, is_active FROM admin_page_sections WHERE id = ?',
    [sectionId],
  );
  if (!section) return null;
  return create(
    {
      name,
      sectionType: section.section_type,
      content: parseJson(section.content),
      style: parseJson(section.style),
      advanced: parseJson(section.advanced),
      isActive: Boolean(section.is_active),
    },
    adminId,
  );
};

const applyToDocument = async (templateId, documentId, adminId) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[template]] = await connection.execute(
      'SELECT * FROM admin_section_templates WHERE id = ? FOR UPDATE',
      [templateId],
    );
    const [[document]] = await connection.execute(
      'SELECT id FROM admin_page_documents WHERE id = ? AND is_trashed = 0 FOR UPDATE',
      [documentId],
    );
    if (!template || !document) {
      await connection.rollback();
      return null;
    }
    const [[position]] = await connection.execute(
      'SELECT COALESCE(MAX(section_order), 0) + 1 AS next_order FROM admin_page_sections WHERE document_id = ? FOR UPDATE',
      [document.id],
    );
    await revisions.readSnapshot(connection, document.id, adminId, 'Before applying saved template');
    const [result] = await connection.execute(
      `INSERT INTO admin_page_sections
        (document_id, section_type, section_order, is_active, content, style, advanced, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        document.id,
        template.section_type,
        position.next_order,
        template.is_active,
        template.content,
        template.style,
        template.advanced,
        adminId,
        adminId,
      ],
    );
    await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [document.id]);
    await connection.commit();
    return { id: result.insertId, documentId: document.id };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

module.exports = {
  applyToDocument,
  create,
  duplicate,
  find,
  fromSection,
  list,
  remove,
  update,
};
