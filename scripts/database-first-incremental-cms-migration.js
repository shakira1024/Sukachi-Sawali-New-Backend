/*
 * Offline, database-first CMS migration. It never reads WordPress upload folders,
 * writes WordPress tables, registers media, or changes application configuration.
 *
 * Dry run: node scripts/database-first-incremental-cms-migration.js --dry-run
 * Execute: node scripts/database-first-incremental-cms-migration.js --execute --approved
 */
const crypto = require('crypto');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

dotenv.config();

const OLD_DB = 'sukachis_sawaliwelfare';
const TARGET_DB = 'sukachis_sawaliwelfare_latest';
const args = new Set(process.argv.slice(2));
const execute = args.has('--execute');
const approved = args.has('--approved');
const refreshMedia = args.has('--refresh-media');
if (execute && !approved) throw Error('Write mode requires --execute --approved.');

const dbOptions = { host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, password: process.env.DB_PASSWORD || '', multipleStatements: false };
const supported = new Set(['hero-banner', 'about', 'rich-text', 'text-image', 'services-grid', 'what-we-do', 'why-choose-us', 'impact-statistics', 'gallery', 'donation-cta', 'contact', 'faq', 'button', 'spacer-divider']);
const widgetMap = {
  heading: 'rich-text', 'text-editor': 'rich-text', image: 'text-image', button: 'button',
  'icon-box': 'services-grid', 'elementskit-icon-box': 'services-grid', 'elementskit-image-box': 'services-grid',
  'icon-list': 'what-we-do', video: 'rich-text', counter: 'impact-statistics', 'elementskit-funfact': 'impact-statistics',
  'image-gallery': 'gallery', gallery: 'gallery', accordion: 'faq', toggle: 'faq', form: 'contact',
  'call-to-action': 'donation-cta', testimonial: 'why-choose-us', spacer: 'spacer-divider', divider: 'spacer-divider',
  'elementskit-accordion': 'faq', 'elementskit-gallery': 'gallery', 'image-box': 'services-grid',
};
const plain = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : null;
const text = (value) => typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';
const first = (source, keys) => keys.map((key) => source?.[key]).find((value) => value !== undefined && value !== null && value !== '');
const hash = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const normalize = (value) => String(value || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();

function wpRelative(value) {
  if (typeof value !== 'string') return null;
  try {
    const pathname = new URL(value).pathname;
    const marker = '/wp-content/uploads/';
    const index = pathname.indexOf(marker);
    return index < 0 ? null : normalize(decodeURIComponent(pathname.slice(index + marker.length)));
  } catch { return null; }
}

function mediaRef(value, assets) {
  const image = plain(value) || (typeof value === 'string' ? { url: value } : null);
  if (!image) return null;
  const legacyAttachmentId = Number(image.id || image.attachment_id || image.image_id) || null;
  const originalUrl = image.url || image.src || null;
  const asset = (legacyAttachmentId && assets.byId.get(legacyAttachmentId)) || assets.byPath.get(wpRelative(originalUrl));
  return {
    legacyAttachmentId,
    mediaId: asset ? Number(asset.id) : null,
    url: asset ? `/uploads/${asset.storage_path}` : null,
    originalUrl,
    alt: image.alt || image.alt_text || '',
    unresolved: Boolean((legacyAttachmentId || originalUrl) && !asset),
  };
}

function cleanValue(value, assets) {
  if (Array.isArray(value)) return value.map((item) => cleanValue(item, assets));
  if (!plain(value)) {
    if (typeof value !== 'string') return value;
    const asset = assets.byPath.get(wpRelative(value));
    return wpRelative(value) ? (asset ? `/uploads/${asset.storage_path}` : null) : value;
  }
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cleanValue(child, assets)]));
}

