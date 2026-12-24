/*
 * Read-first WordPress page migration utility.
 *
 * Default: dry run only, writes a JSON readiness report and never writes MySQL.
 * Future execution: node scripts/migrate-wordpress-pages.js --all --execute --approved
 * Individual execution: node scripts/migrate-wordpress-pages.js --page=123 --execute --approved
 *
 * Existing CMS documents are always protected. This utility never updates their
 * metadata or sections, so manual edits, revisions, published snapshots and
 * the imported Homepage remain untouched.
 */
const fs = require('fs');
const path = require('path');
const { pool } = require('../src/config/database');
const env = require('../src/config/env');
const { normalizeRelativePath } = require('../src/utils/media');
const revisions = require('../src/models/pageRevisions.model');

const args = process.argv.slice(2);
const execute = args.includes('--execute');
const approved = args.includes('--approved');
const includeReview = args.includes('--include-review');
const all = args.includes('--all');
const requestedIds = args.filter((arg) => arg.startsWith('--page=')).map((arg) => Number(arg.slice(7))).filter(Number.isSafeInteger);
const output = path.join(
  __dirname,
  '..',
  'reports',
  requestedIds.length
    ? `wordpress-pages-migration-readiness-${requestedIds.join('-')}.json`
    : 'wordpress-pages-migration-readiness.json',
);

const supportedTypes = new Set(['hero-banner', 'about', 'rich-text', 'text-image', 'services-grid', 'what-we-do', 'why-choose-us', 'impact-statistics', 'gallery', 'donation-cta', 'contact', 'faq', 'button', 'spacer-divider']);
const widgetMap = {
  heading: 'rich-text', 'text-editor': 'rich-text', image: 'text-image', button: 'button',
  'icon-box': 'services-grid', 'elementskit-icon-box': 'services-grid', 'elementskit-image-box': 'services-grid',
  'icon-list': 'what-we-do', video: 'rich-text', counter: 'impact-statistics', 'elementskit-funfact': 'impact-statistics',
  'image-gallery': 'gallery', gallery: 'gallery', accordion: 'faq', toggle: 'faq', form: 'contact',
  'call-to-action': 'donation-cta', testimonial: 'why-choose-us', spacer: 'spacer-divider', divider: 'spacer-divider',
  'elementskit-breadcrumb': 'rich-text', 'elementskit-accordion': 'faq', 'image-box': 'services-grid',
  'elementskit-gallery': 'gallery', 'elementskit-video': 'rich-text', 'elementskit-testimonial': 'why-choose-us',
  rating: 'why-choose-us', 'elementskit-client-logo': 'gallery', 'text-path': 'rich-text', icon: 'button',
};

// These widgets are intentionally not mapped to a generic CMS section. They
// depend on data or behaviour owned by a separate application module, and a
// migration must remain review-gated until that module is available.
const dynamicWidgetDependencies = {
  shortcode: 'Donation form or other shortcode requires an independent module mapping',
  sidebar: 'WordPress sidebar requires an independent Website Management layout',
  'lenity-programmes-grid': 'Programme grid requires the independent Programmes data API',
  'elementskit-blog-posts': 'Blog listing requires the independent Blogs & Updates data API',
  'elementskit-content-ticker': 'Content ticker requires an independent content feed',
  'elementskit-client-logo': 'Client-logo carousel requires a reusable logo/media collection',
  rating: 'Rating display requires testimonial schema support',
  'text-path': 'Decorative SVG text-path requires a dedicated renderer',
};

const htmlText = (value) => typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';
const first = (source, ...keys) => keys.map((key) => source?.[key]).find((value) => value !== undefined && value !== null && value !== '');
const plainObject = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : null;

