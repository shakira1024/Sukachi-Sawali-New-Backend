/*
 * Registers existing files already stored in Backend/uploads. It never copies,
 * moves, renames, or deletes physical files and is safe to rerun.
 * Usage: node scripts/register-existing-media.js [--dry-run]
 */
const fs = require('fs');
const path = require('path');
const { pool } = require('../src/config/database');
const env = require('../src/config/env');
const media = require('../src/models/media.model');
const { checksum, dimensions, imageMimeTypes, normalizeRelativePath, safeRelativePath } = require('../src/utils/media');

const dryRun = process.argv.includes('--dry-run');

function filesByNormalizedPath(root) {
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
}

function variantsFor(source, index) {
  const parsed = path.posix.parse(source.relative.replace(/\\/g, '/'));
  const prefix = `${parsed.dir ? `${parsed.dir}/` : ''}${parsed.name}-`.toLowerCase();
  const extension = parsed.ext.toLowerCase();
  return [...index.values()].filter((item) => item.relative !== source.relative && item.relative.toLowerCase().startsWith(prefix) && path.extname(item.relative).toLowerCase() === extension && /-\d+x\d+\.[^.]+$/i.test(item.relative));
}

function expectedVariantPaths(attachedFile, metadata) {
  if (!attachedFile || !metadata) return [];
  const directory = path.posix.dirname(attachedFile.replace(/\\/g, '/'));
  return [...String(metadata).matchAll(/s:\d+:"file";s:\d+:"([^"]+)"/g)]
    .map((match) => match[1].includes('/') ? match[1] : `${directory === '.' ? '' : `${directory}/`}${match[1]}`)
    .filter((candidate) => normalizeRelativePath(candidate) !== normalizeRelativePath(attachedFile));
}

async function run() {
  const index = filesByNormalizedPath(env.media.storagePath);
  const [attachments] = await pool.execute(`SELECT p.ID id,p.post_title title,p.post_date created_at,p.guid,attached.meta_value attached_file,alt.meta_value alt_text,metadata.meta_value metadata FROM wp_posts p LEFT JOIN wp_postmeta attached ON attached.post_id=p.ID AND attached.meta_key='_wp_attached_file' LEFT JOIN wp_postmeta alt ON alt.post_id=p.ID AND alt.meta_key='_wp_attachment_image_alt' LEFT JOIN wp_postmeta metadata ON metadata.post_id=p.ID AND metadata.meta_key='_wp_attachment_metadata' WHERE p.post_type='attachment' ORDER BY p.ID`);
  const summary = { attachments: attachments.length, registered: 0, normalizedMatches: 0, missingOriginals: [], variants: 0, missingVariants: [] };
  const connection = dryRun ? null : await pool.getConnection();
  try {
    if (connection) await connection.beginTransaction();
    for (const attachment of attachments) {
      const requested = safeRelativePath(attachment.attached_file);
      const item = requested ? index.get(normalizeRelativePath(requested)) : null;
      if (!item) { summary.missingOriginals.push({ id: attachment.id, path: attachment.attached_file }); continue; }
      for (const expectedPath of expectedVariantPaths(requested, attachment.metadata)) {
        if (!index.has(normalizeRelativePath(expectedPath))) summary.missingVariants.push({ id: attachment.id, path: expectedPath });
      }
      if (normalizeRelativePath(item.relative) !== String(requested).toLowerCase()) summary.normalizedMatches += 1;
      const extension = path.extname(item.relative).toLowerCase();
      const mimeType = imageMimeTypes.get(extension) || (extension === '.pdf' ? 'application/pdf' : 'application/octet-stream');
      const stats = fs.statSync(item.absolute);
      const image = dimensions(item.absolute, mimeType);
      const hash = await checksum(item.absolute);
      if (!dryRun) {
        const asset = await media.create({ legacyAttachmentId: attachment.id, sourceRelativePath: requested, storagePath: item.relative, originalFilename: path.basename(requested), filename: path.basename(item.relative), title: attachment.title || path.parse(item.relative).name, altText: attachment.alt_text || null, mimeType, extension: extension.slice(1), fileSize: stats.size, width: image.width, height: image.height, checksum: hash, isPublic: mimeType.startsWith('image/') }, connection);
        await connection.execute(`INSERT INTO cms_migration_sources(source_system,source_entity_type,source_entity_id,source_relative_path,source_checksum_sha256,target_table_name,target_record_id,metadata,source_updated_at) VALUES('wordpress','attachment',?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE source_relative_path=VALUES(source_relative_path),source_checksum_sha256=VALUES(source_checksum_sha256),target_record_id=VALUES(target_record_id),metadata=VALUES(metadata),source_updated_at=VALUES(source_updated_at),migrated_at=CURRENT_TIMESTAMP`, [String(attachment.id), requested, hash, 'cms_media_assets', asset.id, JSON.stringify({ legacyGuid: attachment.guid, mimeType }), attachment.created_at]);
        if (mimeType.startsWith('image/')) {
          for (const variant of variantsFor(item, index)) {
            const variantStats = fs.statSync(variant.absolute); const variantImage = dimensions(variant.absolute, mimeType); const variantHash = await checksum(variant.absolute); const sizeKey = variantImage.width && variantImage.height ? `${variantImage.width}x${variantImage.height}` : path.parse(variant.relative).name;
            await connection.execute(`INSERT INTO cms_media_variants(media_asset_id,variant_key,storage_path,mime_type,file_size,width,height,checksum_sha256) VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE storage_path=VALUES(storage_path),mime_type=VALUES(mime_type),file_size=VALUES(file_size),width=VALUES(width),height=VALUES(height),checksum_sha256=VALUES(checksum_sha256),updated_at=CURRENT_TIMESTAMP`, [asset.id, sizeKey, variant.relative, mimeType, variantStats.size, variantImage.width, variantImage.height, variantHash]);
            summary.variants += 1;
          }
        }
      }
      summary.registered += 1;
    }
    if (connection) await connection.commit();
    console.log(JSON.stringify({ ...summary, missingOriginalCount: summary.missingOriginals.length, missingOriginals: summary.missingOriginals.slice(0, 25), missingVariantCount: summary.missingVariants.length, missingVariants: summary.missingVariants.slice(0, 25) }, null, 2));
  } catch (error) {
    if (connection) await connection.rollback();
    throw error;
  } finally { if (connection) connection.release(); await pool.end(); }
}
run().catch((error) => { console.error(error); process.exit(1); });
