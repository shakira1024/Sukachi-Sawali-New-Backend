/* One-time, approval-gated migration. Run with --apply; default is read-only. */
const fs = require('fs');
const path = require('path');
const { pool } = require('../src/config/database');
const revisions = require('../src/models/pageRevisions.model');

const targets = [
  { wpId: 16024, documentId: 6 }, { wpId: 2263, documentId: 129 },
  { wpId: 15937, documentId: 66 }, { wpId: 14223, documentId: 134 }, { wpId: 14739, documentId: 135 },
  { wpId: 16282, documentId: 63 }, { wpId: 15007, documentId: 64 },
  { wpId: 18951, documentId: 149 }, { wpId: 19347, documentId: 140 },
  { wpId: 14196, documentId: 145 }, { wpId: 14207, documentId: 146 },
  { wpId: 14952, documentId: 147 }, { wpId: 14933, documentId: 151 },
];
const metaKeys = ['_yoast_wpseo_title', '_yoast_wpseo_metadesc'];
const apply = process.argv.includes('--apply');
const requestedDocumentId = Number((process.argv.find((arg) => arg.startsWith('--document=')) || '').split('=')[1]) || null;

async function main() {
  const selectedTargets = requestedDocumentId
    ? targets.filter((target) => target.documentId === requestedDocumentId)
    : targets;
  if (requestedDocumentId && !selectedTargets.length) {
    throw new Error(`CMS document ${requestedDocumentId} is not in the approved Yoast migration mapping.`);
  }
  const ids = selectedTargets.map(({ wpId }) => wpId);
  const [meta] = await pool.execute(`SELECT post_id,meta_key,meta_value FROM wp_postmeta WHERE post_id IN (${ids.map(() => '?').join(',')}) AND meta_key IN (?,?)`, [...ids, ...metaKeys]);
  const values = new Map(selectedTargets.map((target) => [target.wpId, { ...target, seo_title: null, meta_description: null }]));
  meta.forEach((row) => { const target = values.get(Number(row.post_id)); if (target) target[row.meta_key === '_yoast_wpseo_title' ? 'seo_title' : 'meta_description'] = row.meta_value || null; });
  const manifest = { generatedAt: new Date().toISOString(), source: 'one-time Yoast SQL extraction', targets: [...values.values()] };
  const reportDir = path.join(__dirname, '..', 'migration-reports'); fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'yoast-seo-manifest.json'), JSON.stringify(manifest, null, 2));
  if (!apply) { console.log(JSON.stringify(manifest, null, 2)); return; }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const target of values.values()) {
      const [[doc]] = await connection.execute('SELECT id,seo_title,meta_description FROM admin_page_documents WHERE id=? FOR UPDATE', [target.documentId]);
      if (!doc) throw new Error(`CMS document ${target.documentId} missing`);
      if (doc.seo_title === target.seo_title && doc.meta_description === target.meta_description) continue;
      if ((doc.seo_title || doc.meta_description) && !process.argv.includes('--force')) {
        console.warn(`Conflict skipped for CMS document ${target.documentId}; use --force only after approval.`); continue;
      }
      await revisions.readSnapshot(connection, target.documentId, 1, 'Backup before one-time Yoast SEO migration');
      await connection.execute('UPDATE admin_page_documents SET seo_title=?,meta_description=?,version=version+1 WHERE id=?', [target.seo_title, target.meta_description, target.documentId]);
      await revisions.readSnapshot(connection, target.documentId, 1, 'Draft migrated Yoast SEO values');
    }
    await connection.commit(); console.log('SEO migration completed; no pages were published.');
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