function imageReference(value, assets) {
  const image = plainObject(value) || (typeof value === 'string' ? { url: value } : null);
  if (!image) return value || null;
  const legacyId = Number(image.id || image.attachment_id || image.image_id) || null;
  const candidateUrl = image.url || image.src || '';
  let asset = legacyId ? assets.byLegacyId.get(legacyId) : null;
  if (!asset && candidateUrl) {
    try {
      const pathname = new URL(candidateUrl).pathname;
      const marker = '/wp-content/uploads/';
      if (pathname.includes(marker)) asset = assets.byPath.get(normalizeRelativePath(pathname.split(marker)[1]));
    } catch { /* non-URL values are retained below */ }
  }
  return {
    legacyAttachmentId: legacyId,
    mediaId: asset ? Number(asset.id) : null,
    // An unavailable legacy asset is kept for audit/manual recovery only. It
    // must never become a WordPress runtime image URL in the independent CMS.
    url: asset ? `${env.media.publicBaseUrl}/${asset.storage_path}` : null,
    originalUrl: candidateUrl || null,
    alt: image.alt || image.alt_text || '',
    unresolved: Boolean((legacyId || candidateUrl) && !asset),
  };
}

function widgetContent(widget, assets) {
  const settings = widget.settings || {};
  const isRichText = widget.widgetType === 'text-editor';
  const isElementsKitImageBox = widget.widgetType === 'elementskit-image-box' || widget.widgetType === 'image-box';
  const isGallery = ['image-gallery', 'gallery', 'elementskit-gallery', 'elementskit-client-logo'].includes(widget.widgetType);
  const title = isRichText ? '' : htmlText(isElementsKitImageBox ? settings.ekit_image_box_title_text : first(settings, 'title', 'heading', 'heading_title', 'title_text', 'text'));
  const description = isRichText
    ? htmlText(settings.editor)
    : htmlText(isElementsKitImageBox ? settings.ekit_image_box_description_text : first(settings, 'description', 'content', 'text', 'sub_title'));
  const image = imageReference(isElementsKitImageBox ? (settings.ekit_image_box_image || settings.image) : first(settings, 'image', 'background_image', 'thumbnail', 'icon_image'), assets);
  const link = plainObject(isElementsKitImageBox ? (settings.ekit_image_box_website_link || settings.link) : first(settings, 'link', 'button_link', 'url', 'image_link'));
  const items = isGallery ? (settings.wp_gallery || settings.gallery || settings.ekit_gallery || settings.client_logo_list || []) : (first(settings, 'icon_list', 'item_list', 'repeater', 'gallery', 'tabs', 'faq_list', 'accordion_list', 'ekit_accordion_items') || []);
  const normalizedItems = Array.isArray(items) ? items.map((item) => {
    const itemContent = first(item, 'acc_content', 'content', 'description', 'description_text', 'testimonial_content', 'text');
    return {
    title: htmlText(first(item, 'acc_title', 'title', 'title_text', 'text', 'heading', 'label', 'client_name', 'name')),
    description: htmlText(itemContent),
    richText: typeof itemContent === 'string' && /<[^>]+>/.test(itemContent) ? itemContent : null,
    designation: htmlText(first(item, 'client_designation', 'designation', 'subtitle', 'sub_title', 'position')),
    rating: first(item, 'rating', 'rating_scale', 'star_rating') || null,
    image: imageReference(isGallery ? (item.image || item.logo || item.client_logo || item) : first(item, 'image', 'icon_image', 'logo', 'client_logo'), assets),
    icon: first(item, 'selected_icon', 'icon') || null,
    url: plainObject(first(item, 'link', 'url'))?.url || null,
    };
  }) : items;
  return {
    heading: title,
    description,
    richText: typeof settings.editor === 'string' ? settings.editor : null,
    image,
    button: { label: isElementsKitImageBox ? settings.ekit_image_box_btn_text || '' : first(settings, 'button_text', 'text', 'title') || '', url: link?.url || null },
    videoUrl: first(settings, 'youtube_url', 'vimeo_url', 'video_url') || null,
    icon: first(settings, 'selected_icon', 'icon') || null,
    counter: first(settings, 'number', 'ending_number', 'counter_number') || null,
    rating: first(settings, 'rating_scale', 'rating') || null,
    items: normalizedItems,
  };
}

