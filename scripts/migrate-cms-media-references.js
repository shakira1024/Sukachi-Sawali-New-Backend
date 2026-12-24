/* Updates only current CMS document/section JSON references to registered local media.
 * Historical revisions and published snapshots are intentionally never modified.
 * Usage:
 *   node scripts/migrate-cms-media-references.js --document=141 --dry-run
 *   node scripts/migrate-cms-media-references.js --document=141 --execute --approved
 */
const { pool } = require('../src/config/database');
const env = require('../src/config/env');
const { normalizeRelativePath, publicUrl } = require('../src/utils/media');
const args = process.argv.slice(2);
const execute = args.includes('--execute');
const approved = args.includes('--approved');
const requestedDocumentIds = args
  .filter((arg) => arg.startsWith('--document='))
  .map((arg) => Number(arg.slice('--document='.length)))
  .filter(Number.isSafeInteger);
const dryRun = !execute;

function relativeFromUrl(value) {
  if (typeof value !== 'string') return null;
  try { const url = new URL(value); const marker = '/wp-content/uploads/'; const offset = url.pathname.indexOf(marker); return offset >= 0 ? url.pathname.slice(offset + marker.length) : null; } catch { return null; }
}
function originalPathForVariant(relativePath) {
  return normalizeRelativePath(relativePath).replace(/-\d+x\d+(?=\.[^./]+$)/i, '');
}
function transform(value, assets) {
  if (Array.isArray(value)) return value.map((entry) => transform(entry, assets));
  if (!value || typeof value !== 'object') return value;
  const next = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'string') {
      const relative = relativeFromUrl(raw);
      const asset = relative && (
        assets.get(normalizeRelativePath(relative)) ||
        assets.get(originalPathForVariant(relative))
      );
      next[key] = asset ? publicUrl(env, asset.storage_path) : raw;
      if (asset && ['image', 'imageUrl', 'backgroundImage', 'url'].includes(key)) {
        next[`${key}MediaId`] = Number(asset.id);
        next[`${key}LegacyAttachmentId`] = asset.legacy_wp_attachment_id ? Number(asset.legacy_wp_attachment_id) : null;
      }
    } else next[key] = transform(raw, assets);
  }
  return next;
}
async function run() {
  if (execute && !approved) throw Error('Write mode requires --execute and --approved.');
  if (!requestedDocumentIds.length) throw Error('At least one --document=<CMS document ID> is required.');
  const [assets] = await pool.execute(`SELECT a.id,a.legacy_wp_attachment_id,a.storage_path,v.storage_path variant_storage_path
    FROM cms_media_assets a LEFT JOIN cms_media_variants v ON v.media_asset_id=a.id`);
  const assetMap = new Map();
  for (const asset of assets) {
    assetMap.set(normalizeRelativePath(asset.storage_path), asset);
    if (asset.variant_storage_path) assetMap.set(normalizeRelativePath(asset.variant_storage_path), { ...asset, storage_path: asset.variant_storage_path });
  }
  const placeholders = requestedDocumentIds.map(() => '?').join(',');
  const [sections] = await pool.execute(
    `SELECT id,content,style,advanced FROM admin_page_sections WHERE document_id IN (${placeholders})`,
    requestedDocumentIds,
  );
  let changed = 0;
  const connection = execute ? await pool.getConnection() : null;
  try {
    if (connection) await connection.beginTransaction();
    for (const section of sections) {
      const values = ['content', 'style', 'advanced'].map((field) => transform(JSON.parse(section[field] || '{}'), assetMap));
      const serialized = values.map((value) => JSON.stringify(value));
      if (serialized[0] !== section.content || serialized[1] !== section.style || serialized[2] !== section.advanced) {
        changed += 1;
        if (connection) await connection.execute('UPDATE admin_page_sections SET content=?,style=?,advanced=?,version=version+1 WHERE id=?', [...serialized, section.id]);
      }
    }
    if (connection) await connection.commit();
    console.log(JSON.stringify({ sections: sections.length, changed, dryRun }, null, 2));
  } catch (error) { if (connection) await connection.rollback(); throw error; }
  finally { if (connection) connection.release(); await pool.end(); }
}
run().catch((error) => { console.error(error); process.exit(1); });
