'use strict';
const path = require('node:path');
const fs = require('node:fs');
process.env.NODE_PATH = path.resolve(__dirname, '../../frontend/node_modules');
require('node:module').Module._initPaths();
const ts = require('typescript');
for (const extension of ['.ts', '.tsx']) require.extensions[extension] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const result = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } });
  module._compile(result.outputText, filename);
};
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const test = require('node:test');
const assert = require('node:assert/strict');
const { OriginalHomepage } = require('../../frontend/src/components/homepage/original-homepage.tsx');

function section(id, role, layout, parent, fields, order = id) {
  const widgets = fields.map(([field, content], index) => ({ id: `w${id}-${index}`, source: field === 'video' ? 'video' : 'heading', content }));
  return { id, section_order: order, is_active: 1, section_type: 'rich-text', content: { widgets }, advanced: { cmsSemantic: { schemaVersion: 1, sectionId: role, displayName: role, role, layoutVariant: layout, parentSectionId: parent, renderMode: parent ? 'nested' : 'standalone', widgetOrder: fields.map(([field], index) => ({ widgetId: `w${id}-${index}`, role: field, order: index + 1 })) } } };
}
function fixture() {
  return [
    section(1, 'home-hero', 'homepage-hero', null, [['title', { heading: 'CMS hero' }], ['description', { richText: '<p>CMS intro</p>' }]]),
    section(2, 'home-video', 'homepage-video', null, [['video', { videoUrl: 'https://www.youtube.com/watch?v=yDHFBkOnlJg' }]]),
    section(3, 'home-about-media', 'homepage-about', null, [['primary-image', { image: '/uploads/about.jpg' }]]),
    section(4, 'home-about-copy', 'homepage-about-copy', 'home-about-media', [['title', { heading: 'CMS about' }]]),
    section(5, 'home-services-heading', 'homepage-services', null, [['title', { heading: 'CMS services' }]]),
    section(6, 'service-one', 'homepage-service-card', 'home-services-heading', [['card', { heading: 'CMS card one', button: { url: '/one', label: 'Explore' } }], ['media', { image: '/uploads/one.jpg' }]]),
    section(7, 'service-two', 'homepage-service-card', 'home-services-heading', [['card', { heading: 'CMS card two' }]]),
    section(8, 'home-what-heading', 'homepage-what', null, [['title', { heading: 'CMS what' }]]),
    section(9, 'home-why-media', 'homepage-why', null, [['primary-image', { image: '/uploads/why.jpg' }]]),
    section(10, 'home-why-copy', 'homepage-why-copy', 'home-why-media', [['title', { heading: 'CMS why' }]]),
    section(11, 'home-gallery-heading', 'homepage-gallery', null, [['title', { heading: 'CMS gallery' }]]),
    section(12, 'home-gallery-items', 'homepage-gallery-items', 'home-gallery-heading', [['gallery', { items: [{ image: '/uploads/one.jpg' }] }]]),
  ];
}
const render = (sections, more = {}) => renderToStaticMarkup(React.createElement(OriginalHomepage, { document: { id: 6, slug: 'home' }, sections, ...more }));

test('original component tree consumes CMS values, obeys ordering and never revives hidden children', () => {
  const published = fixture(); const html = render(published);
  for (const value of ['CMS hero', 'CMS intro', 'CMS about', 'CMS services', 'CMS card one', 'CMS what', 'CMS why', 'CMS gallery', '/uploads/why.jpg']) assert.ok(html.includes(value), value);
  assert.ok(html.indexOf('CMS card one') < html.indexOf('CMS card two'));
  const draft = structuredClone(published); draft[5].is_active = 0; draft[11].is_active = 0; draft[0].content.widgets[0].content.heading = 'Draft only';
  const changed = render(draft, { preview: true });
  assert.ok(changed.includes('Draft only') && !html.includes('Draft only'));
  assert.ok(!changed.includes('CMS card one') && changed.includes('CMS card two'));
  assert.ok(changed.includes('CMS gallery') && !changed.includes('home-gallery__tile'));
  const focus = render(published, { preview: true, focusSectionId: 6 });
  assert.ok(focus.includes('CMS card one') && !focus.includes('CMS card two') && !focus.includes('CMS services'));
});

test('inactive parent and explicit removal stay hidden without restoring static content', () => {
  const sections = fixture(); sections.find(x => x.id === 11).is_active = 0;
  assert.ok(!render(sections).includes('CMS gallery'));
  const card = sections.find(x => x.id === 6);
  card.content.widgets[1].content.image = { url: '', mediaId: null, unresolved: true };
  assert.ok(!render(sections).includes('/uploads/one.jpg'));
  assert.ok(!render([]).includes('Sowing kindness'));
});

test('edited repeater order and removal override imported fallback data', () => {
  const cms = require('../../shared/cms-rendering');
  const raw = { source: 'icon-list', content: { items: [{ title: 'Second' }], cmsEditedFields: ['items'] }, style: { elementor: { icon_list: [{ title: 'First' }, { title: 'Second' }] } } };
  assert.deepEqual(cms.normalizeWidget(raw, 'rich-text', 0, 'desktop').items.map(x => x.title), ['Second']);
  raw.content.items = [];
  assert.deepEqual(cms.normalizeWidget(raw, 'rich-text', 0, 'desktop').items, []);
});

test('original tree reflects isolated draft text, media, CTA and root ordering changes', () => {
  const published = fixture(); const draft = structuredClone(published);
  const card = draft.find(x => x.id === 6);
  card.content.widgets[0].content.heading = 'Edited heading';
  card.content.widgets[0].content.description = 'Edited description';
  card.content.widgets[0].content.button = { label: 'Edited action', url: '/new-destination' };
  card.content.widgets[1].content.image = '/uploads/replaced.jpg';
  draft.find(x => x.id === 2).section_order = 0;
  const updated = render(draft, { preview: false }); const original = render(published);
  for (const value of ['Edited heading', 'Edited description', 'Edited action', '/new-destination', '/uploads/replaced.jpg']) assert.ok(updated.includes(value), value);
  assert.ok(!original.includes('Edited heading') && !original.includes('/uploads/replaced.jpg'));
  assert.ok(updated.indexOf('home-hero-video') < updated.indexOf('class="home-hero"'));
});
