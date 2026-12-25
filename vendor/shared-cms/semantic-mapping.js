'use strict';

const { record, text } = require('./media');

/**
 * Sidecar semantics for legacy documents. It does not persist or mutate CMS
 * JSON. New documents can eventually store this same shape in content, while
 * migrated documents remain backward compatible through verified references.
 */
const DIWALI_EVENT_MAPPING = Object.freeze({
  key: 'diwali-event', documentId: 63,
  sections: [
    { role: 'hero', displayName: 'Hero Banner & Donation CTA', sectionId: 198, layout: 'hero-banner', presentationDefaults: { eyebrowVisible: false, backgroundPosition: 'center', widgetStyles: { '11e6ef51': { wrapper: { fontFamily: 'Onest, Arial, sans-serif', fontSize: 'clamp(2.8rem, 5vw, 4.4rem)', fontWeight: '700', lineHeight: '1.05', textAlign: 'center' } }, '6c65242': { wrapper: { margin: '2rem 0 0', borderRadius: '999px' } } } }, widgetRoles: [{ role: 'title', source: 'heading' }, { role: 'primary-cta', source: 'button' }] },
    // Compatibility defaults are consumed only while the approved draft JSON
    // lacks optional presentation.layout fields. They are not renderer rules.
    { role: 'intro', displayName: 'Event Introduction', sectionId: 199, layout: 'text-image', presentationDefaults: { layout: { mode: 'stacked', imagePosition: 'before', imageMaxWidth: '78rem', imageAspectRatio: '16 / 8', imageObjectFit: 'cover', imageObjectPosition: 'center', contentMaxWidth: '78rem', contentAlignment: 'center' } }, widgetRoles: [{ role: 'intro-image', source: 'image' }, { role: 'intro-copy', source: 'text-editor' }] },
    { role: 'event-description', displayName: 'Event Description & Donation Card', sectionId: 200, layout: 'copy-with-donation-card', widgetRoles: [{ role: 'description', source: 'text-editor' }] },
    { role: 'making-a-difference', displayName: 'Making The Difference', sectionId: 201, layout: 'heading', widgetRoles: [{ role: 'heading', source: 'heading' }] },
    { role: 'narrative-gallery', displayName: 'Narrative Content & Gallery', sectionId: 202, layout: 'narrative-gallery', presentationDefaults: { composition: { deferredWidgetIds: ['3306de6'], inlineChildrenAfterWidgetId: 'f9da534' }, widgetStyles: { '3b9e70d': { wrapper: { backgroundColor: '#00ACFF', textAlign: 'center' }, richText: { color: '#D7EAB1', textAlign: 'center', fontWeight: '600' }, list: { styleType: 'none', paddingLeft: '1.2rem', margin: '.05rem 0 .45rem', itemGap: '0', lineHeight: '1.08' }, table: { borderVisible: false, cellPadding: '.08rem .25rem', fontSize: '.82rem', lineHeight: '1.02', textAlign: 'center', verticalAlign: 'top' } }, '3306de6': { gallery: { columns: 3, gap: '30px', borderRadius: '20px' } } } }, widgetRoles: [{ role: 'narrative-copy', source: 'text-editor', multiple: true }, { role: 'gallery', source: 'image-gallery' }] },
    { role: 'poster-images', displayName: 'Poster Images', sectionId: 203, parentRole: 'narrative-gallery', renderStandalone: false, layout: 'poster-row', presentationDefaults: { composition: { inlineWithParent: true } }, widgetRoles: [{ role: 'poster', source: 'image', multiple: true }] },
    { role: 'transparency-promise', displayName: 'Transparency Promise', sectionId: 204, layout: 'copy-stack', widgetRoles: [{ role: 'copy', source: 'text-editor', multiple: true }, { role: 'heading', source: 'heading' }] },
    { role: 'join-us-today', displayName: 'Join Us Today', sectionId: 205, layout: 'final-gallery-copy', widgetRoles: [{ role: 'heading', source: 'heading' }, { role: 'copy', source: 'text-editor' }] },
  ],
  // These values are verified in the current frontend and registered Media
  // Library. They are proposals only until an approved content migration adds
  // them to the relevant existing CMS widgets/settings.
  migrationProposal: {
    hero: { eyebrow: { value: 'Diwali Event', state: 'missing-cms' }, backgroundMediaId: { value: 1746, state: 'missing-cms' } },
    donationCard: { qrMediaId: { value: 1784, state: 'missing-cms' }, buttonLabel: { value: '→ Donate Now', state: 'missing-cms' }, buttonUrl: { value: '/donate-to-sukachi-sawali-welfare-foundation', state: 'missing-cms' } },
    finalGallery: { heading: { sectionId: 205, state: 'existing-cms' }, description: { sectionId: 205, state: 'existing-cms' }, mediaSource: { sectionId: 202, widgetSource: 'image-gallery', state: 'existing-cms' } },
  },
});

