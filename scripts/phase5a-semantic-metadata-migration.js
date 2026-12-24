'use strict';

/*
 * Phase 5B semantic metadata migration executor.
 *
 * Default mode is a read-only dry run. `--execute --confirm-diwali-63` is the
 * only write mode and is deliberately limited to the approved local pilot.
 * `--rollback <state-file>` restores only the captured draft advanced JSON.
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const env = require('../src/config/env');
const { pool } = require('../src/config/database');
const { DIWALI_EVENT_MAPPING } = require('../../shared/cms-rendering/semantic-mapping');
const { validateDocumentMetadata } = require('../../shared/cms-rendering/semantic-validation');
const fs = require('fs');

const EXPECTED_DOCUMENT_ID = 63;
const EXPECTED_SLUG = 'diwali-event';
const REQUIRED_MEDIA_IDS = [1746, 1784];

function semanticMetadata(definition, section) {
  const metadata = {
    schemaVersion: 1,
    sectionId: `section-${section.id}`,
    displayName: definition.displayName,
    role: definition.role,
    layoutVariant: definition.layout,
    parentSectionId: definition.parentRole
      ? `section-${DIWALI_EVENT_MAPPING.sections.find((candidate) => candidate.role === definition.parentRole).sectionId}`
      : null,
    renderMode: definition.renderStandalone === false ? 'nested' : 'standalone',
    widgetOrder: (section.content.widgets || []).map((widget, index) => ({
      widgetId: String(widget.id || `widget-${index + 1}`),
      order: index + 1,
      role: (definition.widgetRoles || []).find((role) => String(widget.source || widget.type).toLowerCase() === role.source)?.role || 'content',
    })),
  };
  if (definition.sectionId === 198) metadata.presentation = { eyebrow: 'Diwali Event', backgroundMediaId: 1746 };
  if (definition.sectionId === 200) metadata.presentation = { donationCard: { qrMediaId: 1784, buttonLabel: 'DONATE NOW', buttonUrl: '/donate-to-sukachi-sawali-welfare-foundation' } };
  if (definition.sectionId === 205) metadata.presentation = { finalGallery: { sourceSectionId: 'section-202', sourceWidgetRole: 'gallery' } };
  return metadata;
}

function hash(value) { return require('crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function args() { return new Set(process.argv.slice(2)); }
async function activeMedia(connection, id) { const [[row]] = await connection.execute('SELECT id FROM cms_media_assets WHERE id=? AND is_trashed=0', [id]); return Boolean(row); }
async function authorizedAdmin(connection, adminId) {
  const [[admin]] = await connection.execute("SELECT id FROM admin_users WHERE id=? AND is_active=1 AND role IN ('admin','super_admin')", [adminId]);
  if (!admin) throw new Error('Migration audit user is not an active authorized administrator.');
  return Number(admin.id);
}
async function readPilot(connection) {
  const [[document]] = await connection.execute('SELECT * FROM admin_page_documents WHERE id=? AND is_trashed=0', [EXPECTED_DOCUMENT_ID]);
  if (!document || document.slug !== EXPECTED_SLUG) throw new Error('Diwali pilot document identity did not match the approved contract.');
  const [rows] = await connection.execute('SELECT * FROM admin_page_sections WHERE document_id=? ORDER BY section_order', [EXPECTED_DOCUMENT_ID]);
  const sections = rows.map((row) => ({ ...row, content: typeof row.content === 'string' ? JSON.parse(row.content) : row.content, style: typeof row.style === 'string' ? JSON.parse(row.style) : row.style, advanced: typeof row.advanced === 'string' ? JSON.parse(row.advanced) : row.advanced }));
  if (sections.length !== 8 || sections.some((section, index) => Number(section.id) !== 198 + index)) throw new Error('Approved Diwali section identities no longer match.');
  return { document, sections };
}
function proposalFor(sections) { return DIWALI_EVENT_MAPPING.sections.map((definition) => { const section = sections.find((row) => Number(row.id) === definition.sectionId); if (!section) throw new Error(`Approved section ${definition.sectionId} is missing.`); return { definition, section, metadata: semanticMetadata(definition, section) }; }); }
async function validateProposal(connection, proposal) { return validateDocumentMetadata(proposal.map(({ section, metadata }) => ({ section, metadata })), { mediaExists: (id) => activeMedia(connection, id) }); }
function statePath() { return path.resolve(__dirname, `../migration-reports/phase5b-diwali-63-state-${new Date().toISOString().replace(/[:.]/g, '-')}.json`); }
function preflightPath() { return path.resolve(__dirname, `../migration-reports/phase5b-diwali-63-preflight-${new Date().toISOString().replace(/[:.]/g, '-')}.json`); }
function writeState(file, state) { fs.writeFileSync(file, JSON.stringify(state, null, 2), { flag: 'wx' }); }
async function snapshot(connection, documentId, adminId, description) {
  const [[document]] = await connection.execute('SELECT id,legacy_wp_page_id,title,slug,document_type,show_in_programmes_navigation,navigation_label,navigation_order,description,seo_title,meta_description,featured_media_id,is_trashed,status,published_at,published_by,version FROM admin_page_documents WHERE id=? FOR UPDATE', [documentId]);
  const [sections] = await connection.execute('SELECT section_type,section_order,is_active,content,style,advanced,version,created_by,updated_by,created_at,updated_at FROM admin_page_sections WHERE document_id=? ORDER BY section_order FOR UPDATE', [documentId]);
  const body = { description, document, sections: sections.map((section) => ({ ...section, content: typeof section.content === 'string' ? JSON.parse(section.content) : section.content, style: typeof section.style === 'string' ? JSON.parse(section.style) : section.style, advanced: typeof section.advanced === 'string' ? JSON.parse(section.advanced) : section.advanced })) };
  const [result] = await connection.execute("INSERT INTO admin_page_revisions(document_id,revision_type,snapshot,created_by) VALUES(?,'draft',?,?)", [documentId, JSON.stringify(body), adminId]);
  return result.insertId;
}

async function executeMigration(connection, pilot, proposal, adminId) {
  await connection.beginTransaction();
  try {
    const [[locked]] = await connection.execute('SELECT version,status FROM admin_page_documents WHERE id=? AND is_trashed=0 FOR UPDATE', [EXPECTED_DOCUMENT_ID]);
    if (!locked || Number(locked.version) !== Number(pilot.document.version)) throw new Error('Document version changed during migration preflight.');
    const [lockedSections] = await connection.execute('SELECT id,version FROM admin_page_sections WHERE document_id=? ORDER BY section_order FOR UPDATE', [EXPECTED_DOCUMENT_ID]);
    for (const item of proposal) { const match = lockedSections.find((row) => Number(row.id) === Number(item.section.id)); if (!match || Number(match.version) !== Number(item.section.version)) throw new Error(`Section ${item.section.id} changed during migration preflight.`); }
    await validateProposal(connection, proposal);
    const beforeRevisionId = await snapshot(connection, EXPECTED_DOCUMENT_ID, adminId, 'Phase 5B before semantic metadata migration');
    for (const item of proposal) {
      const advanced = { ...(item.section.advanced || {}), cmsSemantic: item.metadata };
      await connection.execute('UPDATE admin_page_sections SET advanced=?,version=version+1,updated_by=? WHERE id=? AND document_id=? AND version=?', [JSON.stringify(advanced), adminId, item.section.id, EXPECTED_DOCUMENT_ID, item.section.version]);
    }
    await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=? AND version=?', [EXPECTED_DOCUMENT_ID, pilot.document.version]);
    const afterRevisionId = await snapshot(connection, EXPECTED_DOCUMENT_ID, adminId, 'Phase 5B after semantic metadata migration');
    await connection.commit();
    return { beforeRevisionId, afterRevisionId };
  } catch (error) { await connection.rollback(); throw error; }
}

async function rollback(connection, file, adminId) {
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (saved.documentId !== EXPECTED_DOCUMENT_ID || !Array.isArray(saved.sections)) throw new Error('Rollback state does not belong to the approved Diwali pilot.');
  await connection.beginTransaction();
  try {
    const [[document]] = await connection.execute('SELECT version FROM admin_page_documents WHERE id=? FOR UPDATE', [EXPECTED_DOCUMENT_ID]);
    if (!document || Number(document.version) !== Number(saved.postMigrationDocumentVersion)) throw new Error('Draft changed after migration; refusing rollback.');
    await snapshot(connection, EXPECTED_DOCUMENT_ID, adminId, 'Phase 5B before semantic metadata rollback');
    for (const item of saved.sections) await connection.execute('UPDATE admin_page_sections SET advanced=?,version=version+1,updated_by=? WHERE id=? AND document_id=?', [JSON.stringify(item.advanced), adminId, item.id, EXPECTED_DOCUMENT_ID]);
    await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [EXPECTED_DOCUMENT_ID]);
    const revisionId = await snapshot(connection, EXPECTED_DOCUMENT_ID, adminId, 'Phase 5B after semantic metadata rollback');
    await connection.commit(); return { revisionId };
  } catch (error) { await connection.rollback(); throw error; }
}
async function verifyPreflight(connection, file) {
  const before = JSON.parse(fs.readFileSync(file, 'utf8'));
  const pilot = await readPilot(connection);
  if (Number(before.document.id) !== EXPECTED_DOCUMENT_ID || before.sections.length !== pilot.sections.length) throw new Error('Preflight export does not match the Diwali pilot.');
  const checks = pilot.sections.map((section) => {
    const original = before.sections.find((item) => Number(item.id) === Number(section.id));
    if (!original) throw new Error(`Section ${section.id} was not present in the preflight export.`);
    const preservedAdvanced = { ...(section.advanced || {}) }; delete preservedAdvanced.cmsSemantic;
    return {
      id: section.id,
      contentPreserved: original.contentHash === hash(section.content),
      stylePreserved: original.styleHash === hash(section.style),
      advancedPreserved: original.advancedHash === hash(preservedAdvanced),
      orderPreserved: Number(original.section_order) === Number(section.section_order),
      visibilityPreserved: Number(original.is_active) === Number(section.is_active),
      semanticPresent: Boolean(section.advanced?.cmsSemantic),
    };
  });
  if (checks.some((check) => Object.values(check).includes(false))) throw new Error('Post-migration preservation check failed.');
  const [[published]] = await connection.execute("SELECT id,snapshot FROM admin_page_revisions WHERE document_id=? AND revision_type='published' ORDER BY id DESC LIMIT 1", [EXPECTED_DOCUMENT_ID]);
  return { checks, draftDocumentVersion: Number(pilot.document.version), status: pilot.document.status, latestPublishedRevisionId: published?.id || null, publishedSnapshotHash: published ? hash(typeof published.snapshot === 'string' ? JSON.parse(published.snapshot) : published.snapshot) : null };
}

async function main() {
  const flags = args();
  const wantsExecute = flags.has('--execute');
  const capturePreflight = flags.has('--capture-preflight');
  const rollbackFile = process.argv.find((value, index) => process.argv[index - 1] === '--rollback');
  const verifyFile = process.argv.find((value, index) => process.argv[index - 1] === '--verify');
  if (wantsExecute && !flags.has('--confirm-diwali-63')) throw new Error('Execution requires --execute --confirm-diwali-63.');
  if (wantsExecute && rollbackFile) throw new Error('Choose execution or rollback, not both.');
  const adminId = Number(process.env.PHASE5B_ADMIN_ID || 1);
  const connection = await pool.getConnection();
  try {
    const [[database]] = await connection.execute('SELECT DATABASE() AS name');
    if (database.name !== 'sukachis_sawaliwelfare_latest') throw new Error(`Refusing non-target database: ${database.name || '(none)'}`);
    if (!['localhost', '127.0.0.1', '::1'].includes(String(env.db.host).toLowerCase())) throw new Error('Refusing a non-local configured database host.');

    if (wantsExecute || rollbackFile) await authorizedAdmin(connection, adminId);
    if (rollbackFile) { console.log(JSON.stringify({ mode: 'rollback', result: await rollback(connection, rollbackFile, adminId) })); return; }
    if (verifyFile) { console.log(JSON.stringify({ mode: 'verify', result: await verifyPreflight(connection, verifyFile) }, null, 2)); return; }
    const pilot = await readPilot(connection);
    const proposal = proposalFor(pilot.sections);
    const validation = await validateProposal(connection, proposal);
    const semanticStates = proposal.map(({ section, metadata }) => ({
      id: section.id,
      current: section.advanced?.cmsSemantic,
      expected: metadata,
    }));
    const alreadyMigrated = semanticStates.every((item) => item.current && hash(item.current) === hash(item.expected));
    const partiallyMigrated = !alreadyMigrated && semanticStates.some((item) => item.current);
    if (partiallyMigrated) throw new Error('Semantic metadata is partially populated or differs from the approved manifest; refusing overwrite.');
    const [media] = await connection.execute(
      `SELECT id, storage_path, mime_type, is_trashed
       FROM cms_media_assets WHERE id IN (${REQUIRED_MEDIA_IDS.map(() => '?').join(',')})`,
      REQUIRED_MEDIA_IDS,
    );
    const result = wantsExecute && !alreadyMigrated ? await executeMigration(connection, pilot, proposal, adminId) : null;
    const preflightFile = capturePreflight ? preflightPath() : null;
    if (preflightFile) writeState(preflightFile, {
      capturedAt: new Date().toISOString(), document: pilot.document,
      sections: pilot.sections.map((section) => ({ id: section.id, section_order: section.section_order, is_active: section.is_active, version: section.version, content: section.content, style: section.style, advanced: section.advanced, contentHash: hash(section.content), styleHash: hash(section.style), advancedHash: hash(section.advanced) })),
    });
    const state = result ? { documentId: EXPECTED_DOCUMENT_ID, preMigrationDocumentVersion: Number(pilot.document.version), postMigrationDocumentVersion: Number(pilot.document.version) + 1, beforeRevisionId: result.beforeRevisionId, afterRevisionId: result.afterRevisionId, sections: pilot.sections.map((section) => ({ id: section.id, advanced: section.advanced, contentHash: hash(section.content), styleHash: hash(section.style) })) } : null;
    const stateFile = state ? statePath() : null;
    if (state) writeState(stateFile, state);

    console.log(JSON.stringify({
      mode: wantsExecute ? 'executed' : 'dry-run',
      document: { id: pilot.document.id, slug: pilot.document.slug, status: pilot.document.status, version: pilot.document.version },
      localTargetVerified: true,
      media,
      validation,
      alreadyMigrated,
      proposal: proposal.map(({ section, metadata }) => ({ databaseSectionId: section.id, order: Number(section.section_order), contentUnchanged: true, styleUnchanged: true, proposedAdvancedPatch: { cmsSemantic: metadata } })),
      result,
      preflightExportFile: preflightFile,
      rollbackStateFile: stateFile,
      safeguards: [
        'Dry-run performs no write.',
        'Execution locks document and sections, verifies optimistic versions, creates draft-only before/after revisions, and commits atomically.',
        'Rollback refuses if the draft document changed after migration.',
        'Published snapshots must remain unchanged until an explicit normal publish action.',
      ],
    }, null, 2));
  } finally {
    connection.release();
    await pool.end();
  }
}

main().catch((error) => { console.error(`Phase 5A validation failed: ${error.message}`); process.exitCode = 1; });
