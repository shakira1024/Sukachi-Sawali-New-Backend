/*
 * Phase 9C Gallery migration executor.
 * Default mode is read-only. Execution requires BOTH flags:
 *   node scripts/gallery-migration-phase9c.js --execute --confirm-gallery-phase9c --backup="C:\\...\\backup.sql"
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pool } = require('../src/config/database');
const env = require('../src/config/env');

const ROOT = path.join(__dirname, '..');
const UPLOADS = path.join(ROOT, 'uploads');
const MANIFEST_PATH = path.join(ROOT, 'migration-reports', 'gallery-migration-ready-manifest.json');
const EXPECTED = { collections: 25, images: 267, videos: 2 };
const REQUIRED_BACKUP_TABLES = [
  'cms_gallery_collections', 'cms_gallery_collection_items', 'cms_gallery_collection_categories',
  'cms_gallery_collection_category_map', 'cms_gallery_collection_revisions',
];
const TYPES = new Set(['image', 'video', 'mixed']);
const PROVIDERS = new Set(['local', 'youtube', 'vimeo']);

function arg(name) { const prefix = `--${name}=`; return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length); }
function isExecute() { return process.argv.includes('--execute') && process.argv.includes('--confirm-gallery-phase9c'); }
function slugify(value) { return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
function videoProvider(value) {
  try {
    const url = new URL(String(value)); const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if ((host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') && (host === 'youtu.be' ? url.pathname.length > 1 : url.searchParams.get('v') || url.pathname.startsWith('/embed/'))) return 'youtube';
    if (host === 'vimeo.com' || host === 'player.vimeo.com') return 'vimeo';
  } catch { /* validation reports the invalid URL */ }
  return null;
}
function dateOnly(value) { return value instanceof Date ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}` : (value == null ? '' : String(value).slice(0, 10)); }
function counts(collections) { return { collections: collections.length, images: collections.flatMap((c) => c.items).filter((i) => i.itemType === 'image').length, videos: collections.flatMap((c) => c.items).filter((i) => i.itemType === 'video').length }; }
function assert(condition, message) { if (!condition) throw Error(message); }

async function backupContainsTables(file) {
  assert(file && path.isAbsolute(file), 'Execution requires an absolute --backup path.');
  assert(fs.existsSync(file) && fs.statSync(file).size > 1024, 'The required database backup does not exist or is too small.');
  const found = new Set();
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file, { encoding: 'utf8' }); let pending = '';
    stream.on('data', (chunk) => {
      pending += chunk;
      for (const table of REQUIRED_BACKUP_TABLES) if (pending.includes(`CREATE TABLE \`${table}\``)) found.add(table);
      pending = pending.slice(-256);
      if (found.size === REQUIRED_BACKUP_TABLES.length) stream.destroy();
    });
    stream.on('close', resolve); stream.on('error', reject);
  });
  assert(found.size === REQUIRED_BACKUP_TABLES.length, 'The supplied backup does not include all required Gallery table definitions.');
  return { file, bytes: fs.statSync(file).size, tables: [...found].sort() };
}

