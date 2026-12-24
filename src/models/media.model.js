const { pool } = require('../config/database');

const sortable = { title: 'title', date: 'created_at', type: 'mime_type', filename: 'filename' };
const parseNumber = (value, fallback, maximum) => Math.min(Math.max(Number(value) || fallback, 1), maximum);
const parseAsset = (asset, baseUrl, thumbnailStoragePath = null) => ({
  id: Number(asset.id),
  legacyAttachmentId: asset.legacy_wp_attachment_id ? Number(asset.legacy_wp_attachment_id) : null,
  storagePath: asset.storage_path,
  sourceRelativePath: asset.source_relative_path,
  title: asset.title,
  fileName: asset.filename,
  originalFilename: asset.original_filename,
  altText: asset.alt_text || '',
  caption: asset.caption || '',
  mimeType: asset.mime_type,
  extension: asset.file_extension,
  fileSize: Number(asset.file_size),
  width: asset.width ? Number(asset.width) : null,
  height: asset.height ? Number(asset.height) : null,
  isPublic: Boolean(asset.is_public),
  isTrashed: Boolean(asset.is_trashed),
  createdAt: asset.created_at,
  updatedAt: asset.updated_at,
  url: asset.is_public && !asset.is_trashed ? `${baseUrl}/${asset.storage_path}` : null,
  thumbnailUrl: asset.is_public && !asset.is_trashed ? `${baseUrl}/${thumbnailStoragePath || asset.storage_path}` : null,
});

async function thumbnailPaths(assetIds) {
  if (!assetIds.length) return new Map();
  const placeholders = assetIds.map(() => '?').join(',');
  const [rows] = await pool.execute(`SELECT media_asset_id,storage_path,width,height FROM cms_media_variants WHERE media_asset_id IN (${placeholders}) ORDER BY media_asset_id, (width * height) ASC`, assetIds);
  const results = new Map();
  for (const row of rows) {
    if (!results.has(Number(row.media_asset_id)) && Number(row.width || 0) >= 120 && Number(row.height || 0) >= 120) results.set(Number(row.media_asset_id), row.storage_path);
  }
  return results;
}

async function list(query, baseUrl) {
  const page = parseNumber(query.page, 1, 1000000);
  const limit = parseNumber(query.limit, 25, 100);
  const where = ['is_trashed=0'];
  const values = [];
  if (query.search) { where.push('(title LIKE ? OR filename LIKE ? OR alt_text LIKE ?)'); values.push(`%${query.search}%`, `%${query.search}%`, `%${query.search}%`); }
  if (query.type && ['image', 'video', 'application'].includes(query.type)) { where.push('mime_type LIKE ?'); values.push(`${query.type}/%`); }
  if (query.date && /^\d{4}-\d{2}$/.test(query.date)) { where.push("DATE_FORMAT(created_at,'%Y-%m')=?"); values.push(query.date); }
  const order = sortable[query.sort] || sortable.date;
  const condition = where.join(' AND ');
  const [[count]] = await pool.execute(`SELECT COUNT(*) total FROM cms_media_assets WHERE ${condition}`, values);
  const [rows] = await pool.execute(`SELECT * FROM cms_media_assets WHERE ${condition} ORDER BY ${order} DESC, id DESC LIMIT ? OFFSET ?`, [...values, limit, (page - 1) * limit]);
  const thumbnails = await thumbnailPaths(rows.map((asset) => Number(asset.id)));
  return { items: rows.map((asset) => parseAsset(asset, baseUrl, thumbnails.get(Number(asset.id)))), total: Number(count.total), page, limit, totalPages: Math.ceil(Number(count.total) / limit) };
}

async function find(id, baseUrl) {
  const [[row]] = await pool.execute('SELECT * FROM cms_media_assets WHERE id=?', [id]);
  if (!row) return null;
  const thumbnails = await thumbnailPaths([Number(row.id)]);
  return parseAsset(row, baseUrl, thumbnails.get(Number(row.id)));
}

