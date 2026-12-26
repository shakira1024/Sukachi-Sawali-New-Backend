const { pool } = require('../config/database');
const revisions = require('../models/pageRevisions.model');
const env = require('../config/env');
const { parseSnapshot } = require('../utils/databaseJson');

const reserved = new Set(['admin','api','login','dashboard','modules','media','pages','page-builder','programmes','uploads']);
const slugify = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const asBoolean = (value) => value === true || value === 1 || value === '1' || value === 'true';

const validateSlug = async ({ title, slug }, excludeId) => {
  const normalized = slugify(slug || title);
  if (!title?.trim() || !normalized || reserved.has(normalized)) throw Error('A valid non-reserved title and slug are required.');
  const args = [normalized];
  let sql = 'SELECT id FROM admin_page_documents WHERE active_slug=?';
  if (excludeId) { sql += ' AND id<>?'; args.push(excludeId); }
  const [[existing]] = await pool.execute(sql, args);
  if (existing) throw Error('That slug is already in use.');
  return normalized;
};

const navigation = (payload, fallback = {}) => {
  const visible = payload.showInProgrammesNavigation === undefined ? Boolean(fallback.show_in_programmes_navigation) : asBoolean(payload.showInProgrammesNavigation);
  const labelSource = payload.navigationLabel === undefined ? fallback.navigation_label : payload.navigationLabel;
  const label = labelSource == null ? null : String(labelSource).trim();
  const orderSource = payload.navigationOrder === undefined ? fallback.navigation_order : payload.navigationOrder;
  const order = Number(orderSource ?? 0);
  if (!Number.isSafeInteger(order) || order < 0) throw Error('Navigation order must be a non-negative integer.');
  if (label && label.length > 255) throw Error('Navigation label must be 255 characters or fewer.');
  if (visible && !label) throw Error('A navigation label is required when programme navigation is enabled.');
  return { visible: visible ? 1 : 0, label: label || null, order };
};

const normalize = (row) => ({ ...row, show_in_programmes_navigation: Boolean(row.show_in_programmes_navigation) });
const mediaUrl = (row) => row.featured_storage_path ? `${env.media.publicBaseUrl}/${row.featured_storage_path}` : null;
const present = (row) => ({ ...normalize(row), featured_image: mediaUrl(row) });

const counts = async () => {
  const [[row]] = await pool.execute(`SELECT
    SUM(is_trashed=0) all_count,
    SUM(is_trashed=0 AND status='published') published_count,
    SUM(is_trashed=0 AND status='draft') draft_count,
    SUM(is_trashed=1) trash_count
    FROM admin_page_documents WHERE document_type='programme'`);
  return { all: Number(row.all_count || 0), published: Number(row.published_count || 0), draft: Number(row.draft_count || 0), trash: Number(row.trash_count || 0) };
};

const list = async ({ search = '', status = 'all', sort = 'modified', page = 1, limit = 20 }) => {
  const allowed = new Set(['all','published','draft','trash']);
  if (!allowed.has(status)) throw Error('Invalid programme status filter.');
  const sortSql = { title: 'd.title ASC,d.id ASC', created: 'd.created_at DESC,d.id DESC', status: 'd.status ASC,d.updated_at DESC', navigation: 'd.navigation_order ASC,d.title ASC,d.id ASC', modified: 'd.updated_at DESC,d.id DESC' }[sort] || 'd.updated_at DESC,d.id DESC';
  const size = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const current = Math.max(Number(page) || 1, 1);
  const where = ["d.document_type='programme'"]; const args = [];
  if (status === 'trash') where.push('d.is_trashed=1'); else { where.push('d.is_trashed=0'); if (status !== 'all') { where.push('d.status=?'); args.push(status); } }
  if (search) { where.push('(d.title LIKE ? OR d.slug LIKE ? OR d.navigation_label LIKE ?)'); const term = `%${String(search).trim()}%`; args.push(term, term, term); }
  const condition = where.join(' AND ');
  const countCondition = condition.replaceAll('d.', '');
  const [[totalRow]] = await pool.execute(`SELECT COUNT(*) total FROM admin_page_documents WHERE ${countCondition}`, args);
  const [items] = await pool.execute(`SELECT d.id,d.legacy_wp_page_id,d.title,d.slug,d.description,d.seo_title,d.meta_description,d.featured_media_id,d.status,d.is_trashed,d.trashed_at,d.version,d.created_at,d.updated_at,d.published_at,d.document_type,d.show_in_programmes_navigation,d.navigation_label,d.navigation_order,m.storage_path featured_storage_path FROM admin_page_documents d LEFT JOIN cms_media_assets m ON m.id=d.featured_media_id AND m.is_trashed=0 WHERE ${condition} ORDER BY ${sortSql} LIMIT ? OFFSET ?`, [...args, size, (current - 1) * size]);
  return { items: items.map(present), total: Number(totalRow.total), page: current, limit: size, totalPages: Math.max(1, Math.ceil(Number(totalRow.total) / size)), counts: await counts() };
};