function widget(node, assets) {
  const settings = node.settings || {};
  const source = node.widgetType;
  const imageBox = source === 'elementskit-image-box' || source === 'image-box';
  const gallery = ['image-gallery', 'gallery', 'elementskit-gallery'].includes(source);
  const detail = source === 'text-editor' ? settings.editor : imageBox ? settings.ekit_image_box_description_text : first(settings, ['description', 'description_text', 'content', 'text', 'sub_title']);
  const rawItems = gallery ? (settings.wp_gallery || settings.gallery || settings.ekit_gallery || []) : (first(settings, ['ekit_accordion_items', 'accordion_list', 'faq_list', 'icon_list', 'item_list', 'repeater']) || []);
  return {
    id: node.id, parent: null, source, type: widgetMap[source],
    content: {
      heading: text(imageBox ? settings.ekit_image_box_title_text : first(settings, ['title', 'heading', 'heading_title', 'title_text', 'text'])),
      description: text(detail), richText: typeof detail === 'string' && /<[^>]+>/.test(detail) ? detail : null,
      image: mediaRef(imageBox ? (settings.ekit_image_box_image || settings.image) : first(settings, ['image', 'background_image', 'thumbnail', 'icon_image']), assets),
      button: { label: imageBox ? settings.ekit_image_box_btn_text || '' : first(settings, ['button_text', 'text']) || '', url: settings.link?.url || settings.button_link?.url || null },
      videoUrl: first(settings, ['youtube_url', 'vimeo_url', 'video_url']) || null,
      items: Array.isArray(rawItems) ? rawItems.map((item) => ({
        title: text(first(item, ['acc_title', 'title', 'title_text', 'heading', 'label', 'text'])),
        description: text(first(item, ['acc_content', 'content', 'description', 'description_text', 'text'])),
        image: mediaRef(gallery ? (item.image || item.logo || item) : first(item, ['image', 'icon_image']), assets),
      })) : [],
    },
    style: { elementor: cleanValue(settings, assets) }, advanced: { importSource: 'wordpress-elementor' },
  };
}

function unresolved(value, found = []) {
  if (!value || typeof value !== 'object') return found;
  if (value.unresolved) found.push({ legacyAttachmentId: value.legacyAttachmentId || null, originalUrl: value.originalUrl || null });
  for (const child of Array.isArray(value) ? value : Object.values(value)) unresolved(child, found);
  return found;
}

function buildSections(elementor, page, assets) {
  const widgets = []; const unsupported = [];
  const walk = (nodes, parent) => {
    for (const node of nodes || []) {
      if (node.elType === 'widget') {
        if (!widgetMap[node.widgetType]) unsupported.push({ id: node.id, type: node.widgetType });
        else { const item = widget(node, assets); item.parent = parent; widgets.push(item); }
      }
      walk(node.elements, node.id || parent);
    }
  };
  if (elementor) { try { walk(JSON.parse(elementor), `page:${page.ID}`); } catch (error) { return { sections: [], unsupported, parseError: error.message, unresolved: [] }; } }
  const groups = new Map();
  for (const item of widgets) { const list = groups.get(item.parent) || []; list.push(item); groups.set(item.parent, list); }
  let sections = [...groups.values()].map((items, index) => ({
    section_type: items.find((item) => item.type !== 'rich-text')?.type || 'rich-text', section_order: index + 1,
    content: { widgets: items, sourceWidgetIds: items.map((item) => item.id), importSource: 'wordpress-elementor' },
    style: { elementorParent: items[0].parent }, advanced: { importDraft: true },
  })).filter((section) => supported.has(section.section_type));
  if (!sections.length && text(page.post_content || page.post_excerpt)) sections = [{ section_type: 'rich-text', section_order: 1, content: { widgets: [{ id: `wordpress-content-${page.ID}`, parent: `page:${page.ID}`, source: 'wordpress-post-content', type: 'rich-text', content: { heading: '', description: text(page.post_content || page.post_excerpt), richText: page.post_content || page.post_excerpt }, style: {}, advanced: {} }], importSource: 'wordpress-post-content' }, style: {}, advanced: { importDraft: true } }];
  return { sections, unsupported, parseError: null, unresolved: unresolved(sections) };
}

