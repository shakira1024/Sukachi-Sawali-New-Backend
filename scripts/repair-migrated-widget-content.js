/*
 * Backfills empty CMS widget fields from the preserved Elementor settings
 * already stored with each imported widget. It never imports WordPress data,
 * never overwrites a non-empty CMS value, and creates a reversible revision
 * snapshot before changing each affected draft document.
 *
 * Usage:
 *   node scripts/repair-migrated-widget-content.js --dry-run
 *   node scripts/repair-migrated-widget-content.js --execute --approved
 */
const { pool } = require('../src/config/database');
const revisions = require('../src/models/pageRevisions.model');

const args = process.argv.slice(2);
const execute = args.includes('--execute');
const approved = args.includes('--approved');
const htmlText = (value) => typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';
const first = (source, keys) => keys.map((key) => source?.[key]).find((value) => value !== undefined && value !== null && value !== '');
const isBlank = (value) => value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

function mergeItem(current, source) {
  const next = { ...(current && typeof current === 'object' ? current : {}) };
  const rawDescription = first(source, ['acc_content', 'content', 'description', 'description_text', 'testimonial_content', 'text']);
  const title = first(source, ['acc_title', 'title', 'title_text', 'heading', 'label', 'text', 'client_name', 'name']);
  const designation = first(source, ['client_designation', 'designation', 'subtitle', 'sub_title', 'position']);
  const rating = first(source, ['rating', 'rating_scale', 'star_rating']);
  if (isBlank(next.title) && title) next.title = htmlText(title);
  if (isBlank(next.description) && rawDescription) next.description = htmlText(rawDescription);
  if (isBlank(next.richText) && typeof rawDescription === 'string' && /<[^>]+>/.test(rawDescription)) next.richText = rawDescription;
  if (isBlank(next.designation) && designation) next.designation = htmlText(designation);
  if (isBlank(next.rating) && rating !== undefined) next.rating = rating;
  if (isBlank(next.url) && source?.link?.url) next.url = source.link.url;
  if (isBlank(next.icon) && source?.selected_icon) next.icon = source.selected_icon;
  return next;
}

function widgetSettings(widget) {
  return widget?.style?.elementor && typeof widget.style.elementor === 'object' ? widget.style.elementor : {};
}

function normalizeWidget(widget) {
  const next = structuredClone(widget);
  const content = next.content && typeof next.content === 'object' ? next.content : {};
  const settings = widgetSettings(next);
  const source = String(next.source || '');
  const before = JSON.stringify(content);
  const rawDescription = source === 'text-editor'
    ? settings.editor
    : first(settings, ['description', 'description_text', 'content', 'text', 'sub_title', 'ekit_image_box_description_text', 'testimonial_content']);
  const heading = first(settings, ['title', 'heading', 'heading_title', 'title_text', 'ekit_image_box_title_text', 'client_name']);
  if (isBlank(content.heading) && heading) content.heading = htmlText(heading);
  if (isBlank(content.description) && rawDescription) content.description = htmlText(rawDescription);
  if (isBlank(content.richText) && typeof rawDescription === 'string' && /<[^>]+>/.test(rawDescription)) content.richText = rawDescription;
  if (isBlank(content.counter)) {
    const counter = first(settings, ['number', 'ending_number', 'counter_number']);
    if (counter !== undefined) content.counter = counter;
  }
  if (isBlank(content.rating)) {
    const rating = first(settings, ['rating', 'rating_scale', 'star_rating']);
    if (rating !== undefined) content.rating = rating;
  }
  const sourceItems = first(settings, ['ekit_accordion_items', 'accordion_list', 'faq_list', 'icon_list', 'item_list', 'repeater', 'gallery', 'ekit_gallery', 'client_logo_list']);
  if (Array.isArray(sourceItems)) {
    const currentItems = Array.isArray(content.items) ? content.items : [];
    content.items = sourceItems.map((item, index) => mergeItem(currentItems[index], item));
  }
  next.content = content;
  return { widget: next, changed: JSON.stringify(content) !== before };
}

function normalizeSection(section) {
  const content = JSON.parse(section.content || '{}');
  if (!Array.isArray(content.widgets)) return { content, changed: false, widgetsChanged: 0 };
  let widgetsChanged = 0;
  content.widgets = content.widgets.map((widget) => {
    const normalized = normalizeWidget(widget);
    if (normalized.changed) widgetsChanged += 1;
    return normalized.widget;
  });
  return { content, changed: widgetsChanged > 0, widgetsChanged };
}

async function run() {
  if (execute && !approved) throw Error('Write mode requires --execute and --approved.');
  const [sections] = await pool.execute(`SELECT s.id,s.document_id,s.content FROM admin_page_sections s
    INNER JOIN admin_page_documents d ON d.id=s.document_id
    WHERE d.is_trashed=0 AND d.status='draft' ORDER BY s.document_id,s.section_order`);
  const changes = [];
  for (const section of sections) {
    const normalized = normalizeSection(section);
    if (normalized.changed) changes.push({ id: section.id, documentId: section.document_id, content: normalized.content, widgetsChanged: normalized.widgetsChanged });
  }
  if (!execute) {
    console.log(JSON.stringify({ dryRun: true, scannedSections: sections.length, changedSections: changes.length, changedWidgets: changes.reduce((sum, item) => sum + item.widgetsChanged, 0), documents: [...new Set(changes.map((item) => item.documentId))] }, null, 2));
    return;
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const documentIds = [...new Set(changes.map((item) => item.documentId))];
    for (const documentId of documentIds) await revisions.readSnapshot(connection, documentId, null, 'Before normalizing imported widget content');
    for (const change of changes) {
      await connection.execute('UPDATE admin_page_sections SET content=?,version=version+1 WHERE id=?', [JSON.stringify(change.content), change.id]);
    }
    for (const documentId of documentIds) await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [documentId]);
    await connection.commit();
    console.log(JSON.stringify({ dryRun: false, scannedSections: sections.length, changedSections: changes.length, changedWidgets: changes.reduce((sum, item) => sum + item.widgetsChanged, 0), documents: documentIds }, null, 2));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
