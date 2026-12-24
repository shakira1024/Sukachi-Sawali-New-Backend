const { pool } = require('../config/database');
const env = require('../config/env');
const revisions = require('./pageRevisions.model');

const reserved = new Set(['admin', 'api', 'login', 'dashboard', 'modules', 'media', 'pages', 'page-builder']);
const slugify = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const mediaUrl = (row) => row.featured_storage_path ? `${env.media.publicBaseUrl}/${row.featured_storage_path}` : null;

const validate = async ({ title, slug }, excludeId) => {
  const normalized = slugify(slug || title);
  if (!title?.trim() || !normalized || reserved.has(normalized)) throw Error('A valid non-reserved title and slug are required.');
  const args = [normalized];
  let sql = 'SELECT id FROM admin_page_documents WHERE active_slug=?';
  if (excludeId) { sql += ' AND id<>?'; args.push(excludeId); }
  const [[cms]] = await pool.execute(sql, args);
  const [[legacy]] = await pool.execute("SELECT ID FROM wp_posts WHERE post_type='page' AND post_name=? AND post_status NOT IN ('trash','auto-draft')", [normalized]);
  let ownsLegacySlug = false;
  if (legacy && excludeId) {
    const [[document]] = await pool.execute('SELECT legacy_wp_page_id FROM admin_page_documents WHERE id=?', [excludeId]);
    ownsLegacySlug = Number(document?.legacy_wp_page_id) === Number(legacy.ID);
  }
  if (cms || (legacy && !ownsLegacySlug)) throw Error('That slug is already in use.');
  return normalized;
};

const normalizeLegacy = (row) => ({
  id: row.id || `wp-${row.legacy_id}`,
  document_id: row.id || null,
  legacy_id: row.legacy_id,
  source: row.id ? 'wordpress-adopted' : 'wordpress',
  title: row.title || row.legacy_title,
  slug: row.slug || row.legacy_slug,
  status: row.status || row.legacy_status,
  legacy_status: row.legacy_status,
  is_trashed: Number(row.is_trashed || 0),
  trashed_at: row.trashed_at || null,
  created_at: row.created_at || row.legacy_created,
  updated_at: row.updated_at || row.legacy_modified,
  featured_image: mediaUrl(row),
  version: row.version || null,
  published_at: row.published_at || null,
  published_snapshot_at: row.published_snapshot_at || null,
});

const list = async ({ search = '', status = 'all', sort = 'modified', page = 1, limit = 20 }) => {
  const [legacy] = await pool.execute(
    `SELECT p.ID legacy_id,p.post_title legacy_title,p.post_name legacy_slug,p.post_status legacy_status,
            p.post_date legacy_created,p.post_modified legacy_modified,d.*,m.storage_path featured_storage_path,
            (SELECT MAX(created_at) FROM admin_page_revisions r WHERE r.document_id=d.id AND r.revision_type='published') published_snapshot_at
     FROM wp_posts p LEFT JOIN admin_page_documents d ON d.legacy_wp_page_id=p.ID
     LEFT JOIN cms_media_assets m ON m.id=d.featured_media_id AND m.is_trashed=0
     WHERE p.post_type='page' AND p.post_status NOT IN ('trash','auto-draft')`,
  );
  const [cmsOnly] = await pool.execute(
    `SELECT d.*,m.storage_path featured_storage_path,
            (SELECT MAX(created_at) FROM admin_page_revisions r WHERE r.document_id=d.id AND r.revision_type='published') published_snapshot_at
     FROM admin_page_documents d LEFT JOIN cms_media_assets m ON m.id=d.featured_media_id AND m.is_trashed=0
     WHERE d.legacy_wp_page_id IS NULL`,
  );
  const all = [
    ...legacy.map(normalizeLegacy),
    ...cmsOnly.map((row) => ({ ...row, document_id: row.id, source: 'cms', legacy_id: null, legacy_status: null, is_trashed: Number(row.is_trashed), featured_image: mediaUrl(row) })),
  ];
  // A record is legacy-only precisely when it has no CMS document. Adoption
  // creates that document, so the record automatically leaves this category.
  const isLegacyPage = (item) => !item.is_trashed && !item.document_id && item.source === 'wordpress';
  const isDefaultPage = (item) => !item.is_trashed && !isLegacyPage(item);
  const counts = {
    all: all.filter(isDefaultPage).length,
    published: all.filter((item) => isDefaultPage(item) && item.status === 'published').length,
    draft: all.filter((item) => isDefaultPage(item) && item.document_id && item.status === 'draft').length,
    trash: all.filter((item) => item.is_trashed).length,
    legacyPages: all.filter(isLegacyPage).length,
  };
  let items = status === 'trash' ? all.filter((item) => item.is_trashed) : all.filter(isDefaultPage);
  // `legacy-drafts` is retained as an API alias for old bookmarks.
  if (status === 'legacy-pages' || status === 'legacy-drafts') items = all.filter(isLegacyPage);
  if (status === 'draft') items = items.filter((item) => item.document_id && item.status === 'draft');
  if (status === 'published') items = items.filter((item) => item.status === 'published');
  if (status === 'unpublished') items = items.filter((item) => item.status === 'draft' && item.published_snapshot_at);
  if (search) { const query = search.toLowerCase(); items = items.filter((item) => `${item.title} ${item.slug}`.toLowerCase().includes(query)); }
  const key = { title: 'title', created: 'created_at', status: 'status', modified: 'updated_at' }[sort] || 'updated_at';
  items.sort((left, right) => String(right[key] || '').localeCompare(String(left[key] || '')));
  const size = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const current = Math.max(Number(page) || 1, 1);
  return { items: items.slice((current - 1) * size, current * size), total: items.length, page: current, limit: size, totalPages: Math.max(1, Math.ceil(items.length / size)), counts };
};

