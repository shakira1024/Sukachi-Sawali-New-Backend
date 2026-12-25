'use strict';

const { record, text } = require('./media');

const SCHEMA_VERSION = 1;
const RENDER_MODES = new Set(['standalone', 'nested']);
const ID = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/;
const CSS_VALUE = /^(?:-?(?:\d+|\d*\.\d+)(?:px|%|rem|em|vh|vw|ch|ex)?|(?:left|center|right|top|bottom|cover|contain|auto|none|solid|dashed|dotted|hidden|normal|bold|lighter|bolder|start|end)|#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([^;{}]+\)|transparent|currentColor|[A-Za-z][A-Za-z0-9 ,.'"-]{0,120})$/i;
const CSS_FIELDS = new Set(['backgroundColor', 'color', 'textAlign', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'borderStyle', 'borderWidth', 'borderColor', 'borderRadius', 'padding', 'margin', 'width', 'maxWidth', 'gap', 'gridTemplateColumns']);
const LAYOUT_MODES = new Set(['split', 'stacked']);
const FITS = new Set(['cover', 'contain', 'fill', 'none', 'scale-down']);

function fail(message) { const error = new Error(message); error.code = 'INVALID_SEMANTIC_METADATA'; throw error; }
function optionalText(value, field) { if (value !== undefined && value !== null && (typeof value !== 'string' || value.length > 255)) fail(`${field} must be a string up to 255 characters.`); }
function cssValue(value, field) {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string' && typeof value !== 'number') fail(`${field} must be a safe CSS value.`);
  const candidate = String(value).trim();
  const functional = /^(?:clamp|min|max|calc)\([-+*/\d.%\sremvhvw,]+\)$/i.test(candidate);
  if (!candidate || candidate.length > 160 || /[;{}<>]|url\s*\(|expression\s*\(|javascript\s*:|@/i.test(candidate) || (!CSS_VALUE.test(candidate) && !functional)) fail(`${field} contains an unsupported CSS value.`);
}
function cssObject(value, field) {
  if (value === undefined || value === null) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${field} must be an object.`);
  Object.entries(value).forEach(([name, item]) => { if (!CSS_FIELDS.has(name)) fail(`${field}.${name} is not supported.`); cssValue(item, `${field}.${name}`); });
}
function validatePresentation(value, knownWidgets) {
  if (value === undefined || value === null) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('cmsSemantic.presentation must be an object.');
  const presentation = value;
  optionalText(presentation.eyebrow, 'cmsSemantic.presentation.eyebrow');
  if (presentation.eyebrowVisible !== undefined && typeof presentation.eyebrowVisible !== 'boolean') fail('cmsSemantic.presentation.eyebrowVisible must be a boolean.');
  if (presentation.backgroundMediaId !== undefined && (!Number.isInteger(Number(presentation.backgroundMediaId)) || Number(presentation.backgroundMediaId) < 1)) fail('cmsSemantic.presentation.backgroundMediaId must be a positive media ID.');
  cssValue(presentation.backgroundPosition, 'cmsSemantic.presentation.backgroundPosition');
  if (presentation.layout !== undefined) {
    const layout = presentation.layout;
    if (!layout || typeof layout !== 'object' || Array.isArray(layout)) fail('cmsSemantic.presentation.layout must be an object.');
    if (layout.mode !== undefined && !LAYOUT_MODES.has(layout.mode)) fail('cmsSemantic.presentation.layout.mode is invalid.');
    if (layout.imagePosition !== undefined && !['before', 'after'].includes(layout.imagePosition)) fail('cmsSemantic.presentation.layout.imagePosition is invalid.');
    if (layout.imageObjectFit !== undefined && !FITS.has(layout.imageObjectFit)) fail('cmsSemantic.presentation.layout.imageObjectFit is invalid.');
    ['imageWidth', 'imageMaxWidth', 'imageAspectRatio', 'imageObjectPosition', 'contentMaxWidth', 'contentAlignment'].forEach((key) => cssValue(layout[key], `cmsSemantic.presentation.layout.${key}`));
  }
  const styles = presentation.widgetStyles || presentation.widgets;
  if (styles !== undefined) {
    if (!styles || typeof styles !== 'object' || Array.isArray(styles)) fail('cmsSemantic.presentation.widgetStyles must be an object.');
    Object.entries(styles).forEach(([widgetId, config]) => {
      if (!knownWidgets.has(widgetId)) fail(`cmsSemantic.presentation.widgetStyles references missing widget ${widgetId}.`);
      const entry = config && typeof config === 'object' && !Array.isArray(config) ? config : fail(`cmsSemantic.presentation.widgetStyles.${widgetId} must be an object.`);
      ['wrapper', 'richText', 'image'].forEach((name) => cssObject(entry[name], `cmsSemantic.presentation.widgetStyles.${widgetId}.${name}`));
      if (entry.gallery !== undefined) {
        if (!entry.gallery || typeof entry.gallery !== 'object') fail(`cmsSemantic.presentation.widgetStyles.${widgetId}.gallery must be an object.`);
        if (entry.gallery.columns !== undefined && (!Number.isInteger(Number(entry.gallery.columns)) || Number(entry.gallery.columns) < 1 || Number(entry.gallery.columns) > 7)) fail(`cmsSemantic.presentation.widgetStyles.${widgetId}.gallery.columns is invalid.`);
        ['gap', 'borderRadius'].forEach((key) => cssValue(entry.gallery[key], `cmsSemantic.presentation.widgetStyles.${widgetId}.gallery.${key}`));
      }
      ['table', 'list'].forEach((name) => {
        if (entry[name] === undefined) return;
        if (!entry[name] || typeof entry[name] !== 'object') fail(`cmsSemantic.presentation.widgetStyles.${widgetId}.${name} must be an object.`);
        Object.entries(entry[name]).forEach(([key, item]) => {
          if (key === 'borderVisible') { if (typeof item !== 'boolean') fail(`cmsSemantic.presentation.widgetStyles.${widgetId}.${name}.${key} must be a boolean.`); }
          else cssValue(item, `cmsSemantic.presentation.widgetStyles.${widgetId}.${name}.${key}`);
        });
      });
    });
  }
}
function mediaIds(value, found = new Set(), key = '') {
  if (Array.isArray(value)) value.forEach((item) => mediaIds(item, found, key));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([name, item]) => {
    if (/mediaId$/i.test(name) && Number.isInteger(Number(item)) && Number(item) > 0) found.add(Number(item));
    else mediaIds(item, found, name);
  });
  return [...found];
}

function validateMetadata(metadata, context = {}) {
  const value = record(metadata);
  if (Number(value.schemaVersion) !== SCHEMA_VERSION) fail(`Unsupported cmsSemantic.schemaVersion: ${value.schemaVersion}`);
  ['sectionId', 'displayName', 'role', 'layoutVariant'].forEach((field) => {
    if (!text(value[field]).trim()) fail(`cmsSemantic.${field} is required.`);
    optionalText(value[field], `cmsSemantic.${field}`);
  });
  if (!ID.test(value.sectionId)) fail('cmsSemantic.sectionId has an invalid format.');
  if (value.parentSectionId !== null && value.parentSectionId !== undefined && !ID.test(String(value.parentSectionId))) fail('cmsSemantic.parentSectionId has an invalid format.');
  if (!RENDER_MODES.has(value.renderMode || 'standalone')) fail('cmsSemantic.renderMode is invalid.');
  const widgets = Array.isArray(value.widgetOrder) ? value.widgetOrder : [];
  const knownWidgets = new Set((context.section?.content?.widgets || []).map((widget) => String(record(widget).id)).filter(Boolean));
  const widgetIds = new Set();
  widgets.forEach((widget, index) => {
    const item = record(widget); const widgetId = text(item.widgetId);
    if (!ID.test(widgetId) || widgetIds.has(widgetId)) fail(`cmsSemantic.widgetOrder[${index}] has a duplicate or invalid widgetId.`);
    if (knownWidgets.size && !knownWidgets.has(widgetId)) fail(`cmsSemantic.widgetOrder references missing widget ${widgetId}.`);
    if (!Number.isInteger(Number(item.order)) || Number(item.order) < 1) fail(`cmsSemantic.widgetOrder[${index}].order is invalid.`);
    widgetIds.add(widgetId);
  });
  validatePresentation(value.presentation, knownWidgets);
  return { metadata: value, mediaIds: mediaIds(value) };
}

async function validateDocumentMetadata(entries, options = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const keys = new Set();
  const byStableId = new Map();
  const referencedMedia = new Set();
  list.forEach(({ section, metadata }) => {
    const result = validateMetadata(metadata, { section });
    if (keys.has(result.metadata.sectionId)) fail(`Duplicate cmsSemantic.sectionId ${result.metadata.sectionId}.`);
    keys.add(result.metadata.sectionId); byStableId.set(result.metadata.sectionId, { section, metadata: result.metadata });
    result.mediaIds.forEach((id) => referencedMedia.add(id));
  });
  for (const { metadata } of byStableId.values()) {
    if (metadata.parentSectionId) {
      const parent = byStableId.get(metadata.parentSectionId);
      if (!parent) fail(`cmsSemantic parent ${metadata.parentSectionId} does not exist in this document.`);
      if (parent.metadata.sectionId === metadata.sectionId) fail('cmsSemantic cannot parent itself.');
      let cursor = parent.metadata;
      const seen = new Set([metadata.sectionId]);
      while (cursor.parentSectionId) {
        if (seen.has(cursor.sectionId)) fail('cmsSemantic parent-child relationship is circular.');
        seen.add(cursor.sectionId); cursor = byStableId.get(cursor.parentSectionId)?.metadata;
        if (!cursor) fail('cmsSemantic parent relationship crosses the document boundary.');
      }
    }
  }
  if (options.mediaExists) for (const id of referencedMedia) if (!(await options.mediaExists(id))) fail(`cmsSemantic references unavailable media ${id}.`);
  return { entries: list.length, mediaIds: [...referencedMedia].sort((a, b) => a - b) };
}

module.exports = { SCHEMA_VERSION, mediaIds, validateDocumentMetadata, validateMetadata };
