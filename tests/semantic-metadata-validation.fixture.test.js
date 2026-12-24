'use strict';

const assert = require('node:assert/strict');
const { validateDocumentMetadata } = require('../../shared/cms-rendering/semantic-validation');

const parent = {
  id: 1,
  content: { widgets: [{ id: 'heading' }, { id: 'gallery' }] },
};
const child = {
  id: 2,
  content: { widgets: [{ id: 'poster' }] },
};

async function run() {
  const result = await validateDocumentMetadata([
    { section: parent, metadata: { schemaVersion: 1, sectionId: 'section-1', displayName: 'Parent', role: 'gallery', layoutVariant: 'gallery', parentSectionId: null, renderMode: 'standalone', widgetOrder: [{ widgetId: 'heading', order: 1 }, { widgetId: 'gallery', order: 2 }], presentation: { backgroundMediaId: 10 } } },
    { section: child, metadata: { schemaVersion: 1, sectionId: 'section-2', displayName: 'Child', role: 'posters', layoutVariant: 'poster-row', parentSectionId: 'section-1', renderMode: 'nested', widgetOrder: [{ widgetId: 'poster', order: 1 }], presentation: { donationCard: { qrMediaId: 11 } } } },
  ], { mediaExists: async (id) => id === 10 || id === 11 });
  assert.deepEqual(result.mediaIds, [10, 11]);

  await assert.rejects(() => validateDocumentMetadata([
    { section: parent, metadata: { schemaVersion: 1, sectionId: 'section-1', displayName: 'Broken', role: 'x', layoutVariant: 'x', parentSectionId: 'section-missing', renderMode: 'nested', widgetOrder: [] } },
  ]), /parent section-missing/);
  await assert.rejects(() => validateDocumentMetadata([
    { section: parent, metadata: { schemaVersion: 1, sectionId: 'section-1', displayName: 'Broken', role: 'x', layoutVariant: 'x', parentSectionId: null, renderMode: 'standalone', widgetOrder: [{ widgetId: 'unknown', order: 1 }] } },
  ]), /missing widget/);
  console.log('semantic metadata validation fixtures passed');
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
