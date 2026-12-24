'use strict';

/*
 * Local-only Phase 5D.1I structural semantic migration.
 *
 * This migration deliberately writes only advanced.cmsSemantic. It neither
 * changes page content, styles, media, visibility, ordering nor published
 * snapshots. Presentation-only values remain absent until source-to-CMS
 * visual mapping has been verified for each dedicated frontend component.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const env = require('../src/config/env');
const { pool } = require('../src/config/database');
const revisions = require('../src/models/pageRevisions.model');
const { validateDocumentMetadata } = require('../../shared/cms-rendering/semantic-validation');

const TARGETS = Object.freeze([
  [64, 'infrastructure-support-inverter-installation-event-sswf', '/infrastructure-support-inverter-installation-event-sswf'],
  [66, 'sswf-certificates', '/sswf-certificates'],
  [128, 'privacy-policy', '/privacy-policy'],
  [129, 'our-team', '/our-team'],
  [134, 'overview', '/overview'],
  [145, 'educational-support', '/educational-support'],
  [146, 'orphange-support-program', '/orphange-support-program'],
  [147, 'girl-child-education-protection-program', '/girl-child-education-protection-program'],
  [149, 'mahaparinirvan-diwas-event', '/mahaparinirvan-diwas'],
  [151, 'humanatarian-relief', '/humanatarian-relief'],
  [153, 'critical-medical-support', '/critical-medical-support'],
]);
const targetIds = new Set(TARGETS.map(([id]) => id));
const hash = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const parse = (value) => typeof value === 'string' ? JSON.parse(value || '{}') : (value || {});
const text = (value) => typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim() : '';
const safeRole = (value, fallback) => String(value || fallback).toLowerCase().replace(/[^a-z0-9:_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || fallback;

function displayName(section, index) {
  const widgets = Array.isArray(section.content?.widgets) ? section.content.widgets : [];
  const heading = widgets.map((widget) => text(widget?.content?.heading || widget?.content?.title || widget?.content?.description || widget?.content?.richText)).find(Boolean);
  return (heading || String(section.section_type || 'Content section').replaceAll('-', ' ') || `Section ${index + 1}`).slice(0, 255);
}
function proposalFor(document, sections) {
  return sections.map((section, index) => {
    const widgets = Array.isArray(section.content?.widgets) ? section.content.widgets : [];
    const metadata = {
      schemaVersion: 1,
      sectionId: `section-${section.id}`,
      displayName: displayName(section, index),
      role: `section-${section.id}`,
      layoutVariant: safeRole(section.section_type, 'content'),
      parentSectionId: null,
      renderMode: 'standalone',
      widgetOrder: widgets.map((widget, widgetIndex) => ({
        widgetId: String(widget?.id || `widget-${widgetIndex + 1}`),
        order: widgetIndex + 1,
        role: safeRole(widget?.source || widget?.type, `widget-${widgetIndex + 1}`),
      })),
    };
    return { section, metadata };
  });
}
async function authorizedAdmin(connection, id) {
  const [[admin]] = await connection.execute("SELECT id FROM admin_users WHERE id=? AND is_active=1 AND role IN ('admin','super_admin')", [id]);
  if (!admin) throw Error('The requested audit user is not an active authorized administrator.');
  return Number(admin.id);
}
async function readTargets(connection) {
  const [documents] = await connection.execute(`SELECT id,title,slug,document_type,status,is_trashed,version FROM admin_page_documents WHERE id IN (${TARGETS.map(() => '?').join(',')}) ORDER BY id`, TARGETS.map(([id]) => id));
  if (documents.length !== TARGETS.length) throw Error('One or more approved document identities are missing.');
  const expected = new Map(TARGETS.map(([id, slug, route]) => [id, { slug, route }]));
  const result = [];
  for (const document of documents) {
    const check = expected.get(Number(document.id));
    if (!check || document.slug !== check.slug || document.is_trashed || document.status !== 'published') throw Error(`Document ${document.id} no longer matches the approved published target.`);
    const [rows] = await connection.execute('SELECT id,document_id,section_type,section_order,is_active,content,style,advanced,version FROM admin_page_sections WHERE document_id=? ORDER BY section_order,id', [document.id]);
    if (!rows.length) throw Error(`Document ${document.id} has no sections.`);
    const sections = rows.map((row) => ({ ...row, content: parse(row.content), style: parse(row.style), advanced: parse(row.advanced) }));
    result.push({ document, sections, route: check.route });
  }
  return result;
}
async function publishedHashes(connection, documentId) {
  const [[revision]] = await connection.execute("SELECT id,snapshot FROM admin_page_revisions WHERE document_id=? AND revision_type='published' ORDER BY id DESC LIMIT 1", [documentId]);
  return { revisionId: revision?.id || null, hash: revision ? hash(parse(revision.snapshot)) : null };
}
async function exportPreflight(connection, targets) {
  const report = [];
  for (const { document, sections, route } of targets) report.push({
    document: { ...document, route },
    published: await publishedHashes(connection, document.id),
    sections: sections.map((section) => ({ id: section.id, section_order: section.section_order, is_active: section.is_active, version: section.version, contentHash: hash(section.content), styleHash: hash(section.style), advancedHash: hash(section.advanced), mediaReferences: [] })),
  });
  return report;
}
async function validate(connection, targets) {
  const results = [];
  for (const target of targets) {
    const proposal = proposalFor(target.document, target.sections);
    const existing = proposal.map(({ section, metadata }) => ({ sectionId: section.id, current: section.advanced?.cmsSemantic || null, expected: metadata }));
    if (existing.some((item) => item.current && hash(item.current) !== hash(item.expected))) throw Error(`Document ${target.document.id} has semantic metadata that differs from this approved manifest; refusing overwrite.`);
    target.alreadyMigrated = existing.every((item) => item.current && hash(item.current) === hash(item.expected));
    const validation = await validateDocumentMetadata(proposal.map(({ section, metadata }) => ({ section, metadata })), { mediaExists: async (id) => { const [[media]] = await connection.execute('SELECT id FROM cms_media_assets WHERE id=? AND is_trashed=0', [id]); return Boolean(media); } });
    results.push({ id: target.document.id, slug: target.document.slug, route: target.route, sections: proposal.length, alreadyMigrated: target.alreadyMigrated, validation, proposal: proposal.map(({ section, metadata }) => ({ sectionId: section.id, order: section.section_order, metadata })) });
  }
  return results;
}
function reportPath(name) { return path.resolve(__dirname, `../migration-reports/${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`); }
async function execute(connection, targets, adminId) {
  await connection.beginTransaction();
  try {
    const result = [];
    for (const target of targets) {
      if (target.alreadyMigrated) { result.push({ documentId: target.document.id, sections: target.sections.length, skipped: 'already-migrated' }); continue; }
      const [[lockedDocument]] = await connection.execute('SELECT version FROM admin_page_documents WHERE id=? AND is_trashed=0 FOR UPDATE', [target.document.id]);
      if (!lockedDocument || Number(lockedDocument.version) !== Number(target.document.version)) throw Error(`Document ${target.document.id} changed during preflight.`);
      const [lockedSections] = await connection.execute('SELECT id,version FROM admin_page_sections WHERE document_id=? ORDER BY section_order,id FOR UPDATE', [target.document.id]);
      if (lockedSections.length !== target.sections.length || lockedSections.some((row, index) => Number(row.id) !== Number(target.sections[index].id) || Number(row.version) !== Number(target.sections[index].version))) throw Error(`Sections for document ${target.document.id} changed during preflight.`);
      await revisions.readSnapshot(connection, target.document.id, adminId, 'Before Phase 5D.1I semantic metadata migration');
      for (const { section, metadata } of proposalFor(target.document, target.sections)) {
        const advanced = { ...section.advanced, cmsSemantic: metadata };
        await connection.execute('UPDATE admin_page_sections SET advanced=?,version=version+1,updated_by=? WHERE id=? AND document_id=? AND version=?', [JSON.stringify(advanced), adminId, section.id, target.document.id, section.version]);
      }
      await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=? AND version=?', [target.document.id, target.document.version]);
      await revisions.readSnapshot(connection, target.document.id, adminId, 'After Phase 5D.1I semantic metadata migration');
      result.push({ documentId: target.document.id, sections: target.sections.length });
    }
    await connection.commit();
    return result;
  } catch (error) { await connection.rollback(); throw error; }
}
async function main() {
  const executeRequested = process.argv.includes('--execute');
  const confirmed = process.argv.includes('--confirm-all-pages-programmes-semantic');
  if (executeRequested && !confirmed) throw Error('Execution requires --execute --confirm-all-pages-programmes-semantic.');
  const adminId = Number(process.env.PHASE5D1I_ADMIN_ID || 1);
  const connection = await pool.getConnection();
  try {
    const [[database]] = await connection.execute('SELECT DATABASE() AS name');
    if (database.name !== 'sukachis_sawaliwelfare_latest') throw Error(`Refusing non-target database: ${database.name || '(none)'}`);
    if (!['localhost', '127.0.0.1', '::1'].includes(String(env.db.host).toLowerCase())) throw Error('Refusing non-local database host.');
    if (executeRequested) await authorizedAdmin(connection, adminId);
    const targets = await readTargets(connection);
    const preflight = await exportPreflight(connection, targets);
    const validation = await validate(connection, targets);
    const preflightFile = reportPath('phase5d1i-preflight');
    fs.writeFileSync(preflightFile, JSON.stringify({ generatedAt: new Date().toISOString(), targetDatabase: database.name, documents: preflight }, null, 2), { flag: 'wx' });
    const migrated = executeRequested ? await execute(connection, targets, adminId) : [];
    const executionFile = reportPath('phase5d1i-execution');
    fs.writeFileSync(executionFile, JSON.stringify({ generatedAt: new Date().toISOString(), mode: executeRequested ? 'executed' : 'dry-run', targetDatabase: database.name, validation, migrated, excluded: ['Homepage 6 (already mapped)', 'Diwali 63 (already mapped)', 'donation/contact/blog/gallery/test/trashed/draft-only documents'] }, null, 2), { flag: 'wx' });
    console.log(JSON.stringify({ mode: executeRequested ? 'executed' : 'dry-run', localTargetVerified: true, documents: validation.map((item) => ({ id: item.id, slug: item.slug, sections: item.sections })), migrated, preflightFile, executionFile }, null, 2));
  } finally { connection.release(); await pool.end(); }
}
main().catch((error) => { console.error(`Phase 5D.1I migration failed: ${error.message}`); process.exitCode = 1; });