function loadManifest() {
  assert(fs.existsSync(MANIFEST_PATH), `Ready manifest is missing: ${MANIFEST_PATH}`);
  const raw = fs.readFileSync(MANIFEST_PATH, 'utf8'); const manifest = JSON.parse(raw); const collections = manifest.collections;
  assert(Array.isArray(collections), 'Ready manifest collections must be an array.');
  assert(manifest.mode === 'dry-run-only' && manifest.executionDisabled === true, 'Ready manifest is not a Phase 9B dry-run manifest.');
  assert((manifest.validation?.failures || []).length === 0, 'Ready manifest contains validation failures.');
  assert((manifest.validation?.duplicateSlugs || []).length === 0, 'Ready manifest contains duplicate slugs.');
  const actual = counts(collections); for (const key of Object.keys(EXPECTED)) assert(actual[key] === EXPECTED[key], `Manifest ${key} expected ${EXPECTED[key]}, got ${actual[key]}.`);
  const slugs = new Set();
  for (const collection of collections) {
    assert(collection.migrationReadiness === 'ready', `Non-ready collection is forbidden: ${collection.title}`);
    assert(TYPES.has(collection.collectionType), `Invalid collection type: ${collection.title}`);
    assert(collection.slug && slugify(collection.slug) === collection.slug, `Invalid collection slug: ${collection.title}`);
    assert(!slugs.has(collection.slug), `Duplicate collection slug: ${collection.slug}`); slugs.add(collection.slug);
    const orders = new Set();
    collection.items.forEach((item, index) => {
      assert(Number(item.order) === index + 1 && !orders.has(Number(item.order)), `Invalid item order in ${collection.title}`); orders.add(Number(item.order));
      assert(['image', 'video'].includes(item.itemType), `Invalid item type in ${collection.title}`);
      assert(collection.collectionType === 'mixed' || collection.collectionType === item.itemType, `Collection type mismatch in ${collection.title}`);
      if (item.itemType === 'video') assert(videoProvider(item.externalUrl) === item.provider && PROVIDERS.has(item.provider), `Unsupported video in ${collection.title}`);
    });
  }
  return { manifest, collections, sha256: crypto.createHash('sha256').update(raw).digest('hex') };
}

async function assertLocalDatabase() {
  assert(['localhost', '127.0.0.1', '::1'].includes(String(env.db.host).toLowerCase()), 'Refusing non-local database host.');
  assert(env.db.database === 'sukachis_sawaliwelfare_latest', 'Refusing unexpected database name.');
  const [[database]] = await pool.execute('SELECT DATABASE() AS name');
  assert(database.name === 'sukachis_sawaliwelfare_latest', 'Connected database does not match the required local database.');
  return { host: env.db.host, database: database.name, port: env.db.port };
}

async function mediaValidation(connection, collections) {
  const ids = [...new Set(collections.flatMap((c) => c.items.flatMap((i) => [i.mediaAssetId, i.thumbnailMediaId]).filter(Boolean)).map(Number))];
  const assets = new Map();
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    const [rows] = await connection.execute(`SELECT id,storage_path,mime_type,is_public,is_trashed FROM cms_media_assets WHERE id IN (${marks})`, ids);
    rows.forEach((row) => assets.set(Number(row.id), row));
  }
  for (const collection of collections) for (const item of collection.items) {
    for (const id of [item.mediaAssetId, item.thumbnailMediaId].filter(Boolean)) {
      const asset = assets.get(Number(id)); assert(asset, `Unregistered media asset ${id}.`);
      assert(Number(asset.is_public) === 1 && Number(asset.is_trashed) === 0, `Unavailable media asset ${id}.`);
      assert(fs.existsSync(path.join(UPLOADS, asset.storage_path)), `Missing physical file for media asset ${id}.`);
      if (item.itemType === 'image' || Number(id) === Number(item.thumbnailMediaId)) assert(String(asset.mime_type).startsWith('image/'), `Non-image media asset ${id} is used as an image.`);
    }
  }
  return { validatedMediaIds: ids.length };
}

function categoryPlan(collections) {
  const names = [...new Set(collections.flatMap((collection) => collection.categoryNames || []))].sort((a, b) => a.localeCompare(b));
  const mappingCount = collections.reduce((total, collection) => total + new Set(collection.categoryNames || []).size, 0);
  return { names, mappingCount };
}
function itemMatches(row, item) { return row.item_type === item.itemType && Number(row.media_asset_id || 0) === Number(item.mediaAssetId || 0) && row.provider === item.provider && String(row.external_url || '') === String(item.externalUrl || '') && Number(row.thumbnail_media_id || 0) === Number(item.thumbnailMediaId || 0) && Number(row.display_order) === Number(item.order) && String(row.title || '') === String(item.title || '') && String(row.caption || '') === String(item.caption || '') && String(row.alt_text || '') === String(item.altText || ''); }

