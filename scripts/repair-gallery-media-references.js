/* Repairs only newly-imported, untouched gallery drafts after a parser fix.
 * Usage: node scripts/repair-gallery-media-references.js --page=15013 --page=19347 --execute --approved
 */
const { pool } = require('../src/config/database');
const env = require('../src/config/env');
const ids = process.argv.filter((arg) => arg.startsWith('--page=')).map((arg) => Number(arg.slice(7))).filter(Number.isSafeInteger);
const execute = process.argv.includes('--execute') && process.argv.includes('--approved');

async function run() {
  if (!ids.length) throw Error('At least one legacy page ID is required.');
  if (!execute) throw Error('Repair writes require --execute --approved.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const legacyId of ids) {
      const [[document]] = await connection.execute('SELECT id,version,status FROM admin_page_documents WHERE legacy_wp_page_id=? FOR UPDATE', [legacyId]);
      if (!document || document.status !== 'draft' || Number(document.version) !== 1) throw Error(`Document for legacy page ${legacyId} is not an untouched draft.`);
      const [[revision]] = await connection.execute('SELECT COUNT(*) count FROM admin_page_revisions WHERE document_id=?', [document.id]);
      if (Number(revision.count) !== 0) throw Error(`Document ${document.id} has revisions and is protected.`);
      const [sections] = await connection.execute('SELECT id,content FROM admin_page_sections WHERE document_id=? FOR UPDATE', [document.id]);
      for (const section of sections) {
        const content = JSON.parse(section.content);
        let changed = false;
        for (const widget of content.widgets || []) {
          if (widget.source !== 'image-gallery') continue;
          const gallery = widget.style?.elementor?.wp_gallery;
          if (!Array.isArray(gallery)) continue;
          const items = [];
          for (const entry of gallery) {
            const [[asset]] = await connection.execute('SELECT id,storage_path FROM cms_media_assets WHERE legacy_wp_attachment_id=? AND is_trashed=0', [Number(entry.id)]);
            items.push({
              title: '', description: '',
              image: asset
                ? { legacyAttachmentId: Number(entry.id), mediaId: Number(asset.id), url: `${env.media.publicBaseUrl}/${asset.storage_path}`, alt: '', unresolved: false }
                : { legacyAttachmentId: Number(entry.id), mediaId: null, url: null, originalUrl: entry.url || null, alt: '', unresolved: true },
              icon: null, url: null,
            });
          }
          widget.content.items = items;
          changed = true;
        }
        if (changed) await connection.execute('UPDATE admin_page_sections SET content=?,version=version+1 WHERE id=?', [JSON.stringify(content), section.id]);
      }
    }
    await connection.commit(); console.log(JSON.stringify({ repairedLegacyPages: ids }, null, 2));
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}
run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
