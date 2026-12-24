'use strict';

// Read-only local CMS inventory used for Phase 5E.1 coverage planning.
const { pool } = require('../src/config/database');

async function main() {
  const [rows] = await pool.query(`
    SELECT d.id, d.title, d.slug, d.document_type, d.status, d.is_trashed, d.version,
      COUNT(s.id) AS section_count,
      SUM(CASE WHEN s.is_active = 1 THEN 1 ELSE 0 END) AS active_sections,
      SUM(CASE WHEN JSON_EXTRACT(s.advanced, '$.cmsSemantic') IS NOT NULL THEN 1 ELSE 0 END) AS semantic_sections,
      GROUP_CONCAT(DISTINCT s.section_type ORDER BY s.section_type SEPARATOR ', ') AS section_types
    FROM admin_page_documents d
    LEFT JOIN admin_page_sections s ON s.document_id = d.id
    GROUP BY d.id, d.title, d.slug, d.document_type, d.status, d.is_trashed, d.version
    ORDER BY d.document_type, d.id
  `);
  process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
  const [widgets] = await pool.query(`
    SELECT d.id AS document_id, d.slug, s.section_type, s.section_order,
      JSON_LENGTH(JSON_EXTRACT(s.content, '$.widgets')) AS widget_count,
      JSON_EXTRACT(s.content, '$.widgets') AS widgets
    FROM admin_page_documents d
    JOIN admin_page_sections s ON s.document_id = d.id
    WHERE d.is_trashed = 0
    ORDER BY d.id, s.section_order
  `);
  const summary = widgets.map((row) => {
    const list = typeof row.widgets === 'string' ? JSON.parse(row.widgets || '[]') : (row.widgets || []);
    return { document_id: row.document_id, slug: row.slug, section_type: row.section_type, section_order: row.section_order, widget_count: row.widget_count, widget_sources: list.map((item) => item.source || item.type || 'unknown') };
  });
  process.stdout.write(`WIDGET_SUMMARY\n${JSON.stringify(summary, null, 2)}\n`);
}

main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; }).finally(() => pool.end());
