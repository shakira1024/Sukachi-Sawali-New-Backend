/*
 * Adds only missing derived CMS fields from the local Elementor source for an
 * existing document. It preserves section/document IDs, ordering, non-empty
 * editor values, revisions, and published snapshots.
 *
 * Usage:
 *   node scripts/enrich-cms-document-from-elementor.js --document=6 --dry-run
 *   node scripts/enrich-cms-document-from-elementor.js --document=6 --execute --approved
 */
const { pool } = require('../src/config/database');
const revisions = require('../src/models/pageRevisions.model');
const env = require('../src/config/env');
const { normalizeRelativePath } = require('../src/utils/media');

const args = process.argv.slice(2);
const execute = args.includes('--execute');
const approved = args.includes('--approved');
const documentId = Number((args.find((arg) => arg.startsWith('--document=')) || '').slice(11));
const htmlText = (value) => typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';
const first = (source, keys) => keys.map((key) => source?.[key]).find((value) => value !== undefined && value !== null && value !== '');
const blank = (value) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

function mediaRef(value, media) {
  const image = value && typeof value === 'object' ? value : typeof value === 'string' ? { url: value } : null;
  if (!image) return null;
  const legacyAttachmentId = Number(image.id || image.attachment_id || image.image_id) || null;
  const candidate = image.url || image.src || '';
  let asset = legacyAttachmentId ? media.byLegacyId.get(legacyAttachmentId) : null;
  if (!asset && candidate) {
    try {
      const marker = '/wp-content/uploads/';
      const pathname = new URL(candidate).pathname;
      if (pathname.includes(marker)) asset = media.byPath.get(normalizeRelativePath(pathname.split(marker)[1]));
    } catch { /* retain no runtime URL when invalid */ }
  }
  return {
    legacyAttachmentId,
    mediaId: asset ? Number(asset.id) : null,
    url: asset ? env.media.publicBaseUrl + '/' + asset.storage_path : null,
    originalUrl: candidate || null,
    alt: image.alt || image.alt_text || '',
    unresolved: Boolean((legacyAttachmentId || candidate) && !asset),
  };
}

function localizeMediaUrls(value, media) {
  if (Array.isArray(value)) return value.map((item) => localizeMediaUrls(item, media));
  if (!value || typeof value !== 'object') {
    if (typeof value !== 'string') return value;
    try {
      const marker = '/wp-content/uploads/';
      const pathname = new URL(value).pathname;
      if (!pathname.includes(marker)) return value;
      const asset = media.byPath.get(normalizeRelativePath(pathname.split(marker)[1]));
      return asset ? env.media.publicBaseUrl + '/' + asset.storage_path : value;
    } catch { return value; }
  }
  const next = {};
  for (const [key, child] of Object.entries(value)) next[key] = localizeMediaUrls(child, media);
  return next;
}

function widgetContent(node, media) {
  const settings = node.settings || {};
  const source = node.widgetType || '';
  const imageBox = source === 'elementskit-image-box' || source === 'image-box';
  const gallery = ['image-gallery', 'gallery', 'elementskit-gallery'].includes(source);
  const rawDescription = source === 'text-editor'
    ? settings.editor
    : imageBox
      ? settings.ekit_image_box_description_text
      : first(settings, ['description', 'description_text', 'content', 'text', 'sub_title', 'testimonial_content']);
  const rawItems = gallery
    ? (settings.wp_gallery || settings.gallery || settings.ekit_gallery || [])
    : first(settings, ['ekit_accordion_items', 'accordion_list', 'faq_list', 'icon_list', 'item_list', 'repeater', 'gallery']);
  const items = Array.isArray(rawItems) ? rawItems.map((item) => {
    const detail = first(item, ['acc_content', 'content', 'description', 'description_text', 'testimonial_content', 'text']);
    return {
      title: htmlText(first(item, ['acc_title', 'title', 'title_text', 'heading', 'label', 'text', 'client_name', 'name'])),
      description: htmlText(detail),
      richText: typeof detail === 'string' && /<[^>]+>/.test(detail) ? detail : null,
      designation: htmlText(first(item, ['client_designation', 'designation', 'subtitle', 'sub_title', 'position'])),
      rating: first(item, ['rating', 'rating_scale', 'star_rating']) || null,
      image: mediaRef(gallery ? (item.image || item.logo || item.client_logo || item) : first(item, ['image', 'icon_image']), media),
      icon: first(item, ['selected_icon', 'icon']) || null,
      url: item?.link?.url || item?.url?.url || null,
    };
  }) : [];
  return {
    heading: htmlText(imageBox ? settings.ekit_image_box_title_text : first(settings, ['title', 'heading', 'heading_title', 'title_text', 'text', 'client_name'])),
    description: htmlText(rawDescription),
    richText: typeof rawDescription === 'string' && /<[^>]+>/.test(rawDescription) ? rawDescription : null,
    image: mediaRef(imageBox ? (settings.ekit_image_box_image || settings.image) : first(settings, ['image', 'background_image', 'thumbnail', 'icon_image']), media),
    button: { label: imageBox ? settings.ekit_image_box_btn_text || '' : first(settings, ['button_text', 'text']) || '', url: settings?.link?.url || settings?.button_link?.url || null },
    videoUrl: first(settings, ['youtube_url', 'vimeo_url', 'video_url']) || null,
    icon: first(settings, ['selected_icon', 'icon']) || null,
    counter: first(settings, ['number', 'ending_number', 'counter_number']) || null,
    rating: first(settings, ['rating', 'rating_scale', 'star_rating']) || null,
    items,
  };
}

