'use strict';

/* Read-only composition evidence report. No CMS writes are possible here. */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { pool } = require('../src/config/database');
const { validateDocumentMetadata } = require('../../shared/cms-rendering/semantic-validation');

const DOCUMENTS = {
  64: { route: '/infrastructure-support-inverter-installation-event-sswf', component: 'frontend/src/components/events/inverter-event-page.tsx', css: 'frontend/src/app/globals.css (.inverter-event*)', pattern: 'dedicated event component: first section hero, section 183 media/video, section 184 campaign/galleries/donation' },
  66: { route: '/sswf-certificates', component: 'frontend/src/components/certificates/certificates-page.tsx', css: 'frontend/src/app/globals.css (.certificates*)', pattern: 'heading followed by certificate gallery' },
  128: { route: '/privacy-policy', component: 'frontend/src/components/cms/privacy-policy-page.tsx', css: 'frontend/src/app/globals.css (.cms-policy*)', pattern: 'single rich-text policy flow' },
  129: { route: '/our-team', component: 'frontend/src/components/our-team/our-team-page.tsx', css: 'frontend/src/app/globals.css (.our-team*)', pattern: 'dedicated team API/model; member composition is not encoded by page sections' },
  134: { route: '/overview', component: 'frontend/src/components/overview/overview-page.tsx', css: 'frontend/src/app/globals.css (.overview*)', pattern: 'ordered overview content and programme-card composition' },
  145: { route: '/educational-support', component: 'frontend/src/components/programmes/educational-support-page.tsx', css: 'frontend/src/app/globals.css (.education-programme*)', pattern: 'active[0] hero, active[1] intro, remaining ordered programme sections' },
  146: { route: '/orphange-support-program', component: 'frontend/src/components/programmes/orphanage-support-page.tsx', css: 'frontend/src/app/globals.css (.orphanage-programme*)', pattern: 'active[0] hero; source currently selects order 2 media and order 3 introduction, then gallery and remaining sections' },
  147: { route: '/girl-child-education-protection-program', component: 'frontend/src/components/programmes/girl-child-program-page.tsx', css: 'frontend/src/app/globals.css (.girl-child-program*)', pattern: 'active[0] hero and remaining ordered content; first copy section receives donation card' },
  149: { route: '/mahaparinirvan-diwas', component: 'frontend/src/components/events/mahaparinirvan-event-page.tsx', css: 'frontend/src/app/globals.css (.cms-maha*)', pattern: 'active[0] hero; remaining EventSection layouts come from existing advanced.eventLayout' },
  151: { route: '/humanatarian-relief', component: 'frontend/src/components/programmes/humanitarian-relief-page.tsx', css: 'frontend/src/app/globals.css (.humanitarian*)', pattern: 'single independently CMS-rendered rich-text composition' },
  153: { route: '/critical-medical-support', component: 'frontend/src/components/programmes/critical-medical-support-cms-page.tsx', css: 'frontend/src/app/globals.css (.critical-medical*)', pattern: 'dedicated CMS component with ordered programme and donation-card sections' },
};
const ids = Object.keys(DOCUMENTS).map(Number);
const parse = (value) => typeof value === 'string' ? JSON.parse(value || '{}') : (value || {});
const strip = (value) => String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
function widgets(section) { return Array.isArray(section.content?.widgets) ? section.content.widgets : []; }
function mediaReferences(value, set = new Set()) { if (Array.isArray(value)) value.forEach((item) => mediaReferences(item, set)); else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => { if (/^(?:mediaId|media_id|mediaAssetId|media_asset_id|backgroundMediaId|background_media_id|imageMediaId|image_media_id|thumbnailMediaId|thumbnail_media_id)$/i.test(key) && Number.isInteger(Number(item)) && Number(item) > 0) set.add(Number(item)); mediaReferences(item, set); }); return [...set].sort((a, b) => a - b); }
function title(section) { return widgets(section).map((widget) => strip(widget?.content?.heading || widget?.content?.title || widget?.content?.richText || widget?.content?.description)).find(Boolean) || String(section.section_type || 'Content section').replaceAll('-', ' '); }
function evidence(documentId, section, index) {
  const order = Number(section.section_order);
  if (documentId === 145) return order === 1 ? ['verified', 'programme-hero', null, 'standalone', 'homepage-style root hero: EducationalSupportPage active[0]'] : order === 2 ? ['verified', 'programme-intro', null, 'standalone', 'EducationalSupportPage active[1] image/copy intro'] : ['verified', `programme-content-${order}`, null, 'standalone', 'EducationalSupportPage remaining active.slice(2) order'];
  if (documentId === 146) return order === 1 ? ['verified', 'programme-hero', null, 'standalone', 'OrphanageSupportPage active[0] hero'] : order === 2 ? ['verified', 'programme-media', null, 'standalone', 'OrphanageSupportPage explicit mediaSection order 2'] : order === 3 ? ['verified', 'programme-introduction', null, 'standalone', 'OrphanageSupportPage explicit introductionSection order 3'] : ['verified', `programme-content-${order}`, null, 'standalone', 'OrphanageSupportPage remainingSections order'];
  if (documentId === 147) return order === 1 ? ['verified', 'programme-hero', null, 'standalone', 'GirlChildProgramPage active[0] hero'] : ['verified', `programme-content-${order}`, null, 'standalone', 'GirlChildProgramPage contentSections order'];
  if (documentId === 149) { const layout = section.advanced?.eventLayout; return layout ? ['verified', String(layout), null, 'standalone', 'MahaparinirvanEventPage EventSection advanced.eventLayout'] : order === 1 ? ['verified', 'event-hero', null, 'standalone', 'MahaparinirvanEventPage ordered[0] hero'] : ['unresolved', `event-content-${order}`, null, 'standalone', 'No eventLayout persisted; requires source-to-CMS mapping']; }
  if (documentId === 64) return order === 1 ? ['verified', 'event-hero', null, 'standalone', 'InverterEventPage first heading/hero'] : order === 2 ? ['verified', 'event-media', null, 'standalone', 'InverterEventPage text/image/video media section'] : order === 3 ? ['verified', 'event-campaign', null, 'standalone', 'InverterEventPage campaign text/gallery/donation source'] : ['unresolved', `event-content-${order}`, null, 'standalone', 'Inactive duplicate content must remain excluded'];
  if (documentId === 66) return ['verified', order === 1 ? 'certificates-heading' : 'certificates-gallery', null, 'standalone', 'CertificatesPage ordered heading/gallery'];
  if (documentId === 128) return ['verified', 'privacy-policy-content', null, 'standalone', 'PrivacyPolicyPage single CMS rich-text flow'];
  if (documentId === 151) return ['verified', 'humanitarian-relief-content', null, 'standalone', 'HumanitarianReliefCmsPage single CMS content section'];
  if (documentId === 129) return ['unresolved', `team-page-section-${order}`, null, 'standalone', 'OurTeamPage uses dedicated member API/model; page section ownership is not established'];
  if (documentId === 153) {
    const introSectionId = 225;
    if (order === 1) return ['verified', 'programme-hero', null, 'standalone', 'CriticalMedicalSupportCmsPage active[0] supplies the hero title and image'];
    if (order === 2) return ['verified', 'programme-feature', null, 'standalone', 'CriticalMedicalSupportCmsPage selects the text-image feature section'];
    if (order === 3) return ['verified', 'programme-introduction', null, 'standalone', 'CriticalMedicalSupportCmsPage explicitly selects section_order 3 as intro'];
    if (order === 12) return ['verified', 'programme-donation-card', introSectionId, 'nested', 'CriticalMedicalSupportCmsPage renders donation-cta inside the intro composition'];
    return ['verified', `programme-content-${order}`, null, 'standalone', 'CriticalMedicalSupportCmsPage renders remaining active sections in persisted order'];
  }
  if (documentId === 134) {
    const overviewWorkSectionId = 67;
    if (order === 1) return ['verified', 'overview-hero', null, 'standalone', 'OverviewPage derives hero title from the first flattened widget'];
    if (order === 2 || order === 3) return ['verified', `overview-copy-${order}`, null, 'standalone', 'OverviewPage renders first two rich-text blocks as ordered standalone copy sections'];
    if (order === 4) return ['verified', 'overview-work-copy', null, 'standalone', 'OverviewPage uses the third rich-text block as the Our Work copy within the work composition'];
    if (order === 5) return ['verified', 'overview-services', overviewWorkSectionId, 'nested', 'OverviewPage renders services-grid within the Our Work composition'];
    return ['verified', `overview-copy-${order}`, null, 'standalone', 'OverviewPage renders remaining rich-text blocks in persisted source order'];
  }
  return ['unresolved', `section-${section.id}`, null, 'standalone', 'No verified source contract'];
}
async function run() {
  const [documents] = await pool.query(`SELECT id,title,slug,document_type FROM admin_page_documents WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids);
  const [rows] = await pool.query(`SELECT id,document_id,section_order,section_type,is_active,content,style,advanced FROM admin_page_sections WHERE document_id IN (${ids.map(() => '?').join(',')}) ORDER BY document_id,section_order,id`, ids);
  const referencedMediaIds = [...new Set(rows.flatMap((row) => mediaReferences({ content: parse(row.content), style: parse(row.style), advanced: parse(row.advanced) })))];
  const mediaById = new Map();
  if (referencedMediaIds.length) {
    const [mediaRows] = await pool.query(
      `SELECT id, storage_path, source_relative_path, mime_type, is_trashed FROM cms_media_assets WHERE id IN (${referencedMediaIds.map(() => '?').join(',')})`,
      referencedMediaIds,
    );
    mediaRows.forEach((media) => {
      const storagePath = String(media.storage_path || '').replace(/^[/\\]+/, '');
      mediaById.set(Number(media.id), {
        id: Number(media.id),
        exists: true,
        mimeType: media.mime_type || null,
        isTrashed: Boolean(media.is_trashed),
        storagePath: media.storage_path || null,
        sourceRelativePath: media.source_relative_path || null,
        physicalFilePresent: storagePath ? fs.existsSync(path.resolve(__dirname, '..', 'uploads', storagePath)) : false,
      });
    });
  }
  const output = { generatedAt: new Date().toISOString(), mode: 'read-only proposal', contract: 'advanced.cmsSemantic schemaVersion 1', documents: [] };
  for (const document of documents) {
    const sections = rows.filter((row) => Number(row.document_id) === Number(document.id)).map((row) => ({ ...row, content: parse(row.content), style: parse(row.style), advanced: parse(row.advanced) }));
    const definition = DOCUMENTS[document.id];
    const mappings = sections.map((section, index) => {
      const [status, role, parentSectionId, renderMode, sourceEvidence] = evidence(Number(document.id), section, index);
      const current = section.advanced?.cmsSemantic || {};
      const mediaIds = mediaReferences({ content: section.content, style: section.style, advanced: section.advanced });
      const media = mediaIds.map((id) => mediaById.get(id) || { id, exists: false, isTrashed: null, physicalFilePresent: false });
      return { sectionId: section.id, sectionOrder: section.section_order, active: Boolean(section.is_active), displayName: current.displayName || title(section), currentStableKey: current.sectionId || null, proposedRole: role, proposedParentSectionId: parentSectionId, proposedRenderMode: renderMode, proposedLayoutVariant: current.layoutVariant || section.section_type, widgetOrder: widgets(section).map((widget, order) => ({ widgetId: String(widget.id || `widget-${order + 1}`), order: order + 1, currentRole: current.widgetOrder?.find((item) => String(item.widgetId) === String(widget.id))?.role || null, source: widget.source || widget.type || 'content' })), mediaReferences: media, mappingStatus: status, evidence: sourceEvidence, individualPreview: status === 'verified' ? 'Render this selected record through the composition adapter with no siblings.' : 'Do not infer parent context; use standalone shared preview until reviewed.' };
    });
    // Current metadata validates structurally; composition proposals that are
    // unresolved are deliberately not represented as parent-child patches.
    const validation = await validateDocumentMetadata(sections.map((section) => ({ section, metadata: section.advanced.cmsSemantic })));
    output.documents.push({ document: { id: document.id, title: document.title, slug: document.slug, type: document.document_type, ...definition }, totalSections: sections.length, originalCompositionCount: new Set(mappings.filter((item) => item.mappingStatus === 'verified').map((item) => item.proposedRole)).size, rootCompositionCount: mappings.filter((item) => item.proposedParentSectionId === null && item.mappingStatus === 'verified').length, nestedSectionCount: 0, verifiedMappingCount: mappings.filter((item) => item.mappingStatus === 'verified').length, unresolvedMappingCount: mappings.filter((item) => item.mappingStatus !== 'verified').length, mappings, validation });
  }
  const destination = path.resolve(__dirname, `../migration-reports/phase5d1ic1-composition-manifest-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(destination, JSON.stringify(output, null, 2), { flag: 'wx' });
  const summary = output.documents.map((entry) => ({ id: entry.document.id, title: entry.document.title, sections: entry.totalSections, verified: entry.verifiedMappingCount, unresolved: entry.unresolvedMappingCount }));
  console.log(JSON.stringify({ destination, summary }, null, 2));
  await pool.end();
}
run().catch(async (error) => { console.error(error); try { await pool.end(); } catch {} process.exitCode = 1; });
