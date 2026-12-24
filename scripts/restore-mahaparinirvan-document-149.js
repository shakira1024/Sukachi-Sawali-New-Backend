/*
 * One-time, transaction-safe restoration of CMS document 149 from the
 * independently migrated legacy draft (document 148). It never changes a
 * published snapshot: only the current working draft sections are replaced.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { imageSize } = require('image-size');
const { pool } = require('../src/config/database');
const revisions = require('../src/models/pageRevisions.model');

const TARGET_DOCUMENT_ID = 149;
const SOURCE_DOCUMENT_ID = 148;
const LEGACY_PAGE_ID = 18951;
const ADMIN_ID = 1;
const uploads = path.resolve(__dirname, '..', 'uploads');

const posters = [
  { legacyId: 20239, storagePath: '2026/12/Gemini_Generated_Image_mpq93umpq93umpq9.jpg', title: 'Mahaparinirvan Din Seva Drive poster' },
  { legacyId: 20238, storagePath: '2026/12/Gemini_Generated_Image_yj5s6yyj5s6yyj5s.jpg', title: 'Mahaparinirvan Din Seva Drive Marathi poster' },
];

const qrImage = {
  legacyAttachmentId: null,
  mediaId: 1784,
  url: '/uploads/2025/05/Qr-image.jpeg',
  alt: 'Sukachi Sawali Welfare Foundation donation QR code',
  unresolved: false,
};

function fileAsset(poster) {
  const absolute = path.join(uploads, poster.storagePath);
  if (!fs.existsSync(absolute)) throw Error(`Required poster file is not available: ${poster.storagePath}`);
  const dimensions = imageSize(fs.readFileSync(absolute));
  const extension = path.extname(absolute).slice(1).toLowerCase();
  return {
    legacyAttachmentId: poster.legacyId,
    sourceRelativePath: poster.storagePath,
    storagePath: poster.storagePath,
    originalFilename: path.basename(absolute),
    filename: path.basename(absolute),
    title: poster.title,
    altText: poster.title,
    caption: '',
    mimeType: extension === 'png' ? 'image/png' : 'image/jpeg',
    extension,
    fileSize: fs.statSync(absolute).size,
    width: dimensions.width || null,
    height: dimensions.height || null,
    checksum: crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex'),
    isPublic: true,
  };
}

async function upsertPoster(connection, poster) {
  const asset = fileAsset(poster);
  await connection.execute(
    `INSERT INTO cms_media_assets(legacy_wp_attachment_id,source_relative_path,storage_path,original_filename,filename,title,alt_text,caption,mime_type,file_extension,file_size,width,height,checksum_sha256,is_public,created_by)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE source_relative_path=VALUES(source_relative_path),storage_path=VALUES(storage_path),original_filename=VALUES(original_filename),filename=VALUES(filename),title=VALUES(title),alt_text=VALUES(alt_text),mime_type=VALUES(mime_type),file_extension=VALUES(file_extension),file_size=VALUES(file_size),width=VALUES(width),height=VALUES(height),checksum_sha256=VALUES(checksum_sha256),is_public=1,is_trashed=0,updated_at=CURRENT_TIMESTAMP`,
    [asset.legacyAttachmentId, asset.sourceRelativePath, asset.storagePath, asset.originalFilename, asset.filename, asset.title, asset.altText, asset.caption, asset.mimeType, asset.extension, asset.fileSize, asset.width, asset.height, asset.checksum, 1, ADMIN_ID],
  );
  const [[row]] = await connection.execute('SELECT id,storage_path FROM cms_media_assets WHERE legacy_wp_attachment_id=? AND is_trashed=0', [poster.legacyId]);
  if (!row) throw Error(`Unable to register media for attachment ${poster.legacyId}`);
  const [mapping] = await connection.execute("SELECT id FROM cms_migration_sources WHERE source_system='wordpress' AND source_entity_type='attachment' AND source_entity_id=? AND target_table_name='cms_media_assets'", [String(poster.legacyId)]);
  const metadata = JSON.stringify({ migration: 'mahaparinirvan-restoration', legacyPageId: LEGACY_PAGE_ID, sourceRelativePath: poster.storagePath });
  if (mapping.length) await connection.execute('UPDATE cms_migration_sources SET target_record_id=?,source_relative_path=?,source_checksum_sha256=?,metadata=?,migrated_at=NOW() WHERE id=?', [row.id, poster.storagePath, asset.checksum, metadata, mapping[0].id]);
  else await connection.execute('INSERT INTO cms_migration_sources(source_system,source_entity_type,source_entity_id,source_relative_path,source_checksum_sha256,target_table_name,target_record_id,metadata) VALUES(?,?,?,?,?,?,?,?)', ['wordpress', 'attachment', String(poster.legacyId), poster.storagePath, asset.checksum, 'cms_media_assets', row.id, metadata]);
  return { ...row, legacyId: poster.legacyId };
}

function clone(value) { return JSON.parse(JSON.stringify(value)); }

function localizeMedia(value, mediaByLegacyId) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => localizeMedia(item, mediaByLegacyId));
  const next = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, localizeMedia(item, mediaByLegacyId)]));
  const legacy = Number(next.legacyAttachmentId || next.id || 0);
  if (mediaByLegacyId.has(legacy) && (Object.prototype.hasOwnProperty.call(next, 'legacyAttachmentId') || Object.prototype.hasOwnProperty.call(next, 'originalUrl'))) {
    const media = mediaByLegacyId.get(legacy);
    next.mediaId = media.id;
    next.url = `/uploads/${media.storage_path}`;
    next.unresolved = false;
  }
  return next;
}

function decorate(sections, postersByLegacyId) {
  const roles = ['hero', 'hero-poster-pending', 'introduction-and-donation', 'event-plan', 'impact-calculator', 'need-and-story', 'foundation-contribution-heading', 'foundation-posters', 'foundation-message', 'volunteers', 'advocacy-actions', 'join-and-gallery'];
  return sections.map((source, index) => {
    const content = localizeMedia(clone(source.content), postersByLegacyId);
    const advanced = { ...clone(source.advanced), eventLayout: roles[index], restoredFromDocument: SOURCE_DOCUMENT_ID, restoredFromLegacyPage: LEGACY_PAGE_ID };
    if (index === 0) advanced.heroMedia = { legacyAttachmentId: 20237, unresolved: true, sourceRelativePath: '2026/12/Gemini_Generated_Image_ylck0xylck0xylck.webp' };
    if (index === 1) advanced.pendingMedia = [{ legacyAttachmentId: 20237, sourceRelativePath: '2026/12/Gemini_Generated_Image_ylck0xylck0xylck.webp', role: 'hero-main-poster' }];
    if (index === 2) content.widgets.push({
      id: 'mahaparinirvan-donation-sidebar', source: 'cms-donation-card', type: 'text-image',
      content: { heading: 'Support the Mahaparinirvan Din Seva Drive', description: 'Your contribution supports nourishment and dignity for vulnerable children and women.', image: qrImage, button: { label: 'Donate Now', url: '/donate-to-sukachi-sawali-welfare-foundation' }, items: [] },
      style: { layout: 'donation-sidebar' }, advanced: { managedBy: 'cms' },
    });
    return { sectionType: index === 0 ? 'hero' : source.section_type, sectionOrder: index + 1, content, style: clone(source.style), advanced };
  });
}

async function run() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[source]] = await connection.execute('SELECT * FROM admin_page_documents WHERE id=? FOR UPDATE', [SOURCE_DOCUMENT_ID]);
    const [[target]] = await connection.execute('SELECT * FROM admin_page_documents WHERE id=? FOR UPDATE', [TARGET_DOCUMENT_ID]);
    if (!source || !target) throw Error('Source or target CMS document was not found.');
    if (Number(source.legacy_wp_page_id) !== LEGACY_PAGE_ID || target.legacy_wp_page_id !== null) throw Error('Legacy mapping changed since approval; no changes applied.');

    const [sourceSections] = await connection.execute('SELECT section_type,section_order,is_active,content,style,advanced FROM admin_page_sections WHERE document_id=? ORDER BY section_order FOR UPDATE', [SOURCE_DOCUMENT_ID]);
    if (sourceSections.length !== 12) throw Error(`Expected 12 source sections; found ${sourceSections.length}.`);
    const [existingMap] = await connection.execute("SELECT id,target_record_id FROM cms_migration_sources WHERE source_system='wordpress' AND source_entity_type='page' AND source_entity_id=? AND target_table_name='admin_page_documents' FOR UPDATE", [String(LEGACY_PAGE_ID)]);
    if (existingMap.length !== 1 || Number(existingMap[0].target_record_id) !== SOURCE_DOCUMENT_ID) throw Error('Legacy migration source is inconsistent; no changes applied.');

    const posterRows = await Promise.all(posters.map((poster) => upsertPoster(connection, poster)));
    const posterMap = new Map(posterRows.map((row) => [Number(row.legacyId), row]));
    const restored = decorate(sourceSections.map((row) => ({ ...row, content: JSON.parse(row.content), style: JSON.parse(row.style), advanced: JSON.parse(row.advanced) })), posterMap);

    await revisions.readSnapshot(connection, TARGET_DOCUMENT_ID, ADMIN_ID, 'Before Mahaparinirvan restoration');
    await connection.execute('UPDATE admin_page_documents SET legacy_wp_page_id=NULL,version=version+1 WHERE id=?', [SOURCE_DOCUMENT_ID]);
    await connection.execute('UPDATE admin_page_documents SET legacy_wp_page_id=?,description=?,seo_title=?,meta_description=?,version=version+1 WHERE id=?', [LEGACY_PAGE_ID, 'Mahaparinirvan Din Seva Drive 2026: a tribute of dignity and nourishment.', 'Mahaparinirvan Din Seva Drive 2026 | Sukachi Sawali Welfare Foundation', 'Honour Dr. Babasaheb Ambedkar through nourishment for children and dignity for women.', TARGET_DOCUMENT_ID]);
    await connection.execute('UPDATE cms_migration_sources SET target_record_id=?,metadata=?,migrated_at=NOW() WHERE id=?', [TARGET_DOCUMENT_ID, JSON.stringify({ mode: 'database-first-draft', sourceStatus: 'publish', transferredFromDocument: SOURCE_DOCUMENT_ID, transferredToDocument: TARGET_DOCUMENT_ID }), existingMap[0].id]);
    await connection.execute('DELETE FROM admin_page_sections WHERE document_id=?', [TARGET_DOCUMENT_ID]);
    for (const section of restored) await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,is_active,content,style,advanced,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?)', [TARGET_DOCUMENT_ID, section.sectionType, section.sectionOrder, 1, JSON.stringify(section.content), JSON.stringify(section.style), JSON.stringify(section.advanced), ADMIN_ID, ADMIN_ID]);
    await connection.commit();
    console.log(JSON.stringify({ restoredDocument: TARGET_DOCUMENT_ID, sourceDocumentPreserved: SOURCE_DOCUMENT_ID, posters: posterRows, sections: restored.length, publishedSnapshotUntouched: true }, null, 2));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); await pool.end(); }
}
run().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