const MAPPINGS = Object.freeze({ 'diwali-event': DIWALI_EVENT_MAPPING, 63: DIWALI_EVENT_MAPPING });

function parseContent(section) { return record(section && section.content); }
// Published snapshots created before semantic metadata intentionally omit the
// mutable row id. Their stable cmsSemantic.sectionId is the canonical identity
// for mapping and is also available on live draft rows.
function sectionIdentity(section) {
  const metadata = record(record(section).advanced).cmsSemantic;
  return metadata && typeof metadata === 'object' && text(metadata.sectionId) ? text(metadata.sectionId) : record(section).id;
}
function sourceOf(widget) { const item = record(widget); return text(item.source || item.type).toLowerCase(); }
function widgetsFor(section, widgetRole) {
  const widgets = Array.isArray(parseContent(section).widgets) ? parseContent(section).widgets : [];
  return widgets.filter((widget) => sourceOf(widget) === widgetRole.source);
}
function stableSectionKey(documentId, section) { return `document-${documentId}-section-${section.id ?? section.section_order ?? 'unknown'}`; }
function stableWidgetKey(sectionKey, widget, index) { return `${sectionKey}-widget-${text(record(widget).id) || index}`; }

function mappingFor(document) {
  const data = record(document); return MAPPINGS[data.id] || MAPPINGS[text(data.slug)] || null;
}

function persistedDefinition(section) {
  const metadata = record(record(section).advanced).cmsSemantic;
  if (!metadata || typeof metadata !== 'object') return null;
  try {
    // Validation here is deliberately synchronous for persisted structural
    // checks. Media availability is checked by the backend migration/editor.
    const result = require('./semantic-validation').validateMetadata(metadata, { section });
    return result.metadata;
  } catch (error) {
    return { invalid: true, diagnostic: error.message, sectionId: `invalid-${section.id}` };
  }
}

// Public snapshots omit inactive sections. Omit their descendants too before
// validating the semantic tree, rather than invalidating every other root.
function pruneOrphanedSections(sections) {
  let remaining = Array.isArray(sections) ? sections.slice() : [];
  let changed = true;
  while (changed) {
    const ids = new Set(remaining.map((section) => record(record(section).advanced).cmsSemantic?.sectionId).filter(Boolean));
    const next = remaining.filter((section) => {
      const parent = record(record(section).advanced).cmsSemantic?.parentSectionId;
      return !parent || ids.has(parent);
    });
    changed = next.length !== remaining.length;
    remaining = next;
  }
  return remaining;
}