async function snapshot(connection, documentId, type, proposed, description) {
  const [[document]] = await connection.execute('SELECT id,legacy_wp_page_id,title,slug,description,seo_title,meta_description,featured_media_id,is_trashed,status,published_at,published_by,version FROM admin_page_documents WHERE id=? FOR UPDATE', [documentId]);
  const [current] = await connection.execute('SELECT section_type,section_order,is_active,content,style,advanced,version,created_by,updated_by,created_at,updated_at FROM admin_page_sections WHERE document_id=? ORDER BY section_order FOR UPDATE', [documentId]);
  const snapshot = proposed || { description, document, sections: current.map((row) => ({ ...row, content: JSON.parse(row.content), style: JSON.parse(row.style), advanced: JSON.parse(row.advanced) })) };
  await connection.execute('INSERT INTO admin_page_revisions(document_id,revision_type,snapshot,created_by) VALUES(?,?,?,NULL)', [documentId, type, JSON.stringify(snapshot)]);
}

async function upsertProvenance(connection, page, documentId, sourceHash) {
  await connection.execute(`INSERT INTO cms_migration_sources(source_system,source_entity_type,source_entity_id,source_checksum_sha256,target_table_name,target_record_id,metadata,source_updated_at)
    VALUES('wordpress','page',?,?, 'admin_page_documents', ?, ?, ?)
    ON DUPLICATE KEY UPDATE source_checksum_sha256=VALUES(source_checksum_sha256),target_record_id=VALUES(target_record_id),metadata=VALUES(metadata),source_updated_at=VALUES(source_updated_at),migrated_at=CURRENT_TIMESTAMP`, [String(page.ID), sourceHash, documentId, JSON.stringify({ mode: 'database-first-draft', sourceStatus: page.post_status }), page.post_modified]);
}

async function canRefreshDraft(connection, documentId) {
  const [sections] = await connection.execute('SELECT advanced FROM admin_page_sections WHERE document_id=? ORDER BY section_order', [documentId]);
  return !sections.length || sections.every((section) => { try { return JSON.parse(section.advanced || '{}').importDraft === true; } catch { return false; } });
}

async function draftMatchesImportedSource(connection, page, source, parsed) {
  const [[document]] = await connection.execute('SELECT title,slug,description,seo_title,meta_description FROM admin_page_documents WHERE id=?', [page.document_id]);
  if (!document || [document.title, document.slug, document.description, document.seo_title, document.meta_description].some((value, index) => String(value || '') !== String([source.title, source.slug, source.description, source.seoTitle, source.metaDescription][index] || ''))) return false;
  const [sections] = await connection.execute('SELECT section_type,content,style,advanced FROM admin_page_sections WHERE document_id=? ORDER BY section_order', [page.document_id]);
  return sections.length === parsed.sections.length && sections.every((section, index) => section.section_type === parsed.sections[index].section_type && section.content === JSON.stringify(parsed.sections[index].content) && section.style === JSON.stringify(parsed.sections[index].style) && section.advanced === JSON.stringify(parsed.sections[index].advanced));
}

async function hasMatchingProposal(connection, documentId, proposed) {
  const [[revision]] = await connection.execute("SELECT snapshot FROM admin_page_revisions WHERE document_id=? AND revision_type='draft' ORDER BY id DESC LIMIT 1", [documentId]);
  if (!revision) return false;
  try { const snapshot = JSON.parse(revision.snapshot); return snapshot?.migration?.sourceHash === proposed.migration.sourceHash && JSON.stringify(snapshot.sections) === JSON.stringify(proposed.sections); } catch { return false; }
}