async function parseElementor(pageId, assets) {
  const [[source]] = await pool.execute("SELECT meta_value FROM wp_postmeta WHERE post_id=? AND meta_key='_elementor_data'", [pageId]);
  if (!source?.meta_value) return { widgets: [], unsupported: [], parseError: null };
  const widgets = []; const unsupported = []; const templates = new Set();
  const walk = async (nodes, parent = `page:${pageId}`) => {
    for (const node of nodes || []) {
      if (node.elType === 'widget') {
        if (node.widgetType === 'template' || node.widgetType === 'lenity-elementor-template') {
          const templateId = Number(node.settings?.template_id);
          if (templateId && !templates.has(templateId)) {
            templates.add(templateId);
            const [[template]] = await pool.execute("SELECT meta_value FROM wp_postmeta WHERE post_id=? AND meta_key='_elementor_data'", [templateId]);
            if (template?.meta_value) { try { await walk(JSON.parse(template.meta_value), `template:${templateId}`); } catch { unsupported.push({ id: node.id, type: 'template', reason: 'template JSON is invalid' }); } }
          }
        } else {
          const sectionType = widgetMap[node.widgetType];
          if (!sectionType) unsupported.push({ id: node.id, type: node.widgetType, parent, reason: 'widget type is not mapped' });
          else widgets.push({ id: node.id, parent, source: node.widgetType, type: sectionType, content: widgetContent(node, assets), style: { elementor: node.settings || {} }, advanced: { elementor: node.settings?._elementor_custom_css ? { customCss: node.settings._elementor_custom_css } : {} } });
        }
      }
      await walk(node.elements, node.id || parent);
    }
  };
  try { await walk(JSON.parse(source.meta_value)); return { widgets, unsupported, parseError: null }; }
  catch (error) { return { widgets, unsupported, parseError: error.message }; }
}

function logicalSections(widgets) {
  const groups = new Map();
  for (const widget of widgets) { const list = groups.get(widget.parent) || []; list.push(widget); groups.set(widget.parent, list); }
  return [...groups.values()].map((list, index) => ({
    sectionOrder: index + 1,
    sectionType: list.find((widget) => widget.type !== 'rich-text')?.type || 'rich-text',
    sourceWidgetIds: list.map((widget) => widget.id),
    content: { widgets: list, sourceWidgetIds: list.map((widget) => widget.id), importSource: 'wordpress-elementor' },
    style: { elementorParent: list[0].parent },
    advanced: { importDraft: true },
  })).filter((section) => supportedTypes.has(section.sectionType));
}

function collectUnresolvedMedia(value, found = [], seen = new Set()) {
  if (!value || typeof value !== 'object') return found;
  if (seen.has(value)) return found;
  seen.add(value);
  if (value.unresolved === true) {
    found.push({
      legacyAttachmentId: value.legacyAttachmentId || null,
      originalUrl: value.originalUrl || value.url || null,
      alt: value.alt || '',
    });
  }
  for (const child of Array.isArray(value) ? value : Object.values(value)) {
    collectUnresolvedMedia(child, found, seen);
  }
  return found;
}

function dependencySummary(unsupported) {
  return [...new Map(
    unsupported
      .filter((widget) => dynamicWidgetDependencies[widget.type])
      .map((widget) => [widget.type, {
        type: widget.type,
        widgetIds: [],
        reason: dynamicWidgetDependencies[widget.type],
      }]),
  ).values()].map((dependency) => ({
    ...dependency,
    widgetIds: unsupported
      .filter((widget) => widget.type === dependency.type)
      .map((widget) => widget.id),
  }));
}

