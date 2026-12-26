'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDatabaseJson, parseSnapshot } = require('../src/utils/databaseJson');
const { pool } = require('../src/config/database');
const controller = require('../src/controllers/publicCms.controller');
const publishing = require('../src/models/pagePublishing.model');
const revisions = require('../src/models/pageRevisions.model');
const gallery = require('../src/services/galleryManagement.service');
const programmes = require('../src/services/programmeManagement.service');
const pageSections = require('../src/models/pageSections.model');
const express = require('express');

test('database JSON normalizes text, objects, arrays, null and buffers', () => {
  const object = { text: 'मराठी', nested: [1, 2] };
  for (const input of [object, JSON.stringify(object), Buffer.from(JSON.stringify(object))]) assert.deepEqual(parseDatabaseJson(input), object);
  assert.deepEqual(parseDatabaseJson('[1,2]'), [1, 2]);
  assert.deepEqual(parseDatabaseJson([1, 2]), [1, 2]);
  assert.equal(parseDatabaseJson(null), null);
  assert.equal(parseDatabaseJson(undefined), null);
  assert.deepEqual(parseDatabaseJson(null, { fallback: {} }), {});
  assert.throws(() => parseDatabaseJson('{bad'), { code: 'INVALID_DATABASE_JSON' });
  assert.throws(() => parseDatabaseJson(Buffer.from([0xff])), { code: 'INVALID_DATABASE_JSON' });
  assert.throws(() => parseSnapshot('[]'), { code: 'INVALID_DATABASE_JSON' });
  assert.throws(() => parseSnapshot(null), { code: 'INVALID_DATABASE_JSON' });
});

test('public CMS serves the same active content for each driver representation', async () => {
  const snapshot = { document: { id: 6, slug: 'home' }, sections: [{ id: 1, is_active: 1, content: { widgets: [{ content: { heading: 'Example' } }] } }, { id: 2, is_active: 0 }] };
  const original = pool.execute;
  try {
    for (const value of [snapshot, JSON.stringify(snapshot), Buffer.from(JSON.stringify(snapshot))]) {
      pool.execute = async (sql) => sql.includes('admin_page_documents') ? [[{ id: 6 }]] : sql.includes('admin_page_revisions') ? [[{ snapshot: value }]] : [[]];
      const response = await new Promise((resolve, reject) => controller.page({ params: { slug: 'home' } }, { json: resolve }, reject));
      assert.equal(response.data.document.status, 'published');
      assert.deepEqual(response.data.sections, [snapshot.sections[0]]);
    }
    pool.execute = async (sql) => sql.includes('admin_page_documents') ? [[{ id: 6 }]] : [[{ snapshot: '{invalid' }]];
    await assert.rejects(new Promise((resolve, reject) => controller.page({ params: { slug: 'home' } }, { json: resolve }, reject)), { code: 'INVALID_DATABASE_JSON' });
  } finally { pool.execute = original; }
});

test('publishing state compares parsed and serialized sections without mutating data', async () => {
  const section = { section_type: 'rich-text', section_order: 1, is_active: 1, content: { widgets: [] }, style: {}, advanced: {} };
  const old = pool.getConnection;
  const connection = { execute: async (sql) => sql.includes('admin_page_revisions') ? [[{ id: 4, snapshot: { document: { id: 6 }, sections: [section] } }]] : [[{ ...section, content: Buffer.from(JSON.stringify(section.content)), style: '{}', advanced: {} }]], release() {} };
  pool.getConnection = async () => connection;
  try { assert.equal((await publishing.state({ id: 6, status: 'published' })).state, 'published'); }
  finally { pool.getConnection = old; }
});

test('revision, gallery and programme reads support decoded snapshots and buffers', async () => {
  const originalExecute = pool.execute;
  const originalConnection = pool.getConnection;
  const page = { document: { id: 145, document_type: 'programme', slug: 'example', navigation_label: 'Example', show_in_programmes_navigation: 1 }, sections: [] };
  const collection = { collection: { id: 1, slug: 'example' }, items: [], categories: [] };
  try {
    for (const encode of [(x) => x, JSON.stringify, (x) => Buffer.from(JSON.stringify(x))]) {
      pool.execute = async (sql) => sql.includes('admin_page_revisions') ? [[{ id: 2, document_id: 145, snapshot: encode(page) }]] : [[]];
      assert.deepEqual((await revisions.find(2)).snapshot, page);
      assert.equal((await programmes.publicNavigation())[0].slug, 'example');
      pool.getConnection = async () => ({ execute: async (sql) => sql.includes('cms_gallery_collections') ? [[{ id: 1 }]] : [[{ snapshot: encode(collection) }]], release() {} });
      assert.deepEqual((await gallery.publicDetail('example')).collection, collection.collection);
    }
  } finally { pool.execute = originalExecute; pool.getConnection = originalConnection; }
});

test('section publishing status handles object snapshots and rejects corrupt snapshots', async () => {
  const original = pool.execute;
  const row = { section_type: 'rich-text', section_order: 1, is_active: 1, content: '{"widgets":[]}', style: '{}', advanced: '{}' };
  try {
    pool.execute = async (sql) => sql.includes('admin_page_sections') ? [[row]] : [[{ snapshot: { sections: [{ ...row, content: { widgets: [] }, style: {}, advanced: {} }] } }]];
    assert.equal((await pageSections.sections(6))[0].publishing_status, 'published');
    pool.execute = async (sql) => sql.includes('admin_page_sections') ? [[row]] : [[{ snapshot: '{bad' }]];
    await assert.rejects(pageSections.sections(6), { code: 'INVALID_DATABASE_JSON' });
  } finally { pool.execute = original; }
});

test('public homepage HTTP endpoint returns published content and sanitizes invalid JSON errors', async () => {
  const original = pool.execute;
  const app = express();
  app.get('/api/pages/public/:slug', controller.page);
  app.use(require('../src/middleware/errorHandler'));
  const server = await new Promise((resolve) => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  try {
    let snapshot = { document: { id: 6 }, sections: [{ id: 1, is_active: 1 }] };
    pool.execute = async (sql) => sql.includes('admin_page_documents') ? [[{ id: 6 }]] : [[{ snapshot }]];
    const url = `http://127.0.0.1:${server.address().port}/api/pages/public/home`;
    const ok = await fetch(url);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).data.sections[0].id, 1);
    snapshot = '{invalid';
    const failed = await fetch(url);
    assert.equal(failed.status, 500);
    assert.deepEqual(await failed.json(), { success: false, message: 'Internal server error' });
  } finally { pool.execute = original; await new Promise((resolve) => server.close(resolve)); }
});