async function existingState(connection, collection, manifestSha) {
  const [[row]] = await connection.execute('SELECT * FROM cms_gallery_collections WHERE slug=? FOR UPDATE', [collection.slug]);
  if (!row) return null;
  const [items] = await connection.execute('SELECT * FROM cms_gallery_collection_items WHERE collection_id=? ORDER BY display_order,id', [row.id]);
  const [categories] = await connection.execute('SELECT c.name FROM cms_gallery_collection_categories c INNER JOIN cms_gallery_collection_category_map m ON m.category_id=c.id WHERE m.collection_id=? ORDER BY c.name', [row.id]);
  const [revisions] = await connection.execute("SELECT id,snapshot FROM cms_gallery_collection_revisions WHERE collection_id=? AND revision_type='draft'", [row.id]);
  const expectedCategories = [...new Set(collection.categoryNames || [])].sort();
  const matchingRevision = revisions.some((revision) => { try { const snapshot = typeof revision.snapshot === 'string' ? JSON.parse(revision.snapshot) : revision.snapshot; return snapshot?.migration?.phase === '9C' && snapshot?.migration?.manifestSha256 === manifestSha; } catch { return false; } });
  const same = row.title === collection.title && String(row.description || '') === String(collection.description || '') && Number(row.cover_media_id || 0) === Number(collection.coverMediaId || 0) && row.collection_type === collection.collectionType && row.status === 'draft' && !row.is_trashed && dateOnly(row.event_date) === dateOnly(collection.eventDate) && String(row.seo_title || '') === String(collection.seoTitle || '') && String(row.meta_description || '') === String(collection.metaDescription || '') && items.length === collection.items.length && items.every((item, index) => itemMatches(item, collection.items[index])) && categories.map((category) => category.name).join('\u0000') === expectedCategories.join('\u0000') && matchingRevision;
  if (!same) throw Error(`Conflicting existing collection for slug: ${collection.slug}`);
  return Number(row.id);
}

async function resolveCategories(connection, names, adminId) {
  const output = new Map();
  for (const name of names) {
    const slug = slugify(name); const [[existing]] = await connection.execute('SELECT * FROM cms_gallery_collection_categories WHERE slug=? FOR UPDATE', [slug]);
    if (existing) { assert(existing.name === name && !existing.is_trashed && existing.is_active, `Conflicting or unavailable category: ${name}`); output.set(name, Number(existing.id)); continue; }
    const [result] = await connection.execute('INSERT INTO cms_gallery_collection_categories(name,slug,is_active,created_by,updated_by) VALUES(?,?,1,?,?)', [name, slug, adminId, adminId]); output.set(name, Number(result.insertId));
  }
  return output;
}

async function insertCollection(connection, collection, categories, adminId, manifestSha) {
  const [created] = await connection.execute('INSERT INTO cms_gallery_collections(title,slug,description,cover_media_id,collection_type,event_date,status,seo_title,meta_description,created_by,updated_by) VALUES(?,?,?,?,?,?,\'draft\',?,?,?,?)', [collection.title, collection.slug, collection.description || null, collection.coverMediaId || null, collection.collectionType, collection.eventDate || null, collection.seoTitle || null, collection.metaDescription || null, adminId, adminId]);
  const id = Number(created.insertId); const assigned = [];
  for (const name of [...new Set(collection.categoryNames || [])]) { const categoryId = categories.get(name); await connection.execute('INSERT INTO cms_gallery_collection_category_map(collection_id,category_id) VALUES(?,?)', [id, categoryId]); assigned.push({ id: categoryId, name, slug: slugify(name) }); }
  const snapshotItems = [];
  for (const item of collection.items) {
    const [result] = await connection.execute('INSERT INTO cms_gallery_collection_items(collection_id,item_type,media_asset_id,provider,external_url,thumbnail_media_id,title,caption,alt_text,display_order,is_active,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', [id, item.itemType, item.mediaAssetId || null, item.provider || 'local', item.externalUrl || null, item.thumbnailMediaId || null, item.title || null, item.caption || null, item.altText || null, item.order, item.isActive === false ? 0 : 1, adminId, adminId]);
    snapshotItems.push({ id: Number(result.insertId), collection_id: id, item_type: item.itemType, media_asset_id: item.mediaAssetId || null, provider: item.provider || 'local', external_url: item.externalUrl || null, thumbnail_media_id: item.thumbnailMediaId || null, title: item.title || null, caption: item.caption || null, alt_text: item.altText || null, display_order: item.order, is_active: item.isActive === false ? 0 : 1, is_trashed: 0, version: 1 });
  }
  const snapshot = { collection: { id, title: collection.title, slug: collection.slug, description: collection.description || null, cover_media_id: collection.coverMediaId || null, collection_type: collection.collectionType, event_date: collection.eventDate || null, status: 'draft', is_trashed: 0, seo_title: collection.seoTitle || null, meta_description: collection.metaDescription || null, version: 1 }, categories: assigned, items: snapshotItems, migration: { phase: '9C', manifestSha256: manifestSha, wordpressPageId: collection.wordpressPageId || null, cmsDocumentId: collection.cmsDocumentId || null, sourceUrl: collection.sourceUrl || null, sourceReferences: collection.sourceReferences || [], eventDateRange: collection.eventDateRange || null, eventYear: collection.eventYear || null } };
  await connection.execute("INSERT INTO cms_gallery_collection_revisions(collection_id,revision_type,snapshot,description,created_by) VALUES(?,'draft',?,?,?)", [id, JSON.stringify(snapshot), 'Initial Phase 9C gallery migration draft', adminId]);
  return id;
}