function writeHumanReadableReport(report) {
  const lines = [
    '# WordPress page migration readiness',
    '',
    `Generated: ${report.generatedAt}`,
    `Mode: ${report.dryRun ? 'dry run — no database writes' : 'write mode'}`,
    '',
    '| Legacy ID | Page | Slug | Readiness | Logical sections | Mapped widgets | Review requirements |',
    '| ---: | --- | --- | --- | ---: | ---: | --- |',
  ];
  for (const page of report.pages) {
    const requirements = [
      ...page.reasons,
      ...page.dynamicDependencies.map((dependency) => dependency.type),
      page.unresolvedMedia.length ? `${page.unresolvedMedia.length} unresolved media reference(s)` : '',
      page.elementor.unsupported.length ? `${page.elementor.unsupported.length} unmapped widget(s)` : '',
    ].filter(Boolean).join('; ') || 'None';
    lines.push(`| ${page.legacyPageId} | ${String(page.title).replaceAll('|', '\\|')} | ${page.slug || '—'} | ${page.readiness} | ${page.elementor.sections} | ${page.elementor.widgets} | ${requirements.replaceAll('|', '\\|')} |`);
  }
  fs.writeFileSync(path.join(path.dirname(output), 'wordpress-pages-migration-readiness.md'), `${lines.join('\n')}\n`);
}

async function pageRows() {
  const [rows] = await pool.execute(`SELECT p.ID,p.post_title,p.post_name,p.post_status,p.post_content,p.post_excerpt,p.post_date,p.post_modified,
    ed.meta_value elementor_data,d.id cms_document_id,d.version cms_version,d.status cms_status,
    (SELECT COUNT(*) FROM admin_page_sections s WHERE s.document_id=d.id) cms_sections
    FROM wp_posts p LEFT JOIN wp_postmeta ed ON ed.post_id=p.ID AND ed.meta_key='_elementor_data'
    LEFT JOIN admin_page_documents d ON d.legacy_wp_page_id=p.ID
    WHERE p.post_type='page' AND p.post_status NOT IN ('trash','auto-draft') ORDER BY p.ID`);
  return rows;
}

