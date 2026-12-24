'use strict';

const assert = require('node:assert/strict');
const cms = require('../../shared/cms-rendering');

const iconSection = {
  id: 45, section_type: 'what-we-do', section_order: 21, is_active: 1,
  content: { widgets: [{ id: 'list', source: 'icon-list', content: { items: [{ title: 'Education', description: 'Books', image: { url: '/uploads/books.webp', mediaId: 44 } }, { title: 'Health', description: 'Care' }] }, style: { elementor: { icon_list: [{ text: 'Education' }, { text: 'Health' }] } } }] },
  style: { headingColor: '#123456' }, advanced: { paddingTop: 0, paddingTop_mobile: '12px', mobileVisibility: false },
};
const gallerySection = {
  id: 202, section_type: 'gallery', section_order: 5, is_active: 1,
  content: { widgets: [{ id: 'gallery', source: 'image-gallery', content: { items: [{ title: 'One', image: { url: '/uploads/one.webp', mediaId: 12 } }, { title: 'Two', image: { url: '/uploads/two.webp', mediaId: 13 } }] } }] }, style: {}, advanced: {},
};

assert.equal(cms.SECTION_TYPES.length, 14);
for (const type of cms.SECTION_TYPES) {
  const result = cms.normalizeSection({ section_type: type, section_order: 1, is_active: 1, content: { widgets: [{ source: type === 'faq' ? 'accordion' : type === 'gallery' ? 'image-gallery' : 'heading', content: { heading: type } }] }, style: {}, advanced: {} });
  assert.equal(result.type, type, `${type} must remain a supported section type`);
}
const icon = cms.normalizeSection(iconSection);
assert.equal(icon.type, 'what-we-do');
assert.equal(icon.widgets[0].kind, 'icon-list');
assert.equal(icon.widgets[0].items.length, 2);
assert.equal(icon.widgets[0].items[0].image.mediaId, 44, 'CMS item media mapping must survive Elementor repeater normalization');
assert.equal(icon.style.section.paddingTop, '0px', 'explicit zero must be retained');
assert.equal(cms.normalizeSection(iconSection, 'mobile').style.visible, false);
const gallery = cms.normalizeSection(gallerySection);
assert.equal(gallery.widgets[0].kind, 'gallery');
assert.equal(gallery.widgets[0].items.length, 2);
assert.equal(cms.resolveMediaUrl(gallery.widgets[0].items[0].image, 'http://localhost:5000'), 'http://localhost:5000/uploads/one.webp');
assert.deepEqual(cms.safeCustomCss('color:#123456;position:fixed;'), { color: '#123456' });
assert.equal(cms.safeExternalUrl('javascript:alert(1)'), '');
assert.equal(cms.safeHtml('<p onclick="bad()">Safe</p><script>alert(1)</script>'), '<p>Safe</p>');
const semantic = cms.resolveSemanticMapping({ id: 63, slug: 'diwali-event' }, [
  { id: 198, section_order: 1, is_active: 1, content: { widgets: [{ id: 'title', source: 'heading' }, { id: 'cta', source: 'button' }] } },
  { id: 202, section_order: 5, is_active: 1, content: { widgets: [{ id: 'gallery', source: 'image-gallery' }] } },
  { id: 203, section_order: 6, is_active: 1, content: { widgets: [{ id: 'poster-a', source: 'image' }] } },
]);
assert.equal(semantic.nodes.find((node) => node.role === 'hero').sectionKey, 'document-63-section-198');
assert.equal(semantic.nodes.find((node) => node.role === 'poster-images').parentRole, 'narrative-gallery');
assert.equal(semantic.nodes.find((node) => node.role === 'poster-images').renderStandalone, false);
assert.equal(semantic.nodes.find((node) => node.role === 'poster-images').widgets[0].widgetKey, 'document-63-section-203-widget-poster-a');
const persistedSemantic = cms.resolveSemanticMapping({ id: 999, slug: 'migrated-page' }, [
  { id: 1, section_order: 2, is_active: 1, content: { widgets: [{ id: 'hero-title', source: 'heading' }] }, advanced: { cmsSemantic: { schemaVersion: 1, sectionId: 'section-1', displayName: 'Hero', role: 'hero', layoutVariant: 'hero-banner', parentSectionId: null, renderMode: 'standalone', widgetOrder: [{ widgetId: 'hero-title', order: 1, role: 'title' }] } } },
  { id: 2, section_order: 1, is_active: 1, content: { widgets: [{ id: 'poster', source: 'image' }] }, advanced: { cmsSemantic: { schemaVersion: 1, sectionId: 'section-2', displayName: 'Poster', role: 'poster', layoutVariant: 'poster-row', parentSectionId: 'section-1', renderMode: 'nested', widgetOrder: [{ widgetId: 'poster', order: 1, role: 'poster' }] } } },
]);
assert.equal(persistedSemantic.mapping.persisted, true, 'persisted metadata must take precedence over the sidecar');
assert.equal(persistedSemantic.nodes.find((node) => node.role === 'poster').parentRole, 'hero');
console.log('cms-rendering foundation fixtures passed');