async function refreshOwnedDraft(connection, page, source, parsed, sourceHash) {
  const [[locked]] = await connection.execute('SELECT version,status FROM admin_page_documents WHERE id=? FOR UPDATE', [page.document_id]);
  if (!locked || Number(locked.version) !== Number(page.document_version) || locked.status !== 'draft') throw Error('version/status conflict');
  const [current] = await connection.execute('SELECT id,section_order FROM admin_page_sections WHERE document_id=? ORDER BY section_order FOR UPDATE', [page.document_id]);
  if (current.length && current.length !== parsed.sections.length) throw Error('section count conflict');
  await snapshot(connection, page.document_id, 'draft', null, 'Before refreshing local media references');
  await connection.execute('UPDATE admin_page_documents SET title=?,slug=?,description=?,seo_title=?,meta_description=?,version=version+1 WHERE id=?', [source.title, source.slug, source.description, source.seoTitle, source.metaDescription, page.document_id]);
  if (!current.length) {
    for (const section of parsed.sections) await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,is_active,content,style,advanced) VALUES(?,?,?,?,?,?,?)', [page.document_id, section.section_type, section.section_order, 1, JSON.stringify(section.content), JSON.stringify(section.style), JSON.stringify(section.advanced)]);
  } else {
    for (let index = 0; index < current.length; index += 1) { const section = parsed.sections[index]; await connection.execute('UPDATE admin_page_sections SET section_type=?,is_active=1,content=?,style=?,advanced=?,updated_at=CURRENT_TIMESTAMP WHERE id=?', [section.section_type, JSON.stringify(section.content), JSON.stringify(section.style), JSON.stringify(section.advanced), current[index].id]); }
  }
  await upsertProvenance(connection, page, page.document_id, sourceHash);
}

