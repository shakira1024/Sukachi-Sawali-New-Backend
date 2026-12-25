'use strict';

const { canonicalSectionType, isSectionType, widgetKindFor } = require('./schema');
const { mediaReference, record, safeExternalUrl, text } = require('./media');
const { resolveStyle, resolveWidgetStyle } = require('./style');

function first(object, keys) { for (const key of keys) if (object[key] !== undefined && object[key] !== null && object[key] !== '') return object[key]; return undefined; }
function stripHtml(value) { return String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim(); }
function normalizeItem(item, index, importedItem) {
  // Imported Elementor repeaters and previously-normalized content.items
  // frequently coexist. Merge field-by-field so a migration never loses the
  // registered media ID or caption carried by the CMS item.
  const stored = record(item); const imported = record(importedItem);
  const raw = { ...imported, ...stored };
  const rawDescription = first(stored, ['richText', 'description']) ?? first(imported, ['acc_content', 'content', 'description', 'description_text', 'testimonial_content']);
  const image = mediaReference(stored.image || stored.imageUrl || imported.image || imported.imageUrl || imported.url);
  return { index, title: stripHtml(first(stored, ['title', 'heading', 'text']) ?? first(imported, ['acc_title', 'title', 'title_text', 'heading', 'label', 'text', 'client_name', 'name'])), description: typeof rawDescription === 'string' ? rawDescription : '', richText: typeof rawDescription === 'string' && /<[^>]+>/.test(rawDescription) ? rawDescription : '', designation: stripHtml(first(stored, ['designation']) ?? first(imported, ['client_designation', 'designation', 'subtitle', 'sub_title', 'position'])), rating: first(stored, ['rating']) ?? first(imported, ['rating', 'rating_scale', 'star_rating']), icon: stored.icon ?? imported.selected_icon ?? imported.icon ?? null, image, url: safeExternalUrl(record(stored.link || imported.link).url || stored.url || imported.url), raw };
}
function settingsFor(widget) { return record(record(widget.style).elementor); }
function normalizeWidget(input, sectionType, index, device) {
  const raw = record(input); const content = record(raw.content); const settings = settingsFor(raw); const source = text(raw.source || raw.type); const kind = widgetKindFor(source, sectionType);
  const edited = Array.isArray(content.cmsEditedFields) ? content.cmsEditedFields : [];
  const valueFor = (keys, imported) => {
    for (const key of keys) if (edited.includes(key)) return content[key] ?? '';
    return first(content, keys) ?? first(settings, imported);
  };
  const rawItems = first(settings, ['ekit_accordion_items', 'accordion_list', 'faq_list', 'icon_list', 'item_list', 'repeater', 'gallery', 'ekit_gallery', 'client_logo_list']);
  const storedItems = Array.isArray(content.items) ? content.items : [];
  const items = edited.includes('items') ? storedItems.map((item, itemIndex) => normalizeItem(item, itemIndex)) : Array.isArray(rawItems)
    ? rawItems.map((item, itemIndex) => normalizeItem(storedItems[itemIndex], itemIndex, item))
    : storedItems.map((item, itemIndex) => normalizeItem(item, itemIndex));
  const image = mediaReference(content.image || content.imageUrl || settings.image || settings.ekit_icon_box_header_image || settings.ekit_image_box_image);
  const richText = valueFor(['richText', 'description'], ['editor', 'description', 'description_text', 'content', 'text', 'ekit_icon_box_description_text', 'ekit_image_box_description_text', 'testimonial_content']) ?? '';
  const storedButton = record(content.button);
  const buttonLabel = edited.includes('button.label') ? storedButton.label : (content.buttonText || storedButton.label || settings.ekit_icon_box_btn_text || settings.ekit_image_box_btn_text);
  const buttonUrl = edited.includes('button.url') ? storedButton.url : (content.buttonUrl || storedButton.url || record(content.link).url || content.link || content.url || record(settings.link).url || record(settings.ekit_icon_box_btn_url).url || record(settings.ekit_image_box_btn_url).url || settings.link);
  return { id: text(raw.id) || `widget-${index}`, index, source, kind, heading: stripHtml(valueFor(['heading', 'title'], ['title', 'heading', 'heading_title', 'title_text', 'ekit_icon_box_title_text', 'ekit_image_box_title_text', 'ekit_funfact_title_text', 'client_name'])), subheading: stripHtml(first(content, ['subheading', 'subtitle']) ?? first(settings, ['sub_title', 'subtitle', 'subheading', 'ekit_funfact_super_text'])), richText: typeof richText === 'string' ? richText : '', image, icon: content.icon ?? settings.selected_icon ?? settings.icon ?? null, counter: first(content, ['counter']) ?? first(settings, ['ekit_funfact_number', 'number', 'counter']), counterSuffix: text(first(settings, ['ekit_funfact_number_suffix'])), button: { label: text(buttonLabel), url: safeExternalUrl(buttonUrl) }, videoUrl: safeExternalUrl(content.videoUrl || content.video || settings.youtube_url || settings.vimeo_url || settings.video_url || settings.videopress_url), items, settings, presentationStyle: resolveWidgetStyle(raw.style, raw.advanced, device), raw };
}
function serviceCta(content, media) {
  const primary = safeExternalUrl(content?.button?.url);
  const secondary = safeExternalUrl(media?.button?.url);
  const primaryEdited = Array.isArray(content?.raw?.content?.cmsEditedFields) && content.raw.content.cmsEditedFields.includes('button.url');
  const labelEdited = Array.isArray(media?.raw?.content?.cmsEditedFields) && media.raw.content.cmsEditedFields.includes('button.label');
  let demo = false;
  try { demo = new URL(primary).hostname.toLowerCase() === 'demo.awaikenthemes.com'; } catch { /* relative URL */ }
  return { label: text(labelEdited ? media?.button?.label : (media?.button?.label || content?.button?.label)), url: demo ? (primaryEdited ? '' : secondary) : (primaryEdited ? primary : (primary || secondary)) };
}
function normalizeSection(input, device = 'desktop') {
  const raw = record(input); const content = record(raw.content); const originalType = text(raw.section_type || raw.sectionType); const type = canonicalSectionType(originalType);
  const widgets = (Array.isArray(content.widgets) ? content.widgets : []).map((widget, index) => normalizeWidget(widget, type, index, device));
  return { id: raw.id ?? null, type: isSectionType(type) ? type : 'unknown', originalType, order: Number(raw.section_order ?? raw.sectionOrder ?? 0), active: raw.is_active !== 0 && raw.is_active !== false, style: resolveStyle(raw.style, raw.advanced, device), widgets, raw };
}
function normalizeDocument(document, sections, device = 'desktop') { return { document: record(document), sections: (Array.isArray(sections) ? sections : []).map((section) => normalizeSection(section, device)).sort((a, b) => a.order - b.order) }; }

module.exports = { normalizeDocument, normalizeItem, normalizeSection, normalizeWidget, serviceCta, stripHtml };