async function run() {
  const execute = isExecute();
  if (process.argv.includes('--execute') && !execute) throw Error('Execution requires both --execute and --confirm-gallery-phase9c.');
  const target = await assertLocalDatabase(); const loaded = loadManifest(); const connection = await pool.getConnection();
  try {
    const [[admin]] = await connection.execute("SELECT id FROM admin_users WHERE id=? AND role='admin' AND is_active=1", [Number(arg('admin-id') || 1)]);
    assert(admin, 'A verified active administrator is required for migration audit fields.');
    const media = await mediaValidation(connection, loaded.collections); const categories = categoryPlan(loaded.collections);
    const plan = { mode: execute ? 'execute' : 'dry-run', target, manifest: { path: MANIFEST_PATH, sha256: loaded.sha256 }, expected: EXPECTED, actual: counts(loaded.collections), categories: { count: categories.names.length, names: categories.names, categoryMappings: categories.mappingCount }, revisions: { initialDraftRevisions: loaded.collections.length }, media, pendingCollectionsImported: 0, adminId: Number(admin.id) };
    if (!execute) {
      const idempotency = { equivalentExisting: [], wouldCreate: [], conflicts: [] };
      for (const collection of loaded.collections) {
        try { const existing = await existingState(connection, collection, loaded.sha256); if (existing) idempotency.equivalentExisting.push({ slug: collection.slug, id: existing }); else idempotency.wouldCreate.push(collection.slug); } catch (error) { idempotency.conflicts.push({ slug: collection.slug, message: error.message }); }
      }
      assert(!idempotency.conflicts.length, `Migration conflicts detected: ${idempotency.conflicts.map((x) => x.slug).join(', ')}`);
      plan.idempotency = { equivalentExisting: idempotency.equivalentExisting.length, wouldCreate: idempotency.wouldCreate.length, conflicts: idempotency.conflicts.length };
      if (arg('verify-backup')) plan.backup = await backupContainsTables(arg('verify-backup')); console.log(JSON.stringify(plan, null, 2)); return;
    }
    plan.backup = await backupContainsTables(arg('backup'));
    await connection.beginTransaction();
    try {
      const categoryIds = await resolveCategories(connection, categories.names, Number(admin.id)); const migrated = []; const skipped = [];
      for (const collection of loaded.collections) { const existing = await existingState(connection, collection, loaded.sha256); if (existing) skipped.push({ slug: collection.slug, id: existing }); else migrated.push({ slug: collection.slug, id: await insertCollection(connection, collection, categoryIds, Number(admin.id), loaded.sha256) }); }
      await connection.commit(); console.log(JSON.stringify({ ...plan, migrated, skipped }, null, 2));
    } catch (error) { await connection.rollback(); throw error; }
  } finally { connection.release(); await pool.end(); }
}
run().catch((error) => { console.error(`Phase 9C migration stopped: ${error.message}`); process.exitCode = 1; });