const find = (id) => pool.execute('SELECT d.*,m.storage_path featured_storage_path FROM admin_page_documents d LEFT JOIN cms_media_assets m ON m.id=d.featured_media_id AND m.is_trashed=0 WHERE d.id=?', [id]).then(([rows]) => rows[0] ? { ...rows[0], featuredMediaId: rows[0].featured_media_id, featured_image: mediaUrl(rows[0]), seoTitle: rows[0].seo_title || '', metaDescription: rows[0].meta_description || '' } : null);
const documents = async () => (await pool.execute("SELECT id,title,slug,status,version,legacy_wp_page_id,published_at,created_at,updated_at FROM admin_page_documents WHERE is_trashed=0 ORDER BY CASE WHEN id=6 THEN 0 ELSE 1 END,title ASC,id ASC"))[0];
const create = async (payload, adminId) => { const slug = await validate(payload); const [result] = await pool.execute('INSERT INTO admin_page_documents(title,slug,description,seo_title,meta_description,featured_media_id,status,created_by) VALUES(?,?,?,?,?,?,?,?)', [payload.title.trim(), slug, payload.description || null, payload.seoTitle || null, payload.metaDescription || null, payload.featuredMediaId || null, 'draft', adminId]); return find(result.insertId); };
const update = async (id, payload, adminId) => { const connection = await pool.getConnection(); try { await connection.beginTransaction(); const [[document]] = await connection.execute('SELECT * FROM admin_page_documents WHERE id=? FOR UPDATE', [id]); if (!document || document.is_trashed) return null; if (Number(document.version) !== Number(payload.version)) throw Error('CONFLICT'); const slug = await validate(payload, id); await revisions.readSnapshot(connection, id, adminId, 'Before updating page metadata'); const seoTitle = payload.seoTitle !== undefined ? payload.seoTitle || null : document.seo_title; const metaDescription = payload.metaDescription !== undefined ? payload.metaDescription || null : document.meta_description; await connection.execute('UPDATE admin_page_documents SET title=?,slug=?,description=?,seo_title=?,meta_description=?,featured_media_id=?,version=version+1 WHERE id=?', [payload.title.trim(), slug, payload.description || null, seoTitle, metaDescription, payload.featuredMediaId ?? payload.featured_media_id ?? null, id]); await connection.commit(); return find(id); } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); } };
const trash = async (id, adminId) => { const connection = await pool.getConnection(); try { await connection.beginTransaction(); const [[document]] = await connection.execute('SELECT * FROM admin_page_documents WHERE id=? FOR UPDATE', [id]); if (!document || document.is_trashed) return null; await revisions.readSnapshot(connection, id, adminId, 'Before trashing page'); await connection.execute('UPDATE admin_page_documents SET is_trashed=1,trashed_at=NOW(),trashed_by=?,version=version+1 WHERE id=?', [adminId, id]); await connection.commit(); return true; } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); } };
const restore = async (id) => { const document = await find(id); if (!document || !document.is_trashed) return null; await validate({ title: document.title, slug: document.slug }, id); await pool.execute('UPDATE admin_page_documents SET is_trashed=0,trashed_at=NULL,trashed_by=NULL,version=version+1 WHERE id=?', [id]); return find(id); };

module.exports = { create, documents, find, list, restore, trash, update };
