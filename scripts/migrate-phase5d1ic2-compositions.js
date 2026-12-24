'use strict';

/*
 * Local-only, manifest-driven composition migration.
 * It adds verified presentation semantics to existing draft section metadata;
 * content, style, media, section order, visibility and published snapshots are
 * deliberately untouched.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const env = require('../src/config/env');
const { pool } = require('../src/config/database');
const revisions = require('../src/models/pageRevisions.model');
const { validateDocumentMetadata } = require('../../shared/cms-rendering/semantic-validation');

const MANIFEST = path.resolve(__dirname, '../migration-reports/phase5d1ic1-composition-manifest-2026-12-22T04-34-04-411Z.json');
const hash = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const parse = (value) => typeof value === 'string' ? JSON.parse(value || '{}') : (value || {});
const reportPath = (name) => path.resolve(__dirname, `../migration-reports/${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);

function loadManifest() {
  if (!fs.existsSync(MANIFEST)) throw Error(`Approved manifest is missing: ${MANIFEST}`);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  if (manifest.mode !== 'read-only proposal' || !Array.isArray(manifest.documents)) throw Error('Approved manifest has an invalid shape.');
  return manifest;
}
function metadataFor(section, mapping) {
  const existing = parse(section.advanced).cmsSemantic || {};
  const parentSectionId = mapping.proposedParentSectionId ? `section-${mapping.proposedParentSectionId}` : null;
  return {
    ...existing,
    schemaVersion: 1,
    sectionId: existing.sectionId || `section-${section.id}`,
    displayName: mapping.displayName || existing.displayName,
    role: mapping.proposedRole,
    layoutVariant: mapping.proposedLayoutVariant || existing.layoutVariant || section.section_type,
    parentSectionId,
    renderMode: mapping.proposedRenderMode || 'standalone',
    widgetOrder: existing.widgetOrder || [],
  };
}
async function admin(connection, id) {
  const [[row]] = await connection.execute("SELECT id FROM admin_users WHERE id=? AND is_active=1 AND role IN ('admin','super_admin')", [id]);
  if (!row) throw Error('Configured audit administrator is not active and authorized.');
  return Number(row.id);
}
async function publishedHash(connection, documentId) {
  const [[row]] = await connection.execute("SELECT id,snapshot FROM admin_page_revisions WHERE document_id=? AND revision_type='published' ORDER BY id DESC LIMIT 1", [documentId]);
  return { revisionId: row?.id || null, hash: row ? hash(parse(row.snapshot)) : null };
}
async function prepare(connection, manifest) {
  const plans = [];
  for (const item of manifest.documents) {
    const verified = item.mappings.filter((mapping) => mapping.mappingStatus === 'verified');
    if (!verified.length) continue;
    const [[document]] = await connection.execute('SELECT id,version,status,is_trashed FROM admin_page_documents WHERE id=?', [item.document.id]);
    if (!document || document.is_trashed) throw Error(`Document ${item.document.id} is unavailable.`);
    const [sections] = await connection.execute('SELECT id,document_id,section_type,section_order,is_active,content,style,advanced,version FROM admin_page_sections WHERE document_id=? ORDER BY section_order,id', [item.document.id]);
    const mappingById = new Map(verified.map((mapping) => [Number(mapping.sectionId), mapping]));
    if (sections.filter((section) => mappingById.has(Number(section.id))).length !== verified.length) throw Error(`Verified mapping identity mismatch for document ${item.document.id}.`);
    const proposed = sections.map((section) => ({ section: { ...section, content: parse(section.content), style: parse(section.style), advanced: parse(section.advanced) }, metadata: mappingById.has(Number(section.id)) ? metadataFor(section, mappingById.get(Number(section.id))) : parse(section.advanced).cmsSemantic }));
    const validation = await validateDocumentMetadata(proposed, { mediaExists: async (id) => { const [[media]] = await connection.execute('SELECT id FROM cms_media_assets WHERE id=? AND is_trashed=0', [id]); return Boolean(media); } });
    const changed = proposed.filter(({ section, metadata }) => hash(section.advanced.cmsSemantic || null) !== hash(metadata));
    plans.push({ document, verified, sections, proposed, changed, validation, published: await publishedHash(connection, document.id) });
  }
  return plans;
}
async function execute(connection, plans, adminId) {
  await connection.beginTransaction();
  try {
    const migrated = [];
    for (const plan of plans) {
      const [[lockedDocument]] = await connection.execute('SELECT version FROM admin_page_documents WHERE id=? FOR UPDATE', [plan.document.id]);
      if (!lockedDocument || Number(lockedDocument.version) !== Number(plan.document.version)) throw Error(`Document ${plan.document.id} changed after preflight.`);
      const [locked] = await connection.execute('SELECT id,version FROM admin_page_sections WHERE document_id=? ORDER BY section_order,id FOR UPDATE', [plan.document.id]);
      if (locked.length !== plan.sections.length || locked.some((row, index) => Number(row.id) !== Number(plan.sections[index].id) || Number(row.version) !== Number(plan.sections[index].version))) throw Error(`Sections for document ${plan.document.id} changed after preflight.`);
      if (plan.changed.length) await revisions.readSnapshot(connection, plan.document.id, adminId, 'Before Phase 5D.1I-C.2 verified composition metadata migration');
      for (const { section, metadata } of plan.changed) {
        const advanced = { ...section.advanced, cmsSemantic: metadata };
        const [result] = await connection.execute('UPDATE admin_page_sections SET advanced=?,version=version+1,updated_by=? WHERE id=? AND document_id=? AND version=?', [JSON.stringify(advanced), adminId, section.id, plan.document.id, section.version]);
        if (result.affectedRows !== 1) throw Error(`Concurrent section update detected for ${section.id}.`);
      }
      if (plan.changed.length) {
        const [result] = await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=? AND version=?', [plan.document.id, plan.document.version]);
        if (result.affectedRows !== 1) throw Error(`Concurrent document update detected for ${plan.document.id}.`);
        await revisions.readSnapshot(connection, plan.document.id, adminId, 'After Phase 5D.1I-C.2 verified composition metadata migration');
      }
      migrated.push({ documentId: plan.document.id, verifiedSections: plan.verified.length, changedSections: plan.changed.length, publishedBefore: plan.published });
    }
    await connection.commit();
    return migrated;
  } catch (error) { await connection.rollback(); throw error; }
}
async function main() {
  const wantsExecute = process.argv.includes('--execute');
  if (wantsExecute && !process.argv.includes('--confirm-phase5d1ic2-compositions')) throw Error('Execution requires --execute --confirm-phase5d1ic2-compositions.');
  const connection = await pool.getConnection();
  try {
    const [[database]] = await connection.execute('SELECT DATABASE() AS name');
    if (database.name !== 'sukachis_sawaliwelfare_latest' || !['localhost', '127.0.0.1', '::1'].includes(String(env.db.host).toLowerCase())) throw Error('Refusing a non-local or non-target database.');
    const manifest = loadManifest();
    const adminId = wantsExecute ? await admin(connection, Number(process.env.PHASE5D1IC2_ADMIN_ID || 1)) : null;
    const plans = await prepare(connection, manifest);
    const preflight = { generatedAt: new Date().toISOString(), mode: wantsExecute ? 'execute' : 'dry-run', targetDatabase: database.name, manifest: path.basename(MANIFEST), documents: plans.map((plan) => ({ documentId: plan.document.id, expectedDocumentVersion: plan.document.version, verifiedSections: plan.verified.map((item) => item.sectionId), changedSections: plan.changed.map((item) => item.section.id), validation: plan.validation, published: plan.published })) };
    const preflightFile = reportPath('phase5d1ic2-composition-preflight'); fs.writeFileSync(preflightFile, JSON.stringify(preflight, null, 2), { flag: 'wx' });
    const migrated = wantsExecute ? await execute(connection, plans, adminId) : [];
    const after = wantsExecute ? await Promise.all(plans.map((plan) => publishedHash(connection, plan.document.id))) : [];
    const executionFile = reportPath('phase5d1ic2-composition-execution'); fs.writeFileSync(executionFile, JSON.stringify({ generatedAt: new Date().toISOString(), mode: wantsExecute ? 'executed' : 'dry-run', migrated, publishedAfter: after }, null, 2), { flag: 'wx' });
    console.log(JSON.stringify({ mode: wantsExecute ? 'executed' : 'dry-run', manifest: path.basename(MANIFEST), preflightFile, executionFile, migrated }, null, 2));
  } finally { connection.release(); await pool.end(); }
}
main().catch((error) => { console.error(`Phase 5D.1I-C.2 migration failed: ${error.message}`); process.exitCode = 1; });
