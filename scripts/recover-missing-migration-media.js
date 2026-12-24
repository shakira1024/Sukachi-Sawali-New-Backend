/*
 * Recovers only unresolved media referenced by the WordPress-page readiness
 * report. It copies one verified original at a time into Backend/uploads and
 * registers it idempotently. Default mode is read-only.
 *
 * Usage:
 *   node scripts/recover-missing-migration-media.js --dry-run
 *   node scripts/recover-missing-migration-media.js --execute --approved
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pool } = require('../src/config/database');
const env = require('../src/config/env');
const media = require('../src/models/media.model');
const { dimensions, imageMimeTypes, safeRelativePath } = require('../src/utils/media');

const args = process.argv.slice(2);
const execute = args.includes('--execute');
const approved = args.includes('--approved');
const reportPath = path.join(__dirname, '..', 'reports', 'wordpress-pages-migration-readiness.json');
const sourceRoots = [
  path.resolve('C:/xampp/htdocs/sukachisavali/wordpress/wp-content/uploads'),
  path.resolve('C:/xampp/htdocs/sukachisavali/wp-content/uploads'),
];

function sha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(filePath)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

function relativePathFromUrl(url) {
  try {
    const pathname = new URL(url).pathname;
    const marker = '/wp-content/uploads/';
    const index = pathname.indexOf(marker);
    return index >= 0 ? safeRelativePath(decodeURIComponent(pathname.slice(index + marker.length))) : null;
  } catch {
    return null;
  }
}

function collectReferences(report) {
  const unique = new Map();
  for (const page of report.pages || []) {
    for (const item of page.unresolvedMedia || []) {
      const id = Number(item.legacyAttachmentId);
      if (!Number.isSafeInteger(id) || !item.originalUrl) continue;
      if (!unique.has(id)) unique.set(id, { legacyAttachmentId: id, originalUrl: item.originalUrl, altText: item.alt || '', pages: [] });
      unique.get(id).pages.push({ id: page.legacyPageId, title: page.title });
    }
  }
  return [...unique.values()];
}

function findVerifiedOriginal(relativePath) {
  for (const root of sourceRoots) {
    const candidate = path.resolve(root, relativePath);
    if (candidate.startsWith(`${root}${path.sep}`) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

async function upsertSource(connection, reference, assetId, relativePath, checksum) {
  await connection.execute(
    `INSERT INTO cms_migration_sources(source_system,source_entity_type,source_entity_id,source_relative_path,source_checksum_sha256,target_table_name,target_record_id,metadata)
     VALUES('wordpress','attachment',?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE source_relative_path=VALUES(source_relative_path),source_checksum_sha256=VALUES(source_checksum_sha256),target_table_name=VALUES(target_table_name),target_record_id=VALUES(target_record_id),metadata=VALUES(metadata),migrated_at=CURRENT_TIMESTAMP`,
    [String(reference.legacyAttachmentId), relativePath, checksum, 'cms_media_assets', assetId, JSON.stringify({ originalUrl: reference.originalUrl, recoveredFromLocalUploads: true })],
  );
}

async function run() {
  if (execute && !approved) throw Error('Write mode requires --execute and --approved.');
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  const references = collectReferences(report);
  const connection = execute ? await pool.getConnection() : null;
  const summary = { dryRun: !execute, uniqueReferences: references.length, registered: 0, reused: 0, copied: 0, unavailable: [], recovered: [] };
  try {
    if (connection) await connection.beginTransaction();
    for (const reference of references) {
      const relativePath = relativePathFromUrl(reference.originalUrl);
      const sourcePath = relativePath && findVerifiedOriginal(relativePath);
      if (!relativePath || !sourcePath) {
        summary.unavailable.push({ legacyAttachmentId: reference.legacyAttachmentId, originalUrl: reference.originalUrl, pages: reference.pages });
        continue;
      }
      const checksum = await sha256(sourcePath);
      const [[byLegacy]] = await pool.execute('SELECT id,storage_path FROM cms_media_assets WHERE legacy_wp_attachment_id=? LIMIT 1', [reference.legacyAttachmentId]);
      const [[byChecksum]] = byLegacy ? [[]] : await pool.execute('SELECT id,storage_path FROM cms_media_assets WHERE checksum_sha256=? LIMIT 1', [checksum]);
      const existing = byLegacy || byChecksum;
      if (!execute) {
        summary.recovered.push({ legacyAttachmentId: reference.legacyAttachmentId, relativePath, sourcePath, action: existing ? 'reuse-registered-asset' : 'copy-and-register', pages: reference.pages });
        continue;
      }
      if (existing) {
        await upsertSource(connection, reference, existing.id, relativePath, checksum);
        summary.reused += 1;
        summary.recovered.push({ legacyAttachmentId: reference.legacyAttachmentId, relativePath, mediaId: Number(existing.id), action: 'reused-registered-asset', pages: reference.pages });
        continue;
      }
      const destination = path.resolve(env.media.storagePath, relativePath);
      if (!destination.startsWith(`${env.media.storagePath}${path.sep}`)) throw Error(`Unsafe storage path for ${reference.legacyAttachmentId}`);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      if (!fs.existsSync(destination)) fs.copyFileSync(sourcePath, destination);
      const extension = path.extname(destination).toLowerCase();
      const mimeType = imageMimeTypes.get(extension);
      if (!mimeType) throw Error(`Unsupported recovered file type for ${reference.legacyAttachmentId}`);
      const stats = fs.statSync(destination);
      const image = dimensions(destination, mimeType);
      const asset = await media.create({
        legacyAttachmentId: reference.legacyAttachmentId,
        sourceRelativePath: relativePath,
        storagePath: relativePath,
        originalFilename: path.basename(relativePath),
        filename: path.basename(relativePath),
        title: path.parse(relativePath).name,
        altText: reference.altText || null,
        mimeType,
        extension: extension.slice(1),
        fileSize: stats.size,
        width: image.width,
        height: image.height,
        checksum,
        isPublic: true,
      }, connection);
      await upsertSource(connection, reference, asset.id, relativePath, checksum);
      summary.copied += 1;
      summary.registered += 1;
      summary.recovered.push({ legacyAttachmentId: reference.legacyAttachmentId, relativePath, mediaId: Number(asset.id), action: 'copied-and-registered', pages: reference.pages });
    }
    if (connection) await connection.commit();
    console.log(JSON.stringify(summary, null, 2));
  } catch (error) {
    if (connection) await connection.rollback();
    throw error;
  } finally {
    if (connection) connection.release();
    await pool.end();
  }
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; });
