const { pool } = require('../config/database');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const env = require('../config/env');
const { parseSnapshot } = require('../utils/databaseJson');

/** Published snapshots retain media IDs for immutability. Resolve them in one
 * public, read-only batch so presentation clients never need Admin media APIs. */
function mediaIds(value, found = new Set()) {
  if (Array.isArray(value)) value.forEach((entry) => mediaIds(entry, found));
  else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, entry]) => {
      if ((key === 'mediaId' || key === 'media_id' || key === 'media_asset_id' || key === 'thumbnail_media_id') && Number.isInteger(Number(entry)) && Number(entry) > 0) found.add(Number(entry));
      mediaIds(entry, found);
    });
  }
  return found;
}

exports.page = asyncHandler(async (req, res) => {
  // A previous published snapshot is revision history, not permission to keep
  // serving a page after an editor unpublishes it.
  const [[document]] = await pool.execute("SELECT id FROM admin_page_documents WHERE slug=? AND is_trashed=0 AND status='published'", [req.params.slug]);
  if (!document) throw new ApiError(404, 'Published page not found.');
  const [[revision]] = await pool.execute("SELECT snapshot FROM admin_page_revisions WHERE document_id=? AND revision_type='published' ORDER BY id DESC LIMIT 1", [document.id]);
  if (!revision) throw new ApiError(404, 'Published page content not found.');
  const snapshot = parseSnapshot(revision.snapshot);
  if (!snapshot.document || typeof snapshot.document !== 'object' || Array.isArray(snapshot.document) || !Array.isArray(snapshot.sections)) {
    const error = new Error('Invalid published snapshot structure.');
    error.code = 'INVALID_DATABASE_JSON';
    throw error;
  }
  const documentSnapshot = { ...snapshot.document, status: 'published' };
  if (documentSnapshot.featured_media_id) {
    const [[media]] = await pool.execute('SELECT storage_path FROM cms_media_assets WHERE id=? AND is_public=1 AND is_trashed=0', [documentSnapshot.featured_media_id]);
    if (media?.storage_path) documentSnapshot.featured_image = `${env.media.publicBaseUrl}/${String(media.storage_path).replaceAll('\\', '/')}`;
  }
  const sections = (snapshot.sections || []).filter((section) => Number(section.is_active) === 1);
  const ids = [...mediaIds({ document: documentSnapshot, sections })];
  const mediaUrls = {};
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',');
    const [media] = await pool.execute(`SELECT id,storage_path FROM cms_media_assets WHERE id IN (${placeholders}) AND is_public=1 AND is_trashed=0`, ids);
    media.forEach((item) => { mediaUrls[item.id] = `${env.media.publicBaseUrl}/${String(item.storage_path).replaceAll('\\', '/')}`; });
  }
  res.json({ success: true, data: { document: documentSnapshot, sections, media_urls: mediaUrls } });
});