async function create(asset, connection = pool) {
  const [result] = await connection.execute(
    `INSERT INTO cms_media_assets(legacy_wp_attachment_id,source_relative_path,storage_path,original_filename,filename,title,alt_text,caption,mime_type,file_extension,file_size,width,height,checksum_sha256,is_public,created_by)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE source_relative_path=VALUES(source_relative_path),title=VALUES(title),alt_text=VALUES(alt_text),caption=VALUES(caption),mime_type=VALUES(mime_type),file_size=VALUES(file_size),width=VALUES(width),height=VALUES(height),checksum_sha256=VALUES(checksum_sha256),is_public=VALUES(is_public),updated_at=CURRENT_TIMESTAMP`,
    [asset.legacyAttachmentId || null, asset.sourceRelativePath || null, asset.storagePath, asset.originalFilename, asset.filename, asset.title, asset.altText || null, asset.caption || null, asset.mimeType, asset.extension, asset.fileSize, asset.width, asset.height, asset.checksum || null, asset.isPublic ? 1 : 0, asset.createdBy || null],
  );
  const lookup = asset.legacyAttachmentId ? ['legacy_wp_attachment_id=?', asset.legacyAttachmentId] : ['storage_path=?', asset.storagePath];
  const [[row]] = await connection.execute(`SELECT * FROM cms_media_assets WHERE ${lookup[0]}`, [lookup[1]]);
  return row || { id: result.insertId };
}

async function updateMetadata(id, payload) {
  const [result] = await pool.execute('UPDATE cms_media_assets SET title=?,alt_text=?,caption=? WHERE id=? AND is_trashed=0', [payload.title.trim(), payload.altText || null, payload.caption || null, id]);
  return result.affectedRows;
}

async function replace(id, asset) {
  const [result] = await pool.execute('UPDATE cms_media_assets SET storage_path=?,original_filename=?,filename=?,mime_type=?,file_extension=?,file_size=?,width=?,height=?,checksum_sha256=?,title=? WHERE id=? AND is_trashed=0', [asset.storagePath, asset.originalFilename, asset.filename, asset.mimeType, asset.extension, asset.fileSize, asset.width, asset.height, asset.checksum, asset.title, id]);
  return result.affectedRows;
}

async function references(id, url) {
  const needle = `%${id}%`;
  const urlNeedle = `%${url}%`;
  const [[featured]] = await pool.execute('SELECT COUNT(*) total FROM admin_page_documents WHERE featured_media_id=?', [id]);
  const [[sections]] = await pool.execute('SELECT COUNT(*) total FROM admin_page_sections WHERE content LIKE ? OR style LIKE ? OR advanced LIKE ? OR content LIKE ? OR style LIKE ? OR advanced LIKE ?', [needle, needle, needle, urlNeedle, urlNeedle, urlNeedle]);
  const [[templates]] = await pool.execute('SELECT COUNT(*) total FROM admin_section_templates WHERE content LIKE ? OR style LIKE ? OR advanced LIKE ? OR content LIKE ? OR style LIKE ? OR advanced LIKE ?', [needle, needle, needle, urlNeedle, urlNeedle, urlNeedle]);
  const [[revisions]] = await pool.execute('SELECT COUNT(*) total FROM admin_page_revisions WHERE snapshot LIKE ? OR snapshot LIKE ?', [needle, urlNeedle]);
  const [[gallery]] = await pool.execute(`SELECT COUNT(*) total
    FROM cms_gallery_collections c
    LEFT JOIN cms_gallery_collection_items i ON i.collection_id=c.id
    LEFT JOIN cms_gallery_collection_revisions r ON r.collection_id=c.id
    WHERE c.cover_media_id=? OR i.media_asset_id=? OR i.thumbnail_media_id=? OR r.snapshot LIKE ? OR r.snapshot LIKE ?`, [id, id, id, needle, urlNeedle]);
  return { featured: Number(featured.total), sections: Number(sections.total), templates: Number(templates.total), revisions: Number(revisions.total), gallery: Number(gallery.total) };
}

async function trash(id) {
  const [result] = await pool.execute('UPDATE cms_media_assets SET is_trashed=1,trashed_at=NOW() WHERE id=? AND is_trashed=0', [id]);
  return result.affectedRows;
}

module.exports = { create, find, list, references, replace, trash, updateMetadata };
