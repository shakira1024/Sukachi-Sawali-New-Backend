'use strict';

/* Framework-neutral presentation shared by authenticated Admin preview and
 * the currently unactivated public candidate. No fetching occurs here. */
const React = require('react');
const cms = require('./index');
const h = React.createElement;
const backend = (process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:5000').replace(/\/$/, '');
const classFor = (layout) => `cms-semantic-section cms-semantic-${String(layout || 'content').replace(/[^a-z0-9-]/gi, '-')}`;
const style = (value) => value && typeof value === 'object' ? value : undefined;
const STYLE_KEYS = new Set(['backgroundColor', 'color', 'textAlign', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'borderStyle', 'borderWidth', 'borderColor', 'borderRadius', 'padding', 'margin', 'width', 'maxWidth', 'gap', 'gridTemplateColumns']);

function media(reference, urls = {}) { const item = cms.mediaReference(reference); return item.mediaId && urls[item.mediaId] ? urls[item.mediaId] : cms.resolveMediaUrl(item, backend); }
function safeStyle(value) { if (!value || typeof value !== 'object') return {}; return Object.fromEntries(Object.entries(value).filter(([key, item]) => STYLE_KEYS.has(key) && (typeof item === 'string' || typeof item === 'number'))); }
function widgetPresentation(widget, presentation) { const overrides = presentation?.widgetStyles?.[widget.id] || presentation?.widgets?.[widget.id] || {}; const base = widget.presentationStyle || {}; const gallery = { ...(base.gallery || {}), ...(overrides.gallery || {}) }; const table = { ...(base.table || {}), ...(overrides.table || {}) }; const list = { ...(base.list || {}), ...(overrides.list || {}) }; return { wrapper: { ...safeStyle(base.wrapper), ...safeStyle(overrides.wrapper) }, richText: { ...safeStyle(base.richText), ...safeStyle(overrides.richText) }, image: { ...safeStyle(base.image), ...safeStyle(overrides.image) }, table, list, gallery: { columns: Number.isInteger(Number(gallery.columns)) && Number(gallery.columns) > 0 && Number(gallery.columns) < 8 ? Number(gallery.columns) : undefined, gap: typeof gallery.gap === 'string' ? gallery.gap : undefined, borderRadius: typeof gallery.borderRadius === 'string' ? gallery.borderRadius : undefined } }; }
function richTextVariables(resolved) { const table = resolved.table && typeof resolved.table === 'object' ? resolved.table : {}; const list = resolved.list && typeof resolved.list === 'object' ? resolved.list : {}; const value = (source, key) => typeof source[key] === 'string' || typeof source[key] === 'number' ? source[key] : undefined; return { '--cms-table-border': table.borderVisible === false ? '0' : value(table, 'border'), '--cms-table-cell-padding': value(table, 'cellPadding'), '--cms-table-color': value(table, 'color'), '--cms-table-font-size': value(table, 'fontSize'), '--cms-table-font-weight': value(table, 'fontWeight'), '--cms-table-line-height': value(table, 'lineHeight'), '--cms-table-text-align': value(table, 'textAlign'), '--cms-table-vertical-align': value(table, 'verticalAlign'), '--cms-table-header-background': value(table, 'headerBackground'), '--cms-table-header-color': value(table, 'headerColor'), '--cms-list-style': value(list, 'styleType'), '--cms-list-padding': value(list, 'paddingLeft'), '--cms-list-margin': value(list, 'margin'), '--cms-list-gap': value(list, 'itemGap'), '--cms-list-line-height': value(list, 'lineHeight') }; }

function Image({ reference, alt, urls, className = '', imageStyle }) { const src = media(reference, urls); return src ? h('img', { src, alt: alt || '', className, style: style(imageStyle) }) : null; }
function LinkButton({ button, preview }) { if (!button?.url) return null; return h(preview ? 'button' : 'a', preview ? { type: 'button', className: 'cms-semantic-button', onClick: (event) => event.preventDefault() } : { href: button.url, className: 'cms-semantic-button' }, button.label || 'Learn more'); }
function VideoEmbed({ url, preview }) { let embed = ''; try { const parsed = new URL(url); const id = parsed.pathname.split('/').filter(Boolean).pop(); if (/youtu\.be$/i.test(parsed.hostname)) embed = `https://www.youtube-nocookie.com/embed/${id}`; else if (/(^|\.)youtube\.com$/i.test(parsed.hostname)) embed = `https://www.youtube-nocookie.com/embed/${parsed.searchParams.get('v') || id}`; else if (/(^|\.)vimeo\.com$/i.test(parsed.hostname)) embed = `https://player.vimeo.com/video/${id}`; } catch { /* safe link fallback */ } return embed ? h('div', { className: 'cms-semantic-video' }, h('iframe', { src: embed, title: 'Configured video preview', loading: 'lazy', allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture', allowFullScreen: true, tabIndex: preview ? -1 : undefined })) : h('a', { className: 'cms-semantic-button', href: preview ? undefined : url, onClick: preview ? (event) => event.preventDefault() : undefined }, 'Open configured video'); }

function Widget({ widget, urls, preview, presentation }) {
  const resolved = widgetPresentation(widget, presentation); const children = []; const actionOnly = widget.kind === 'button' && Boolean(widget.button?.url);
  const widgetBackground = media(widget.presentationStyle?.background?.image, urls);
  const wrapperStyle = { ...resolved.wrapper, ...(widgetBackground ? { backgroundImage: `url("${widgetBackground}")`, backgroundSize: widget.presentationStyle.background.size || 'cover', backgroundPosition: widget.presentationStyle.background.position || 'center', backgroundRepeat: widget.presentationStyle.background.repeat || 'no-repeat' } : {}) };
  if (widget.image?.url) children.push(h(Image, { key: 'image', reference: widget.image, alt: widget.heading || 'Configured image', urls, className: 'cms-semantic-image', imageStyle: resolved.image }));
  if (widget.heading && !actionOnly) children.push(h('h2', { key: 'heading', className: 'cms-semantic-heading', style: { ...style(widget._headingStyle), ...resolved.wrapper } }, widget.heading));
  if (widget.subheading) children.push(h('p', { key: 'subheading', className: 'cms-semantic-subheading' }, widget.subheading));
  if (widget.richText) children.push(h('div', { key: 'rich', className: 'cms-semantic-richtext', style: { ...resolved.richText, ...richTextVariables(resolved) }, dangerouslySetInnerHTML: { __html: cms.safeHtml(widget.richText) } }));
  if (widget.counter !== undefined && widget.counter !== null && widget.counter !== '') children.push(h('p', { key: 'counter', className: 'cms-semantic-counter' }, `${widget.counter}${widget.counterSuffix || ''}`));
  if (widget.videoUrl) children.push(h(VideoEmbed, { key: 'video', url: widget.videoUrl, preview }));
  if (widget.button?.url) children.push(h(LinkButton, { key: 'button', button: widget.button, preview }));
  if (widget.items?.length) {
    const galleryStyle = widget.kind === 'gallery' ? { gridTemplateColumns: resolved.gallery.columns ? `repeat(${resolved.gallery.columns},minmax(0,1fr))` : undefined, gap: resolved.gallery.gap } : undefined;
    const items = widget.items.map((item) => h('article', { key: item.index, className: 'cms-semantic-item' }, item.image?.url && h(Image, { reference: item.image, alt: item.title || 'Gallery image', urls, className: 'cms-semantic-item-image', imageStyle: resolved.gallery.borderRadius ? { borderRadius: resolved.gallery.borderRadius } : undefined }), item.title && h('h3', null, item.title), (item.richText || item.description) && h('div', { dangerouslySetInnerHTML: { __html: cms.safeHtml(item.richText || item.description) } })));
    children.push(h('div', { key: 'items', className: widget.kind === 'gallery' ? 'cms-semantic-gallery' : 'cms-semantic-items', style: galleryStyle }, items));
  }
  return h('article', { className: `cms-semantic-widget cms-semantic-widget-${widget.kind || 'content'}`, style: wrapperStyle }, children);
}
function TextImageContent({ widgets, layout, urls, preview, presentation }) {
  const images = widgets.filter((widget) => widget.image?.url && !widget.richText && !widget.items?.length); const content = widgets.filter((widget) => !images.includes(widget)); const imageFirst = layout.imagePosition !== 'after';
  const imageStyle = { ...(layout.imageWidth || layout.imageMaxWidth ? { maxWidth: layout.imageWidth || layout.imageMaxWidth } : {}), ...(layout.imageAspectRatio ? { '--cms-image-aspect': layout.imageAspectRatio } : {}), ...(layout.imageObjectFit ? { '--cms-image-fit': layout.imageObjectFit } : {}), ...(layout.imageObjectPosition ? { '--cms-image-position': layout.imageObjectPosition } : {}) };
  const imageBlock = h('div', { key: 'image', className: 'cms-semantic-layout-image', style: imageStyle }, images.map((widget) => h(Widget, { key: widget.id, widget, urls, preview, presentation })));
  const contentBlock = h('div', { key: 'content', className: 'cms-semantic-layout-content', style: { maxWidth: layout.contentMaxWidth, textAlign: layout.contentAlignment } }, content.map((widget) => h(Widget, { key: widget.id, widget, urls, preview, presentation })));
  return h('div', { className: 'cms-semantic-layout-flow', 'data-cms-flow': layout.mode === 'stacked' ? 'stacked' : 'split', 'data-cms-image-position': layout.imagePosition || 'before' }, imageFirst ? [imageBlock, contentBlock] : [contentBlock, imageBlock]);
}
function PresentationSection({ node, device, urls, linkedWidgets = [], inlineChildNodes = [], focusChildNode = null, preview }) {
  if (!node?.section || !node.visible) return null;
  const normalized = cms.normalizeSection(node.section, device); if (!normalized.active || !normalized.style.visible) return null;
  const semantic = node.metadata || {}; const presentation = semantic.presentation || {}; const background = presentation.backgroundMediaId ? urls[presentation.backgroundMediaId] : '';
  const importedBackground = media(normalized.style.section.backgroundImage, urls);
  const resolvedBackground = background || importedBackground;
  const sectionStyle = { ...normalized.style.section, ...normalized.style.custom, ...(resolvedBackground ? { backgroundImage: background ? `linear-gradient(rgb(2 13 25 / 70%), rgb(2 13 25 / 70%)),url("${background}")` : `url("${resolvedBackground}")`, backgroundSize: background ? 'cover' : normalized.style.section.backgroundSize || 'cover', backgroundPosition: presentation.backgroundPosition || normalized.style.section.backgroundPosition || 'center', backgroundRepeat: normalized.style.section.backgroundRepeat || 'no-repeat' } : {}) };
  const deferred = new Set(Array.isArray(presentation.composition?.deferredWidgetIds) ? presentation.composition.deferredWidgetIds.map(String) : []);
  // A focused nested section must inherit only its parent layout shell. Parent
  // widgets and sibling sections are intentionally omitted, so an eye-icon
  // preview never turns into a full parent-composition preview.
  const focusedChild = focusChildNode && focusChildNode.visible ? focusChildNode : null;
  const sourceWidgets = focusedChild ? [] : [...normalized.widgets, ...linkedWidgets];
  // A semantic copy-stack can retain a legacy standalone heading alongside
  // the canonical rich-text heading. Render the editor-owned rich-text title
  // once, rather than duplicating it in full and section previews.
  const richTextOwnsTitle = node.role === 'transparency-promise' && sourceWidgets.some((widget) => /<h[1-6][\s>]/i.test(String(widget.richText || '')));
  const widgets = sourceWidgets
    .filter((widget) => !deferred.has(String(widget.id)))
    .filter((widget) => !(richTextOwnsTitle && widget.kind === 'heading'))
    .map((widget) => ({ ...widget, _headingStyle: normalized.style.heading }));
  // Nested sections retain their own draft visibility inside a composition.
  const inlineWidgets = (focusedChild ? [focusedChild] : inlineChildNodes.filter((child) => child.visible))
    .flatMap((child) => cms.normalizeSection(child.section, device).widgets.map((widget) => ({ ...widget, _headingStyle: normalized.style.heading })));
  const insertionId = presentation.composition?.inlineChildrenAfterWidgetId ? String(presentation.composition.inlineChildrenAfterWidgetId) : null;
  const ordered = widgets.flatMap((widget) => String(widget.id) === insertionId ? [widget, ...inlineWidgets] : [widget]);
  const rendered = widgets.flatMap((widget) => String(widget.id) === insertionId ? [h(Widget, { key: widget.id, widget, urls, preview, presentation }), inlineWidgets.length ? h('div', { key: `inline-after-${widget.id}`, className: `cms-semantic-inline-children cms-semantic-inline-children--${focusedChild?.layout || inlineChildNodes[0]?.layout || 'content'}` }, inlineWidgets.map((child) => h(Widget, { key: child.id, widget: child, urls, preview, presentation }))) : null].filter(Boolean) : [h(Widget, { key: widget.id, widget, urls, preview, presentation })]);
  const focusedChildBody = inlineWidgets.map((child) => h(Widget, { key: child.id, widget: child, urls, preview, presentation }));
  const body = node.layout === 'text-image'
    ? h(TextImageContent, { widgets: focusedChild ? inlineWidgets : ordered, layout: presentation.layout || {}, urls, preview, presentation })
    : focusedChild ? h('div', { className: `cms-semantic-focus-context cms-semantic-focus-context--${focusedChild.layout || 'content'}` }, focusedChildBody)
      : rendered;
  const donation = presentation.donationCard;
  return h('section', { className: classFor(node.layout || normalized.type), style: sectionStyle, 'data-cms-role': node.role, 'data-cms-layout': node.layout || normalized.type, 'data-cms-device': device }, h('div', { className: 'cms-semantic-shell', style: normalized.style.content }, presentation.eyebrow && presentation.eyebrowVisible !== false && h('p', { className: 'cms-semantic-eyebrow' }, presentation.eyebrow), body, donation && h('aside', { className: 'cms-semantic-donation-card' }, donation.qrMediaId && h(Image, { reference: { mediaId: donation.qrMediaId, url: urls[donation.qrMediaId] }, alt: 'Donation QR code', urls, className: 'cms-semantic-qr' }), h(LinkButton, { button: { label: donation.buttonLabel, url: donation.buttonUrl }, preview }))));
}
function SharedSemanticDocumentRenderer({ document, sections, device = 'desktop', mediaUrls = {}, preview = false, focusSectionId }) {
  const result = cms.resolveSemanticMapping(document || {}, sections || []); const nodes = result.nodes || [];
  if (!result.mapping) return h('article', { className: 'cms-semantic-document' }, nodes.filter((node) => focusSectionId === undefined || Number(node.section?.id) === Number(focusSectionId)).map((node) => h(PresentationSection, { key: node.sectionKey, node, device, urls: mediaUrls, preview })));
  const byId = new Map(nodes.map((node) => [node.metadata?.sectionId, node])); const children = new Map(); nodes.forEach((node) => { if (node.metadata?.parentSectionId) children.set(node.metadata.parentSectionId, [...(children.get(node.metadata.parentSectionId) || []), node]); });
  const focused = focusSectionId === undefined ? null : nodes.find((node) => Number(node.section?.id) === Number(focusSectionId));
  const focusParent = focused?.metadata?.parentSectionId ? byId.get(focused.metadata.parentSectionId) : null;
  const roots = focused ? [focusParent || focused] : nodes.filter((node) => !node.metadata?.parentSectionId);
  return h('article', { className: 'cms-semantic-document', 'data-cms-semantic-source': result.mapping.persisted ? 'persisted' : 'sidecar' }, roots.map((node) => { const finalGallery = node.metadata?.presentation?.finalGallery; const source = finalGallery ? byId.get(finalGallery.sourceSectionId) : null; const linked = source && (!focused || source === focused) ? cms.normalizeSection(source.section, device).widgets.filter((widget) => widget.kind === finalGallery.sourceWidgetRole) : []; const childNodes = children.get(node.metadata?.sectionId) || []; const inlineChildren = focused ? [] : childNodes.filter((child) => child.visible && child.metadata?.presentation?.composition?.inlineWithParent); const separateChildren = childNodes.filter((child) => !inlineChildren.includes(child)); const focusChildNode = focused && focused !== node && String(focused.metadata?.parentSectionId) === String(node.metadata?.sectionId) ? focused : null; return h(React.Fragment, { key: node.sectionKey }, h(PresentationSection, { node, device, urls: mediaUrls, linkedWidgets: linked, inlineChildNodes: inlineChildren, focusChildNode, preview }), !focused && separateChildren.map((child) => h(PresentationSection, { key: child.sectionKey, node: child, device, urls: mediaUrls, preview }))); }));
}
module.exports = { SharedSemanticDocumentRenderer };
