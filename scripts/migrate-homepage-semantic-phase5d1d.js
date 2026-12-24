'use strict';
/* Controlled, local-only Homepage semantic metadata migration. Defaults to dry run. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pool } = require('../src/config/database');
const env = require('../src/config/env');
const revisions = require('../src/models/pageRevisions.model');
const { validateDocumentMetadata } = require('../../shared/cms-rendering/semantic-validation');

const DOCUMENT_ID = 6;
const proposalPath = path.resolve(__dirname, '../migration-reports/phase5d1c-homepage-semantic-metadata-proposal.json');
const args = new Set(process.argv.slice(2));
const value = (name) => process.argv.find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1);
const execute = args.has('--execute'); const confirm = args.has('--confirm-homepage-metadata-migration');
const adminId = Number(value('--admin-id'));
const exportPath = value('--export') ? path.resolve(value('--export')) : null;
const rollbackPath = value('--rollback-from') ? path.resolve(value('--rollback-from')) : null;
const hash = (input) => crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
const parse = (value) => typeof value === 'string' ? JSON.parse(value) : value || {};
const local = (config) => ['localhost', '127.0.0.1', '::1'].includes(String(config.host).toLowerCase()) && config.database === 'sukachis_sawaliwelfare_latest';

const definitions = [
  [25, 'home-hero', 'Homepage Hero', 'homepage-hero', null, 'standalone', [['43c9dd16', 'kicker'], ['36573a25', 'title'], ['5109f150', 'description']], { homepage: { slides: [{ mediaId: 125 }, { mediaId: 450 }, { mediaId: 447 }, { mediaId: 405 }, { mediaId: 124 }, { mediaId: 1474 }, { mediaId: 453 }, { mediaId: 446 }, { mediaId: 1501 }], overlay: 'linear-gradient(90deg, rgb(2 13 25 / 75%) 0%, rgb(2 13 25 / 54%) 46%, rgb(2 13 25 / 18%) 100%)', autoplayDelayMs: 6500, composition: { inlineChildrenAfterWidgetId: '5109f150' } } }],
  [26, 'home-registration', 'Registration Information', 'homepage-hero-registration', 'home-hero', 'nested', [['640cfe02', 'registrations']], { composition: { inlineWithParent: true } }],
  [27, 'home-hero-action', 'Hero Donate Action', 'homepage-hero-action', 'home-hero', 'nested', [['e728cf5', 'primary-action']], { composition: { inlineWithParent: true } }],
  [28, 'home-video', 'Foundation Video', 'homepage-video', null, 'standalone', [['96a6b85', 'video']], { layout: { contentMaxWidth: '82rem' } }],
  [29, 'home-about-media', 'About Media', 'homepage-about', null, 'standalone', [['3993dbf5', 'primary-image'], ['26982fc7', 'collage'], ['7fcac18c', 'badge']], {}],
  [30, 'home-about-copy', 'About Copy', 'homepage-about-copy', 'home-about-media', 'nested', [['f55906f', 'eyebrow'], ['336cfb74', 'title'], ['25195e5d', 'description']], { composition: { inlineWithParent: true } }],
  [31, 'home-about-action', 'About Action', 'homepage-about-action', 'home-about-media', 'nested', [['54118e1f', 'service'], ['77fe2a1f', 'action']], { composition: { inlineWithParent: true } }],
  [32, 'home-about-impact', 'About Impact', 'homepage-about-impact', 'home-about-media', 'nested', [['6ca870f9', 'impact'], ['4a207755', 'description']], { composition: { inlineWithParent: true } }],
  [33, 'home-services-heading', 'Services Heading', 'homepage-services', null, 'standalone', [['7719f4a1', 'eyebrow'], ['4d86eb43', 'title'], ['247feda8', 'description']], {}],
  [34, 'home-service-education', 'Education Service', 'homepage-service-card', 'home-services-heading', 'nested', [['41ca9740', 'card'], ['5884935b', 'media']], { composition: { inlineWithParent: true } }],
  [35, 'home-service-health', 'Health Service', 'homepage-service-card', 'home-services-heading', 'nested', [['1a76dbde', 'card'], ['4b8542a3', 'media']], { composition: { inlineWithParent: true } }],
  [36, 'home-service-orphanage', 'Orphanage Service', 'homepage-service-card', 'home-services-heading', 'nested', [['49b3cfa', 'card'], ['42be137e', 'media']], { composition: { inlineWithParent: true } }],
  [37, 'home-service-relief', 'Relief Service', 'homepage-service-card', 'home-services-heading', 'nested', [['1635feb5', 'card'], ['7274b600', 'media']], { composition: { inlineWithParent: true } }],
  [38, 'home-service-girl-child', 'Girl Child Service', 'homepage-service-card', 'home-services-heading', 'nested', [['a5182bd', 'card'], ['79f2d434', 'media']], { composition: { inlineWithParent: true } }],
  [39, 'home-service-medical', 'Medical Service', 'homepage-service-card', 'home-services-heading', 'nested', [['731e08f6', 'card'], ['164003eb', 'media']], { composition: { inlineWithParent: true } }],
  [40, 'home-services-contact', 'Services Contact', 'homepage-services-contact', 'home-services-heading', 'nested', [['12b71475', 'contact']], { composition: { inlineWithParent: true } }],
  [41, 'home-what-heading', 'What We Do Heading', 'homepage-what-we-do', null, 'standalone', [['e180d06', 'eyebrow'], ['bb62749', 'title']], {}],
  [42, 'home-what-cards', 'What We Do Cards', 'homepage-what-we-do-cards', 'home-what-heading', 'nested', [['755d9ca3', 'card'], ['2c6244b2', 'card'], ['7efb1558', 'card']], { composition: { inlineWithParent: true } }],
  [43, 'home-what-media', 'What We Do Media', 'homepage-what-we-do-media', 'home-what-heading', 'nested', [['3c1a074d', 'primary-image'], ['5c10e437', 'detail-image'], ['587389fb', 'action']], { composition: { inlineWithParent: true } }],
  [44, 'home-why-media', 'Why Choose Media', 'homepage-why-choose', null, 'standalone', [['2b0bd239', 'primary-image'], ['4665f4f8', 'detail-image']], {}],
  [45, 'home-why-copy', 'Why Choose Copy', 'homepage-why-choose-copy', 'home-why-media', 'nested', [['73d0ab69', 'eyebrow'], ['d9fe0fe', 'title'], ['4f0fe69b', 'description'], ['77f04cc6', 'list']], { composition: { inlineWithParent: true } }],
  [46, 'home-gallery-heading', 'Gallery Heading', 'homepage-gallery', null, 'standalone', [['1a59c856', 'eyebrow'], ['4682d5fc', 'title']], {}],
  [47, 'home-gallery-items', 'Gallery Items', 'homepage-gallery-items', 'home-gallery-heading', 'nested', [['5fddfc54', 'gallery']], { composition: { inlineWithParent: true } }],
];

function metadata(definition) { const [sectionId, stableId, displayName, layoutVariant, parentSectionId, renderMode, widgets, presentation] = definition; return { schemaVersion: 1, sectionId: stableId, displayName, role: stableId, layoutVariant, parentSectionId, renderMode, widgetOrder: widgets.map(([widgetId, role], index) => ({ widgetId, role, order: index + 1 })), presentation }; }
async function mediaExists(connection, mediaId) { const [[row]] = await connection.execute('SELECT id FROM cms_media_assets WHERE id=? AND is_trashed=0 AND is_public=1', [mediaId]); return Boolean(row); }
function report(records, document, published) { return { generatedAt: new Date().toISOString(), document: { id: document.id, version: document.version, status: document.status }, publishedSnapshotHash: published ? hash(parse(published.snapshot)) : null, records: records.map((section) => ({ id: section.id, version: section.version, section_order: section.section_order, is_active: section.is_active, advanced: parse(section.advanced) })) }; }

async function main() {
  if (!local(env.db)) throw Error('Refusing non-local or unexpected database.');
  if (!fs.existsSync(proposalPath)) throw Error('Homepage proposal is missing.');
  const proposal = JSON.parse(fs.readFileSync(proposalPath, 'utf8')); if (proposal.status !== 'proposal-only-do-not-execute') throw Error('Unexpected proposal status.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[document]] = await connection.execute('SELECT * FROM admin_page_documents WHERE id=? AND is_trashed=0 FOR UPDATE', [DOCUMENT_ID]);
    if (!document) throw Error('Homepage document not found.');
    const [records] = await connection.execute('SELECT * FROM admin_page_sections WHERE document_id=? ORDER BY section_order FOR UPDATE', [DOCUMENT_ID]);
    if (records.length !== definitions.length) throw Error(`Expected ${definitions.length} Homepage sections, found ${records.length}.`);
    const [publishedRows] = await connection.execute("SELECT snapshot FROM admin_page_revisions WHERE document_id=? AND revision_type='published' ORDER BY id DESC LIMIT 1", [DOCUMENT_ID]);
    const before = report(records, document, publishedRows[0]);
    if (rollbackPath) {
      if (!execute || !confirm || !Number.isSafeInteger(adminId) || adminId < 1 || !fs.existsSync(rollbackPath)) throw Error('Rollback requires the verified export plus explicit execution confirmation and admin ID.');
      const exported = JSON.parse(fs.readFileSync(rollbackPath, 'utf8')); const original = exported?.before;
      if (Number(original?.document?.id) !== DOCUMENT_ID || !Array.isArray(original?.records) || original.records.length !== records.length) throw Error('Rollback export does not match the current Homepage record set.');
      const [[admin]] = await connection.execute("SELECT id FROM admin_users WHERE id=? AND is_active=1 AND role IN ('admin','super_admin')", [adminId]); if (!admin) throw Error('Approved administrator is unavailable.');
      const originalById = new Map(original.records.map((item) => [Number(item.id), item]));
      if (records.some((section) => !originalById.has(Number(section.id)))) throw Error('Rollback export does not own every current Homepage section.');
      await revisions.readSnapshot(connection, DOCUMENT_ID, adminId, 'Before rolling back Homepage semantic metadata migration');
      for (const section of records) await connection.execute('UPDATE admin_page_sections SET advanced=?,version=version+1,updated_by=? WHERE id=? AND document_id=? AND version=?', [JSON.stringify(originalById.get(Number(section.id)).advanced), adminId, section.id, DOCUMENT_ID, section.version]);
      await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=? AND version=?', [DOCUMENT_ID, document.version]);
      await connection.commit(); console.log(JSON.stringify({ mode: 'rollback-executed', documentId: DOCUMENT_ID, exportPath: rollbackPath }, null, 2)); return;
    }
    const byId = new Map(records.map((section) => [Number(section.id), section]));
    const entries = definitions.map((definition) => { const section = byId.get(definition[0]); if (!section) throw Error(`Expected Homepage section ${definition[0]} is missing.`); const content = parse(section.content); const advanced = parse(section.advanced); return { section: { ...section, content }, metadata: { ...metadata(definition), presentation: { ...parse(advanced.cmsSemantic).presentation, ...metadata(definition).presentation } } }; });
    await validateDocumentMetadata(entries, { mediaExists: (id) => mediaExists(connection, id) });
    const check = { documentVersion: document.version, sectionIds: records.map((item) => item.id), activeSection26: Number(byId.get(26).is_active), beforeHash: hash(before) };
    if (!execute) { await connection.rollback(); console.log(JSON.stringify({ mode: 'dry-run', check, validatedSections: entries.length }, null, 2)); return; }
    if (!confirm || !Number.isSafeInteger(adminId) || adminId < 1 || !exportPath) throw Error('Execution requires --execute --confirm-homepage-metadata-migration --admin-id=<id> --export=<path>.');
    const [[admin]] = await connection.execute("SELECT id FROM admin_users WHERE id=? AND is_active=1 AND role IN ('admin','super_admin')", [adminId]); if (!admin) throw Error('Approved administrator is unavailable.');
    fs.writeFileSync(exportPath, JSON.stringify({ before, check, rollback: { command: `node ${path.basename(__filename)} --rollback-from=${exportPath} --admin-id=${adminId} --execute --confirm-homepage-metadata-migration` } }, null, 2));
    await revisions.readSnapshot(connection, DOCUMENT_ID, adminId, 'Before Homepage semantic metadata migration');
    for (const entry of entries) { const previous = parse(entry.section.advanced); const next = { ...previous, cmsSemantic: entry.metadata }; await connection.execute('UPDATE admin_page_sections SET advanced=?,version=version+1,updated_by=? WHERE id=? AND document_id=? AND version=?', [JSON.stringify(next), adminId, entry.section.id, DOCUMENT_ID, entry.section.version]); }
    await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=? AND version=?', [DOCUMENT_ID, document.version]);
    await connection.commit(); console.log(JSON.stringify({ mode: 'executed', documentId: DOCUMENT_ID, changedSections: entries.map((entry) => entry.section.id), exportPath, section26VisibilityPreserved: Number(byId.get(26).is_active) }, null, 2));
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); await pool.end(); }
}
main().catch((error) => { console.error(error.stack || error.message); process.exit(1); });
