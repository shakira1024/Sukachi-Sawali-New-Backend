/* Stores WordPress SEO source metadata on untouched, draft imported sections.
 * Usage: node scripts/preserve-imported-page-seo.js --page=2263 --page=14223 --execute --approved
 */
const { pool } = require('../src/config/database');
const ids = process.argv.filter((arg) => arg.startsWith('--page=')).map((arg) => Number(arg.slice(7))).filter(Number.isSafeInteger);
const execute = process.argv.includes('--execute') && process.argv.includes('--approved');

async function run() {
  if (!ids.length || !execute) throw Error('Requires at least one --page plus --execute --approved.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const legacyId of ids) {
      const [[document]] = await connection.execute('SELECT id,version,status FROM admin_page_documents WHERE legacy_wp_page_id=? FOR UPDATE', [legacyId]);
      if (!document || document.status !== 'draft' || Number(document.version) !== 1) throw Error(`Document for ${legacyId} is not an untouched draft.`);
      const [[revision]] = await connection.execute('SELECT COUNT(*) count FROM admin_page_revisions WHERE document_id=?', [document.id]);
      if (Number(revision.count) !== 0) throw Error(`Document ${document.id} has revisions and is protected.`);
      const [seoRows] = await connection.execute("SELECT meta_key,meta_value FROM wp_postmeta WHERE post_id=? AND meta_key LIKE '_yoast_wpseo_%'", [legacyId]);
      if (!seoRows.length) continue;
      const seo = Object.fromEntries(seoRows.map((row) => [row.meta_key, row.meta_value]));
      const [[section]] = await connection.execute('SELECT id,advanced FROM admin_page_sections WHERE document_id=? ORDER BY section_order LIMIT 1 FOR UPDATE', [document.id]);
      if (!section) continue;
      const advanced = JSON.parse(section.advanced || '{}');
      advanced.migration = { ...(advanced.migration || {}), wordpressSeo: seo, legacyPageId: legacyId };
      await connection.execute('UPDATE admin_page_sections SET advanced=?,version=version+1 WHERE id=?', [JSON.stringify(advanced), section.id]);
    }
    await connection.commit(); console.log(JSON.stringify({ preservedSeoForLegacyPages: ids }, null, 2));
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}
run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