async function run() {
  if (execute && !approved) throw Error('Write mode requires both --execute and --approved.');
  const [assets] = await pool.execute('SELECT id,legacy_wp_attachment_id,storage_path FROM cms_media_assets WHERE is_trashed=0');
  const [sourceMappings] = await pool.execute(`SELECT source_entity_id,target_record_id FROM cms_migration_sources
    WHERE source_system='wordpress' AND source_entity_type='attachment' AND target_table_name='cms_media_assets'`);
  const media = { byLegacyId: new Map(), byPath: new Map() };
  for (const asset of assets) { if (asset.legacy_wp_attachment_id) media.byLegacyId.set(Number(asset.legacy_wp_attachment_id), asset); media.byPath.set(normalizeRelativePath(asset.storage_path), asset); }
  for (const mapping of sourceMappings) {
    const asset = assets.find((item) => Number(item.id) === Number(mapping.target_record_id));
    if (asset) media.byLegacyId.set(Number(mapping.source_entity_id), asset);
  }
  const pages = await pageRows();
  const selected = requestedIds.length ? pages.filter((page) => requestedIds.includes(Number(page.ID))) : all ? pages : pages.filter((page) => !page.cms_document_id);
  const report = { generatedAt: new Date().toISOString(), dryRun: !execute, totalLegacyPages: pages.length, existingCmsDocuments: pages.filter((page) => page.cms_document_id).length, selectedPages: selected.length, pages: [], summary: { ready: 0, blocked: 0, protectedExisting: 0, unsupportedWidgets: 0, unresolvedImages: 0 } };
  for (const page of selected) {
    const reasons = [];
    if (page.cms_document_id) reasons.push('CMS document already exists: protected from overwrite');
    if (!String(page.post_name || '').trim()) reasons.push('Empty slug');
    if (/^elementor\s*#/i.test(String(page.post_title || ''))) reasons.push('Elementor-generated page title requires review');
    const parsed = await parseElementor(page.ID, media);
    let sections = logicalSections(parsed.widgets);
    const fallbackContent = htmlText(page.post_content || page.post_excerpt);
    if (!sections.length && fallbackContent) {
      sections = [{
        sectionOrder: 1,
        sectionType: 'rich-text',
        sourceWidgetIds: [`wordpress-content-${page.ID}`],
        content: {
          widgets: [{
            id: `wordpress-content-${page.ID}`,
            parent: `page:${page.ID}`,
            source: 'wordpress-post-content',
            type: 'rich-text',
            content: { heading: '', description: fallbackContent, richText: page.post_content || page.post_excerpt || '' },
            style: {}, advanced: {},
          }],
          sourceWidgetIds: [`wordpress-content-${page.ID}`],
          importSource: 'wordpress-post-content',
        },
        style: {}, advanced: { importDraft: true },
      }];
    }
    if (!sections.length && !fallbackContent) reasons.push('No mapped Elementor sections or usable WordPress content');
    const unresolvedMedia = collectUnresolvedMedia(sections);
    const unresolvedImages = unresolvedMedia.length;
    const seoRows = await pool.execute("SELECT meta_key,meta_value FROM wp_postmeta WHERE post_id=? AND meta_key LIKE '_yoast_wpseo_%'", [page.ID]).then(([rows]) => Object.fromEntries(rows.map((row) => [row.meta_key, row.meta_value])));
    const seoTitle = seoRows._yoast_wpseo_title || null;
    const metaDescription = seoRows._yoast_wpseo_metadesc || null;
    if (sections[0] && Object.keys(seoRows).length) {
      sections[0].advanced = {
        ...sections[0].advanced,
        migration: { wordpressSeo: seoRows, legacyPageId: Number(page.ID) },
      };
    }
    const dynamicDependencies = dependencySummary(parsed.unsupported);
    const readiness = page.cms_document_id ? 'protected-existing' : reasons.length ? 'blocked-review' : parsed.unsupported.length || unresolvedImages ? 'ready-with-review' : 'ready';
    report.summary[readiness === 'protected-existing' ? 'protectedExisting' : readiness === 'blocked-review' ? 'blocked' : 'ready'] += 1;
    report.summary.unsupportedWidgets += parsed.unsupported.length; report.summary.unresolvedImages += unresolvedImages;
    report.pages.push({ legacyPageId: page.ID, title: page.post_title, slug: page.post_name, wordpressStatus: page.post_status, createdAt: page.post_date, modifiedAt: page.post_modified, cmsDocumentId: page.cms_document_id || null, cmsSections: Number(page.cms_sections || 0), readiness, reasons, dynamicDependencies, elementor: { bytes: String(page.elementor_data || '').length, widgets: parsed.widgets.length, sections: sections.length, unsupported: parsed.unsupported, parseError: parsed.parseError }, description: htmlText(page.post_excerpt) || fallbackContent.slice(0, 500), seo: seoRows, seoTitle, metaDescription, sections, unresolvedImages, unresolvedMedia });
  }
  fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2)); writeHumanReadableReport(report);
  if (execute) {
    const connection = await pool.getConnection();
    try { await connection.beginTransaction(); for (const item of report.pages.filter((page) => page.readiness === 'ready' || (includeReview && page.readiness === 'ready-with-review'))) { const [[existing]] = await connection.execute('SELECT id FROM admin_page_documents WHERE legacy_wp_page_id=? FOR UPDATE', [item.legacyPageId]); if (existing) continue; await connection.execute('INSERT INTO admin_page_documents(legacy_wp_page_id,title,slug,description,seo_title,meta_description,status) VALUES(?,?,?,?,?,?,\'draft\')', [item.legacyPageId, item.title, item.slug, item.description || null, item.seoTitle, item.metaDescription]); const [[document]] = await connection.execute('SELECT id FROM admin_page_documents WHERE legacy_wp_page_id=?', [item.legacyPageId]); for (const section of item.sections) await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,content,style,advanced) VALUES(?,?,?,?,?,?)', [document.id, section.sectionType, section.sectionOrder, JSON.stringify(section.content), JSON.stringify(section.style), JSON.stringify(section.advanced)]); await revisions.readSnapshot(connection, document.id, null, `Initial draft migrated from WordPress page ${item.legacyPageId}`); }
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }
  console.log(JSON.stringify({ report: path.relative(path.join(__dirname, '..'), output), ...report.summary, includeReview, dryRun: !execute }, null, 2));
}
run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
