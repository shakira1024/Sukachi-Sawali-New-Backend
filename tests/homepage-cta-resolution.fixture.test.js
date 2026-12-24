'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const cms = require('../../shared/cms-rendering');

test('service CTA uses editable URLs, safely handles relative routes and rejects legacy demo links', () => {
  const card = (url) => cms.normalizeWidget({ source: 'icon-box', content: { button: { url } } }, 'services-grid', 0, 'desktop');
  const media = cms.normalizeWidget({ source: 'elementskit-icon-box', style: { elementor: { ekit_icon_box_btn_text: 'Read More', ekit_icon_box_btn_url: { url: '/programmes/example?source=home' } } } }, 'services-grid', 1, 'desktop');
  assert.deepEqual(cms.serviceCta(card('https://demo.awaikenthemes.com/legacy'), media), { label: 'Read More', url: '/programmes/example?source=home' });
  assert.equal(cms.serviceCta(card('/edited'), media).url, '/edited');
  assert.equal(cms.serviceCta(card('https://demo.awaikenthemes.com/legacy'), null).url, '');
  const clearedCard = cms.normalizeWidget({ source: 'icon-box', content: { button: { url: '' }, cmsEditedFields: ['button.url'] }, style: { elementor: { link: { url: 'https://old.example/' } } } }, 'services-grid', 0, 'desktop');
  const clearedMedia = cms.normalizeWidget({ source: 'elementskit-icon-box', content: { button: { label: '' }, cmsEditedFields: ['button.label'] }, style: { elementor: { ekit_icon_box_btn_text: 'Old label', ekit_icon_box_btn_url: { url: '/fallback' } } } }, 'services-grid', 1, 'desktop');
  assert.deepEqual(cms.serviceCta(clearedCard, clearedMedia), { label: '', url: '' });
  for (const unsafe of ['//evil.example/path', '/\\evil.example', 'javascript:alert(1)']) assert.equal(cms.safeExternalUrl(unsafe), '');
});
