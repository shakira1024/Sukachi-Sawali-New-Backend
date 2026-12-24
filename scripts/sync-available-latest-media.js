/*
 * Target-only media synchronizer.
 * It registers only attachment IDs that do not already exist in cms_media_assets.
 * It never changes files, existing media records, WordPress tables, or .env.
 *
 * Dry run: node scripts/sync-available-latest-media.js --dry-run
 * Execute: node scripts/sync-available-latest-media.js --execute --approved
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');
const { dimensions, imageMimeTypes, normalizeRelativePath, safeRelativePath } = require('../src/utils/media');

dotenv.config();
const TARGET_DB = 'sukachis_sawaliwelfare_latest';
const execute = process.argv.includes('--execute');
if (execute && !process.argv.includes('--approved')) throw new Error('Write mode requires --execute --approved.');
const storageRoot = path.resolve(process.env.MEDIA_STORAGE_PATH || path.join(process.cwd(), 'uploads'));

const sha256 = (file) => new Promise((resolve, reject) => {
  const hash = crypto.createHash('sha256');
  fs.createReadStream(file).on('error', reject).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex')));
});
const filesByPath = (root) => {
  const index = new Map();
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else {
        const relative = path.relative(root, absolute).split(path.sep).join('/');
        index.set(normalizeRelativePath(relative), { absolute, relative });
      }
    }
  };
  walk(root);
  return index;
};
const variantsFor = (source, index) => {
  const parsed = path.posix.parse(source.relative);
  const prefix = `${parsed.dir ? `${parsed.dir}/` : ''}${parsed.name}-`.toLowerCase();
  return [...index.values()].filter((item) => item.relative !== source.relative && item.relative.toLowerCase().startsWith(prefix) && path.extname(item.relative).toLowerCase() === parsed.ext.toLowerCase() && /-\d+x\d+\.[^.]+$/i.test(item.relative));
};

async function main() {
  const pool = mysql.createPool({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, password: process.env.DB_PASSWORD || '', database: TARGET_DB, connectionLimit: 3 });
  const report = { target: TARGET_DB, dryRun: !execute, attachments: 0, existingMappings: 0, registeredAssets: [], registeredVariants: 0, skippedExistingVariantPaths: 0, missingOriginals: [], skippedExisting: 0 };
  try {
    const index = filesByPath(storageRoot);
    const [attachments] = await pool.execute(`SELECT p.ID id,p.post_title title,p.post_date created_at,p.guid,attached.meta_value attached_file,alt.meta_value alt_text
      FROM wp_posts p LEFT JOIN wp_postmeta attached ON attached.post_id=p.ID AND attached.meta_key='_wp_attached_file'
      LEFT JOIN wp_postmeta alt ON alt.post_id=p.ID AND alt.meta_key='_wp_attachment_image_alt'
      WHERE p.post_type='attachment' ORDER BY p.ID`);
    const [existing] = await pool.execute('SELECT id,legacy_wp_attachment_id FROM cms_media_assets WHERE legacy_wp_attachment_id IS NOT NULL');
    const [existingVariants] = await pool.execute('SELECT storage_path FROM cms_media_variants');
    const existingIds = new Set(existing.map((row) => Number(row.legacy_wp_attachment_id)));
    const existingVariantPaths = new Set(existingVariants.map((row) => normalizeRelativePath(row.storage_path)));
    report.attachments = attachments.length; report.existingMappings = existingIds.size;
    const candidates = [];
    for (const attachment of attachments) {
      if (existingIds.has(Number(attachment.id))) { report.skippedExisting += 1; continue; }
      const sourcePath = safeRelativePath(attachment.attached_file);
      const file = sourcePath ? index.get(normalizeRelativePath(sourcePath)) : null;
      if (!file) { report.missingOriginals.push({ id: Number(attachment.id), path: attachment.attached_file || null }); continue; }
      candidates.push({ attachment, sourcePath, file });
    }
    if (!execute) { report.registeredAssets = candidates.map(({ attachment, sourcePath }) => ({ legacyAttachmentId: Number(attachment.id), sourcePath })); console.log(JSON.stringify(report, null, 2)); return; }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      for (const { attachment, sourcePath, file } of candidates) {
        const extension = path.extname(file.relative).toLowerCase();
        const mimeType = imageMimeTypes.get(extension) || (extension === '.pdf' ? 'application/pdf' : 'application/octet-stream');
        const stats = fs.statSync(file.absolute); const image = dimensions(file.absolute, mimeType); const checksum = await sha256(file.absolute);
        const [result] = await connection.execute(`INSERT INTO cms_media_assets(legacy_wp_attachment_id,source_relative_path,storage_path,original_filename,filename,title,alt_text,mime_type,file_extension,file_size,width,height,checksum_sha256,is_public)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)`, [attachment.id, sourcePath, file.relative, path.basename(sourcePath), path.basename(file.relative), attachment.title || path.parse(file.relative).name, attachment.alt_text || null, mimeType, extension.slice(1), stats.size, image.width, image.height, checksum]);
        const assetId = result.insertId;
        await connection.execute(`INSERT INTO cms_migration_sources(source_system,source_entity_type,source_entity_id,source_relative_path,source_checksum_sha256,target_table_name,target_record_id,metadata,source_updated_at)
          VALUES('wordpress','attachment',?,?,?,?,?,?,?)
          ON DUPLICATE KEY UPDATE target_record_id=VALUES(target_record_id),source_relative_path=VALUES(source_relative_path),source_checksum_sha256=VALUES(source_checksum_sha256),metadata=VALUES(metadata),source_updated_at=VALUES(source_updated_at),migrated_at=CURRENT_TIMESTAMP`, [String(attachment.id), sourcePath, checksum, 'cms_media_assets', assetId, JSON.stringify({ legacyGuid: attachment.guid, mimeType, mode: 'available-latest-media-sync' }), attachment.created_at]);
        let variants = 0;
        const registeredVariantKeys = new Set();
        if (mimeType.startsWith('image/')) for (const variant of variantsFor(file, index)) {
          const variantStats = fs.statSync(variant.absolute); const variantImage = dimensions(variant.absolute, mimeType); const variantChecksum = await sha256(variant.absolute); const key = variantImage.width && variantImage.height ? `${variantImage.width}x${variantImage.height}` : path.parse(variant.relative).name;
          const variantPath = normalizeRelativePath(variant.relative);
          if (registeredVariantKeys.has(key)) continue;
          if (existingVariantPaths.has(variantPath)) { report.skippedExistingVariantPaths += 1; continue; }
          registeredVariantKeys.add(key);
          await connection.execute('INSERT INTO cms_media_variants(media_asset_id,variant_key,storage_path,mime_type,file_size,width,height,checksum_sha256) VALUES(?,?,?,?,?,?,?,?)', [assetId, key, variant.relative, mimeType, variantStats.size, variantImage.width, variantImage.height, variantChecksum]);
          existingVariantPaths.add(variantPath);
          variants += 1;
        }
        report.registeredAssets.push({ legacyAttachmentId: Number(attachment.id), mediaId: Number(assetId), sourcePath, variants }); report.registeredVariants += variants;
      }
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    console.log(JSON.stringify(report, null, 2));
  } finally { await pool.end(); }
}
main().catch((error) => { console.error(error); process.exit(1); });