function persistedMapping(document, sections) {
  const definitions = sections.slice().sort((a, b) => Number(a.section_order || 0) - Number(b.section_order || 0)).map((section) => ({ section, metadata: persistedDefinition(section) })).filter((entry) => entry.metadata);
  if (!definitions.length) return null;
  const diagnostics = definitions.filter((entry) => entry.metadata.invalid).map((entry) => ({ sectionId: entry.section.id, message: entry.metadata.diagnostic }));
  if (diagnostics.length) return { invalid: true, key: `document-${record(document).id}-persisted`, sections: [], diagnostics };
  const ids = new Set(); const parents = new Map();
  for (const { metadata } of definitions) {
    if (ids.has(metadata.sectionId)) return { invalid: true, key: `document-${record(document).id}-persisted`, sections: [], diagnostics: [{ message: `Duplicate cmsSemantic.sectionId ${metadata.sectionId}.` }] };
    ids.add(metadata.sectionId); parents.set(metadata.sectionId, metadata.parentSectionId || null);
  }
  for (const [id, parent] of parents) {
    const visited = new Set([id]); let cursor = parent;
    while (cursor) {
      if (!parents.has(cursor) || visited.has(cursor)) return { invalid: true, key: `document-${record(document).id}-persisted`, sections: [], diagnostics: [{ message: `Invalid cmsSemantic parent chain for ${id}.` }] };
      visited.add(cursor); cursor = parents.get(cursor);
    }
  }
  const legacy = mappingFor(document);
  return {
    key: `document-${record(document).id}-persisted`,
    persisted: true,
    sections: definitions.map(({ section, metadata }) => {
      const legacyDefinition = legacy?.sections?.find((item) => Number(item.sectionId) === Number(section.id));
      return {
      sectionId: sectionIdentity(section), role: metadata.role, displayName: metadata.displayName,
      layout: metadata.layoutVariant, parentSectionId: metadata.parentSectionId || null,
      renderStandalone: metadata.renderMode !== 'nested', widgetRoles: metadata.widgetOrder || [],
      metadata: { ...metadata, presentation: { ...(legacyDefinition?.presentationDefaults || {}), ...(metadata.presentation || {}) } },
    }; }), diagnostics: [],
  };
}

function resolveSemanticMapping(document, sections) {
  const input = Array.isArray(sections) ? sections : [];
  const persisted = persistedMapping(document, input);
  const mapping = persisted || mappingFor(document);
  if (!mapping) return { mapping: null, nodes: input.map((section) => ({ role: 'content', displayName: text(section.section_type) || 'Content section', section, sectionKey: stableSectionKey(record(document).id || 'unknown', section), widgets: [], visible: section.is_active !== 0 && section.is_active !== false })) };
  if (mapping.invalid) return { mapping: null, diagnostics: mapping.diagnostics, nodes: input.map((section) => ({ role: 'content', displayName: text(section.section_type) || 'Content section', section, sectionKey: stableSectionKey(record(document).id || 'unknown', section), widgets: [], visible: section.is_active !== 0 && section.is_active !== false })) };
  const byId = new Map(input.map((section) => [String(sectionIdentity(section)), section]));
  const documentId = Number(record(document).id || mapping.documentId);
  const nodes = mapping.sections.map((definition) => {
    const section = byId.get(String(definition.sectionId)) || null;
    const sectionKey = section ? stableSectionKey(documentId, section) : `document-${documentId}-role-${definition.role}`;
    const widgetRoles = section ? (mapping.persisted
      ? definition.widgetRoles.map((role) => ({ role: role.role || 'content', widget: (parseContent(section).widgets || []).find((widget) => String(record(widget).id) === String(role.widgetId)), widgetKey: `${sectionKey}-widget-${role.widgetId}`, order: role.order })).filter((item) => item.widget)
      : definition.widgetRoles.flatMap((role) => widgetsFor(section, role).map((widget, index) => ({ role: role.role, widget, widgetKey: stableWidgetKey(sectionKey, widget, index) })))) : [];
    return { ...definition, section, sectionKey, widgets: widgetRoles, metadata: definition.metadata || null, parentRole: definition.parentRole || (definition.parentSectionId ? mapping.sections.find((item) => item.metadata?.sectionId === definition.parentSectionId)?.role : null), visible: section ? section.is_active !== 0 && section.is_active !== false : false };
  });
  return { mapping, nodes, diagnostics: mapping.diagnostics || [], unassignedSections: input.filter((section) => !mapping.sections.some((definition) => String(sectionIdentity(section)) === String(definition.sectionId))) };
}

module.exports = { DIWALI_EVENT_MAPPING, mappingFor, pruneOrphanedSections, resolveSemanticMapping, stableSectionKey, stableWidgetKey, sectionIdentity };
