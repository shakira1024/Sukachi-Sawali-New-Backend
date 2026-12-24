/*
 * Read-only audit of CMS section content. It reports empty derived repeater
 * fields while checking preserved Elementor settings for source content.
 */
const fs = require('fs');
const path = require('path');
const { pool } = require('../src/config/database');

const output = path.join(__dirname, '..', 'reports', 'cms-rendering-content-audit.json');
const sourceKeys = ['ekit_accordion_items', 'accordion_list', 'faq_list', 'icon_list', 'item_list', 'repeater', 'gallery', 'ekit_gallery', 'client_logo_list'];
const text = (value) => typeof value === 'string' ? value.trim() : '';

function widgetAudit(widget) {
  const content = widget.content && typeof widget.content === 'object' ? widget.content : {};
  const settings = widget.style?.elementor && typeof widget.style.elementor === 'object' ? widget.style.elementor : {};
  const sourceItems = sourceKeys.map((key) => settings[key]).find(Array.isArray);
  const items = Array.isArray(content.items) ? content.items : [];
  const blankItems = items.filter((item) => {
    const row = item && typeof item === 'object' ? item : {};
    return !text(row.title) && !text(row.description) && !text(row.richText) && !row.image;
  }).length;
  return {
    id: widget.id,
    source: widget.source,
    itemCount: items.length,
    sourceItemCount: Array.isArray(sourceItems) ? sourceItems.length : 0,
    blankItems,
    hasHeading: Boolean(text(content.heading)),
    hasDescription: Boolean(text(content.description) || text(content.richText)),
    hasImage: Boolean(content.image),
  };
}

async function run() {
  const [rows] = await pool.execute(
    'SELECT d.id,d.title,d.status,s.id section_id,s.section_type,s.content ' +
    'FROM admin_page_documents d LEFT JOIN admin_page_sections s ON s.document_id=d.id ' +
    'WHERE d.is_trashed=0 ORDER BY d.id,s.section_order',
  );
  const documents = new Map();
  for (const row of rows) {
    if (!documents.has(row.id)) {
      documents.set(row.id, {
        documentId: row.id, title: row.title, status: row.status, sectionCount: 0,
        widgetCount: 0, sourceWidgetReferences: 0, blankRepeaterItems: 0, findings: [],
      });
    }
    const document = documents.get(row.id);
    if (!row.section_id) continue;
    document.sectionCount += 1;
    let content = {};
    try { content = JSON.parse(row.content || '{}'); }
    catch { document.findings.push({ sectionId: row.section_id, finding: 'Invalid content JSON' }); continue; }
    const widgets = Array.isArray(content.widgets) ? content.widgets : [];
    document.widgetCount += widgets.length;
    document.sourceWidgetReferences += Array.isArray(content.sourceWidgetIds) ? content.sourceWidgetIds.length : 0;
    for (const widget of widgets) {
      const audit = widgetAudit(widget);
      document.blankRepeaterItems += audit.blankItems;
      if (audit.sourceItemCount && audit.blankItems) {
        document.findings.push({ sectionId: row.section_id, sectionType: row.section_type, ...audit, finding: 'Repeater source exists but derived item fields are blank' });
      }
    }
  }
  const all = [...documents.values()];
  const report = {
    generatedAt: new Date().toISOString(),
    documents: all,
    summary: {
      documents: documents.size,
      scaffoldDocuments: all.filter((document) => !document.sectionCount).map((document) => document.documentId),
      blankRepeaterItems: all.reduce((sum, document) => sum + document.blankRepeaterItems, 0),
    },
  };
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ report: path.relative(path.join(__dirname, '..'), output), ...report.summary }, null, 2));
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
