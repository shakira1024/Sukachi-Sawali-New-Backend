'use strict';
const path = require('node:path');
process.env.NODE_PATH = path.resolve(__dirname, '../../frontend/node_modules');
require('node:module').Module._initPaths();
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const test = require('node:test');
const assert = require('node:assert/strict');
const cms = require('../../shared/cms-rendering');
const { CmsHomepagePresentation } = require('../../shared/cms-rendering/homepage-presentation');

const widget = (id, content) => ({ id, source: 'heading', content });
function node(role, layout, parent, widgets = [], visible = true) {
  return { role, layout, visible, sectionKey: role, section: { id: role, content: { widgets: widgets.map(x => x.widget) } }, metadata: { parentSectionId: parent, widgetOrder: widgets.map(x => ({ role: x.role, widgetId: x.widget.id })) } };
}
const entry = (role, id, content) => ({ role, widget: widget(id, content) });
function fixture() {
  return [
    node('home-hero', 'homepage-hero', null, [entry('title', 'h', { heading: 'Hero from CMS' })]),
    node('home-video', 'video', null, [entry('video', 'v', { videoUrl: 'https://www.youtube.com/watch?v=yDHFBkOnlJg' })]),
    node('home-about-media', 'about', null),
    node('home-about-copy', 'copy', 'home-about-media', [entry('title', 'a', { heading: 'About from CMS' })]),
    node('home-services-heading', 'services', null, [entry('title', 's', { heading: 'Services from CMS' })]),
    node('service-one', 'homepage-service-card', 'home-services-heading', [entry('card', 'c1', { heading: 'Card One' }), entry('media', 'm1', { image: '/uploads/one.jpg' })]),
    node('service-two', 'homepage-service-card', 'home-services-heading', [entry('card', 'c2', { heading: 'Card Two' })]),
    node('home-what-heading', 'what', null, [entry('title', 'w', { heading: 'What from CMS' })]),
    node('home-why-media', 'why', null),
    node('home-why-copy', 'copy', 'home-why-media', [entry('title', 'y', { heading: 'Why from CMS' })]),
    node('home-gallery-heading', 'gallery', null, [entry('title', 'g', { heading: 'Gallery from CMS' })]),
    node('home-gallery-items', 'items', 'home-gallery-heading', [entry('gallery', 'i', { items: [{ image: '/uploads/gallery.jpg' }] })]),
  ];
}
const render = (nodes) => renderToStaticMarkup(React.createElement(CmsHomepagePresentation, { nodes, mediaUrls: {} }));

test('seven compositions use mapped content and respect root, nested and item visibility/order', () => {
  const nodes = fixture();
  const html = render(nodes);
  for (const text of ['Hero from CMS', 'About from CMS', 'Services from CMS', 'What from CMS', 'Why from CMS', 'Gallery from CMS', 'Card One', 'Card Two', '/uploads/gallery.jpg', 'yDHFBkOnlJg']) assert.ok(html.includes(text), text);
  assert.ok(html.indexOf('Card One') < html.indexOf('Card Two'));
  const reordered = [...nodes]; const first = reordered.findIndex(x => x.role === 'service-one'); const second = reordered.findIndex(x => x.role === 'service-two'); [reordered[first], reordered[second]] = [reordered[second], reordered[first]];
  assert.ok(render(reordered).indexOf('Card Two') < render(reordered).indexOf('Card One'));
  nodes.find(x => x.role === 'service-one').visible = false;
  nodes.find(x => x.role === 'home-gallery-items').visible = false;
  const hidden = render(nodes);
  assert.ok(!hidden.includes('Card One') && !hidden.includes('/uploads/gallery.jpg') && hidden.includes('Gallery from CMS'));
  nodes.find(x => x.role === 'home-gallery-heading').visible = false;
  assert.ok(!render(nodes).includes('Gallery from CMS'));
});

test('explicit edited empty text and missing published parents do not revive imported content', () => {
  const normalized = cms.normalizeWidget({ content: { heading: '', richText: '', cmsEditedFields: ['heading', 'richText'] }, style: { elementor: { title: 'Old title', editor: 'Old text' } } }, 'rich-text', 0, 'desktop');
  assert.equal(normalized.heading, ''); assert.equal(normalized.richText, '');
  const orphan = (id, parent) => ({ advanced: { cmsSemantic: { sectionId: id, parentSectionId: parent } } });
  assert.deepEqual(cms.pruneOrphanedSections([orphan('child', 'missing'), orphan('grandchild', 'child'), orphan('root', null)]).map(x => x.advanced.cmsSemantic.sectionId), ['root']);
});

test('isolated draft edits, media removal, links and root order do not alter published input', () => {
  const published = fixture();
  const draft = structuredClone(published);
  const hero = draft.find(x => x.role === 'home-hero');
  hero.section.content.widgets[0].content.heading = 'Draft hero';
  const card = draft.find(x => x.role === 'service-one');
  card.section.content.widgets[0].content.button = { url: '/edited', label: 'Changed' };
  card.section.content.widgets[1].content.image = { url: '', mediaId: null, unresolved: true };
  const gallery = draft.find(x => x.role === 'home-gallery-items');
  gallery.section.content.widgets[0].content.items = [{ image: '/uploads/second.jpg' }, { image: '/uploads/first.jpg' }];
  const moved = draft.splice(draft.findIndex(x => x.role === 'home-video'), 1)[0];
  draft.unshift(moved);
  const updated = render(draft); const unchanged = render(published);
  assert.ok(updated.includes('Draft hero') && !unchanged.includes('Draft hero'));
  assert.ok(updated.includes('/edited') && updated.includes('Changed'));
  assert.ok(!updated.includes('/uploads/one.jpg') && unchanged.includes('/uploads/one.jpg'));
  assert.ok(updated.indexOf('/uploads/second.jpg') < updated.indexOf('/uploads/first.jpg'));
  assert.ok(updated.indexOf('home-hero-video') < updated.indexOf('data-cms-composition="home-hero"'));
});