const find = async (id, includeTrashed = true) => {
  const [rows] = await pool.execute(`SELECT d.id,d.legacy_wp_page_id,d.title,d.slug,d.description,d.seo_title,d.meta_description,d.featured_media_id,d.status,d.is_trashed,d.trashed_at,d.version,d.created_at,d.updated_at,d.published_at,d.document_type,d.show_in_programmes_navigation,d.navigation_label,d.navigation_order,m.storage_path featured_storage_path FROM admin_page_documents d LEFT JOIN cms_media_assets m ON m.id=d.featured_media_id AND m.is_trashed=0 WHERE d.id=? AND d.document_type='programme'${includeTrashed ? '' : ' AND d.is_trashed=0'}`, [id]);
  return rows[0] ? present(rows[0]) : null;
};

const create = async (payload, adminId) => {
  const slug = await validateSlug(payload);
  const nav = navigation(payload);
  const [result] = await pool.execute(`INSERT INTO admin_page_documents(title,slug,description,seo_title,meta_description,featured_media_id,status,document_type,show_in_programmes_navigation,navigation_label,navigation_order,created_by) VALUES(?,?,?,?,?,?, 'draft','programme',?,?,?,?)`, [payload.title.trim(), slug, payload.description || null, payload.seoTitle || null, payload.metaDescription || null, payload.featuredMediaId || null, nav.visible, nav.label, nav.order, adminId]);
  return find(result.insertId);
};

const update = async (id, payload, adminId) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[document]] = await connection.execute("SELECT * FROM admin_page_documents WHERE id=? AND document_type='programme' FOR UPDATE", [id]);
    if (!document || document.is_trashed) return null;
    if (Number(document.version) !== Number(payload.version)) throw Error('CONFLICT');
    const slug = await validateSlug(payload, id);
    const nav = navigation(payload, document);
    await revisions.readSnapshot(connection, id, adminId, 'Before updating programme metadata');
    await connection.execute('UPDATE admin_page_documents SET title=?,slug=?,description=?,seo_title=?,meta_description=?,featured_media_id=?,show_in_programmes_navigation=?,navigation_label=?,navigation_order=?,version=version+1 WHERE id=?', [payload.title.trim(), slug, payload.description || null, payload.seoTitle ?? document.seo_title, payload.metaDescription ?? document.meta_description, payload.featuredMediaId ?? document.featured_media_id, nav.visible, nav.label, nav.order, id]);
    await connection.commit();
    return find(id);
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
};

const publicNavigation = async () => {
  const [rows] = await pool.execute(`SELECT r.snapshot FROM admin_page_revisions r JOIN admin_page_documents d ON d.id=r.document_id WHERE d.document_type='programme' AND d.status='published' AND d.is_trashed=0 AND r.revision_type='published' AND r.id=(SELECT r2.id FROM admin_page_revisions r2 WHERE r2.document_id=d.id AND r2.revision_type='published' ORDER BY r2.id DESC LIMIT 1) ORDER BY r.id`);
  return rows.map(({ snapshot }) => parseSnapshot(snapshot)).map((snapshot) => snapshot.document || {}).filter((document) => Number(document.show_in_programmes_navigation) === 1 && document.document_type === 'programme' && document.navigation_label && document.slug).sort((a,b) => Number(a.navigation_order || 0) - Number(b.navigation_order || 0) || String(a.navigation_label).localeCompare(String(b.navigation_label)) || Number(a.id) - Number(b.id)).map((document) => ({ documentId: Number(document.id), navigationLabel: document.navigation_label, slug: document.slug, navigationOrder: Number(document.navigation_order || 0) }));
};

module.exports = { create, find, list, publicNavigation, update };