async function main() {
  const pool = mysql.createPool({ ...dbOptions, database: TARGET_DB, connectionLimit: 3 });
  const old = await mysql.createConnection({ ...dbOptions, database: OLD_DB });
  try {
    const [assets] = await pool.execute('SELECT id,legacy_wp_attachment_id,storage_path FROM cms_media_assets WHERE is_trashed=0');
    const [sourceRows] = await pool.execute("SELECT source_entity_id,source_checksum_sha256 FROM cms_migration_sources WHERE source_system='wordpress' AND source_entity_type='page' AND target_table_name='admin_page_documents'");
    const migratedSourceHashes = new Map(sourceRows.map((row) => [String(row.source_entity_id), row.source_checksum_sha256]));
    const media = { byId: new Map(), byPath: new Map() };
    for (const asset of assets) { if (asset.legacy_wp_attachment_id) media.byId.set(Number(asset.legacy_wp_attachment_id), asset); media.byPath.set(normalize(asset.storage_path), asset); }
    const [rows] = await pool.execute(`SELECT p.ID,p.post_title,p.post_name,p.post_status,p.post_content,p.post_excerpt,p.post_modified,e.meta_value elementor,st.meta_value seo_title,sd.meta_value meta_description,d.id document_id,d.status document_status,d.version document_version,d.is_trashed
      FROM wp_posts p LEFT JOIN wp_postmeta e ON e.post_id=p.ID AND e.meta_key='_elementor_data'
      LEFT JOIN wp_postmeta st ON st.post_id=p.ID AND st.meta_key='_yoast_wpseo_title'
      LEFT JOIN wp_postmeta sd ON sd.post_id=p.ID AND sd.meta_key='_yoast_wpseo_metadesc'
      LEFT JOIN admin_page_documents d ON d.legacy_wp_page_id=p.ID
      WHERE p.post_type='page' AND p.post_status NOT IN ('trash','auto-draft') ORDER BY p.ID`);
    const [oldRows] = await old.execute("SELECT ID,post_title,post_name,post_content,post_excerpt,post_modified FROM wp_posts WHERE post_type='page'");
    const before = new Map(oldRows.map((row) => [Number(row.ID), row]));
    const report = { target: TARGET_DB, dryRun: !execute, updatedDocuments: [], createdDocuments: [], createdSections: [], updatedSections: [], proposedDraftSnapshots: [], skipped: [], blocked: [], pendingMedia: [] };
    for (const page of rows) {
      const previous = before.get(Number(page.ID));
      if (!previous) continue;
      const actual = ![page.post_title, page.post_name, page.post_content, page.post_excerpt].every((value, index) => value === [previous.post_title, previous.post_name, previous.post_content, previous.post_excerpt][index]);
      if (!actual) { if (String(page.post_modified) !== String(previous.post_modified)) report.skipped.push({ pageId: page.ID, reason: 'timestamp-only source change' }); continue; }
      const parsed = buildSections(page.elementor, page, media);
      const source = { id: page.ID, title: page.post_title, slug: page.post_name, description: text(page.post_excerpt) || text(page.post_content).slice(0, 500), seoTitle: page.seo_title || null, metaDescription: page.meta_description || null, modified: page.post_modified, elementor: page.elementor || '' };
      const sourceHash = hash(source);
      if (migratedSourceHashes.get(String(page.ID)) === sourceHash && !refreshMedia) { report.skipped.push({ pageId: page.ID, reason: 'source fingerprint already migrated' }); continue; }
      if (!parsed.sections.length || parsed.parseError) { report.blocked.push({ pageId: page.ID, reason: parsed.parseError || 'no renderable independent CMS sections' }); continue; }
      // Unsupported widgets and unavailable media do not stop text/SEO and mapped
      // section migration. They are retained only as pending source metadata; an
      // unresolved image has a null CMS URL and can therefore never become a
      // WordPress runtime dependency or a broken published image.
      if (parsed.unsupported.length) report.blocked.push({ pageId: page.ID, reason: 'partial migration: unsupported widgets omitted from CMS sections', unsupported: parsed.unsupported });
      if (parsed.unresolved.length) report.pendingMedia.push({ pageId: page.ID, references: parsed.unresolved });
      const proposed = { description: 'Pending database-first migration review', migration: { sourcePageId: Number(page.ID), sourceHash, sourceModifiedAt: page.post_modified }, document: { id: page.document_id || null, legacy_wp_page_id: Number(page.ID), title: source.title, slug: source.slug, description: source.description, seo_title: source.seoTitle, meta_description: source.metaDescription, status: 'draft' }, sections: parsed.sections.map((section) => ({ ...section, is_active: 1, content: section.content, style: section.style, advanced: section.advanced })) };
      if (!page.document_id) {
        if (!execute) { report.createdDocuments.push({ pageId: page.ID, title: page.post_title, sections: parsed.sections.length, action: 'insert draft document and sections' }); continue; }
        const connection = await pool.getConnection();
        try { await connection.beginTransaction(); const [insert] = await connection.execute('INSERT INTO admin_page_documents(legacy_wp_page_id,title,slug,description,seo_title,meta_description,status) VALUES(?,?,?,?,?,?,\'draft\')', [page.ID, source.title, source.slug, source.description, source.seoTitle, source.metaDescription]);
          for (const section of parsed.sections) { const [sectionInsert] = await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,is_active,content,style,advanced) VALUES(?,?,?,?,?,?,?)', [insert.insertId, section.section_type, section.section_order, 1, JSON.stringify(section.content), JSON.stringify(section.style), JSON.stringify(section.advanced)]); report.createdSections.push({ pageId: page.ID, documentId: insert.insertId, sectionId: sectionInsert.insertId }); }
          await upsertProvenance(connection, page, insert.insertId, sourceHash); await connection.commit(); report.createdDocuments.push({ pageId: page.ID, documentId: insert.insertId, sections: parsed.sections.length });
        } catch (error) { await connection.rollback(); report.blocked.push({ pageId: page.ID, reason: `transaction rolled back: ${error.message}` }); } finally { connection.release(); }
        continue;
      }
      if (refreshMedia && page.document_status === 'draft') {
        const check = await pool.getConnection(); let owned = false;
        let matches = false;
        try { owned = await canRefreshDraft(check, page.document_id); if (owned) matches = await draftMatchesImportedSource(check, page, source, parsed); } finally { check.release(); }
        if (matches) { report.skipped.push({ pageId: page.ID, reason: 'local media references already refreshed' }); continue; }
        if (owned) {
          if (!execute) { report.updatedDocuments.push({ pageId: page.ID, documentId: page.document_id, sections: parsed.sections.length, action: 'refresh import-owned draft media references' }); continue; }
          const connection = await pool.getConnection();
          try { await connection.beginTransaction(); await refreshOwnedDraft(connection, page, source, parsed, sourceHash); await connection.commit(); report.updatedDocuments.push({ pageId: page.ID, documentId: page.document_id, sections: parsed.sections.length, action: 'refreshed import-owned draft media references' }); }
          catch (error) { await connection.rollback(); report.blocked.push({ pageId: page.ID, reason: `transaction rolled back: ${error.message}` }); }
          finally { connection.release(); }
          continue;
        }
      }
      if (Number(page.document_id) === 64 && page.document_status === 'draft') {
        if (!execute) { report.updatedDocuments.push({ pageId: page.ID, documentId: page.document_id, sections: parsed.sections.length, action: 'snapshot then populate empty existing draft' }); continue; }
        const connection = await pool.getConnection();
        try { await connection.beginTransaction(); const [[locked]] = await connection.execute('SELECT version,status FROM admin_page_documents WHERE id=? FOR UPDATE', [page.document_id]); if (Number(locked.version) !== Number(page.document_version) || locked.status !== 'draft') throw Error('version/status conflict'); const [[count]] = await connection.execute('SELECT COUNT(*) n FROM admin_page_sections WHERE document_id=? FOR UPDATE', [page.document_id]); if (Number(count.n)) throw Error('manual section protection'); await snapshot(connection, page.document_id, 'draft', null, 'Before applying approved database-first draft migration'); await connection.execute('UPDATE admin_page_documents SET title=?,slug=?,description=?,seo_title=?,meta_description=?,version=version+1 WHERE id=?', [source.title, source.slug, source.description, source.seoTitle, source.metaDescription, page.document_id]);
          for (const section of parsed.sections) { const [sectionInsert] = await connection.execute('INSERT INTO admin_page_sections(document_id,section_type,section_order,is_active,content,style,advanced) VALUES(?,?,?,?,?,?,?)', [page.document_id, section.section_type, section.section_order, 1, JSON.stringify(section.content), JSON.stringify(section.style), JSON.stringify(section.advanced)]); report.createdSections.push({ pageId: page.ID, documentId: page.document_id, sectionId: sectionInsert.insertId }); }
          await upsertProvenance(connection, page, page.document_id, sourceHash); await connection.commit(); report.updatedDocuments.push({ pageId: page.ID, documentId: page.document_id, sections: parsed.sections.length });
        } catch (error) { await connection.rollback(); report.blocked.push({ pageId: page.ID, reason: `transaction rolled back: ${error.message}` }); } finally { connection.release(); }
        continue;
      }
      if (refreshMedia) {
        const check = await pool.getConnection(); let matches = false;
        try { matches = await hasMatchingProposal(check, page.document_id, proposed); } finally { check.release(); }
        if (matches) { report.skipped.push({ pageId: page.ID, reason: 'matching media-aware draft proposal already exists' }); continue; }
      }
      if (!execute) { report.proposedDraftSnapshots.push({ pageId: page.ID, documentId: page.document_id, sections: parsed.sections.length, action: 'insert pending draft snapshot only' }); continue; }
      const connection = await pool.getConnection();
      try { await connection.beginTransaction(); const [[locked]] = await connection.execute('SELECT version,status FROM admin_page_documents WHERE id=? FOR UPDATE', [page.document_id]); if (Number(locked.version) !== Number(page.document_version) || locked.status !== page.document_status) throw Error('version/status conflict'); await snapshot(connection, page.document_id, 'draft', proposed, 'Pending database-first migration review'); await upsertProvenance(connection, page, page.document_id, sourceHash); await connection.commit(); report.proposedDraftSnapshots.push({ pageId: page.ID, documentId: page.document_id, sections: parsed.sections.length });
      } catch (error) { await connection.rollback(); report.blocked.push({ pageId: page.ID, reason: `transaction rolled back: ${error.message}` }); } finally { connection.release(); }
    }
    console.log(JSON.stringify(report, null, 2));
  } finally { await old.end(); await pool.end(); }
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