function mergeMissing(target, source) {
  if (blank(target)) return structuredClone(source);
  if (!target || !source || typeof target !== 'object' || typeof source !== 'object') return target;
  if (Array.isArray(target) || Array.isArray(source)) return target;
  const next = { ...target };
  for (const [key, value] of Object.entries(source)) next[key] = mergeMissing(next[key], value);
  return next;
}

function collectNodes(nodes, map) {
  for (const node of nodes || []) {
    if (node?.id) map.set(node.id, node);
    collectNodes(node?.elements, map);
  }
}

async function run() {
  if (!Number.isSafeInteger(documentId)) throw Error('A valid --document CMS ID is required.');
  if (execute && !approved) throw Error('Write mode requires --execute and --approved.');
  const [[document]] = await pool.execute('SELECT id,legacy_wp_page_id,status FROM admin_page_documents WHERE id=? AND is_trashed=0', [documentId]);
  if (!document?.legacy_wp_page_id) throw Error('Document must have a legacy source reference.');
  const [[source]] = await pool.execute("SELECT meta_value FROM wp_postmeta WHERE post_id=? AND meta_key='_elementor_data'", [document.legacy_wp_page_id]);
  if (!source?.meta_value) throw Error('No Elementor source data is available.');
  const [assets] = await pool.execute('SELECT id,legacy_wp_attachment_id,storage_path FROM cms_media_assets WHERE is_trashed=0');
  const [mappings] = await pool.execute("SELECT source_entity_id,target_record_id FROM cms_migration_sources WHERE source_system='wordpress' AND source_entity_type='attachment' AND target_table_name='cms_media_assets'");
  const media = { byLegacyId: new Map(), byPath: new Map() };
  for (const asset of assets) {
    if (asset.legacy_wp_attachment_id) media.byLegacyId.set(Number(asset.legacy_wp_attachment_id), asset);
    media.byPath.set(normalizeRelativePath(asset.storage_path), asset);
  }
  for (const mapping of mappings) {
    const asset = assets.find((item) => Number(item.id) === Number(mapping.target_record_id));
    if (asset) media.byLegacyId.set(Number(mapping.source_entity_id), asset);
  }
  const nodes = new Map();
  collectNodes(JSON.parse(source.meta_value), nodes);
  const [sections] = await pool.execute('SELECT id,content,style,advanced FROM admin_page_sections WHERE document_id=? ORDER BY section_order', [documentId]);
  const changes = [];
  for (const section of sections) {
    const content = JSON.parse(section.content || '{}');
    const widgets = Array.isArray(content.widgets) ? content.widgets : [];
    const nextWidgets = widgets.map((widget) => {
      const sourceNode = nodes.get(widget.id);
      if (!sourceNode) return widget;
      const next = structuredClone(widget);
      next.content = mergeMissing(next.content || {}, widgetContent(sourceNode, media));
      next.style = mergeMissing(next.style || {}, { elementor: localizeMediaUrls(sourceNode.settings || {}, media) });
      return next;
    });
    const parent = widgets[0]?.parent ? nodes.get(widgets[0].parent) : null;
    const nextContent = { ...content, widgets: nextWidgets };
    const nextStyle = mergeMissing(JSON.parse(section.style || '{}'), parent ? { elementor: localizeMediaUrls(parent.settings || {}, media) } : {});
    if (JSON.stringify(nextContent) !== section.content || JSON.stringify(nextStyle) !== section.style) changes.push({ id: section.id, content: nextContent, style: nextStyle, advanced: section.advanced });
  }
  if (!execute) {
    console.log(JSON.stringify({ dryRun: true, documentId, sections: sections.length, changedSections: changes.length, sourceNodes: nodes.size }, null, 2));
    return;
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await revisions.readSnapshot(connection, documentId, null, 'Before enriching existing Elementor-derived CMS fields');
    for (const change of changes) await connection.execute('UPDATE admin_page_sections SET content=?,style=?,advanced=?,version=version+1 WHERE id=?', [JSON.stringify(change.content), JSON.stringify(change.style), change.advanced, change.id]);
    if (changes.length) await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [documentId]);
    await connection.commit();
    console.log(JSON.stringify({ dryRun: false, documentId, changedSections: changes.length, sourceNodes: nodes.size }, null, 2));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
