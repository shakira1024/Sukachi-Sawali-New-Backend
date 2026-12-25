'use strict';

function record(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return record(JSON.parse(value)); } catch { return {}; }
  }
  return {};
}

function text(value) { return typeof value === 'string' ? value.trim() : ''; }

function mediaReference(value) {
  const source = record(value);
  const url = text(source.url || source.src || source.value || value);
  const mediaId = source.mediaId ?? source.media_id ?? source.id ?? null;
  return { url, mediaId: Number.isSafeInteger(Number(mediaId)) ? Number(mediaId) : null, alt: text(source.alt || source.altText), title: text(source.title) };
}

/** Resolve registered local media only; external images are deliberately not trusted. */
function resolveMediaUrl(value, backendOrigin) {
  const raw = mediaReference(value).url;
  if (!raw) return '';
  const backend = String(backendOrigin || '').replace(/\/$/, '');
  if (raw.startsWith('/uploads/')) return backend ? `${backend}${raw}` : raw;
  try {
    const parsed = new URL(raw);
    return parsed.pathname.startsWith('/uploads/') ? (backend ? `${backend}${parsed.pathname}` : parsed.pathname) : '';
  } catch { return ''; }
}

function safeExternalUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  // Internal routes are valid CMS links. Reject protocol-relative URLs,
  // backslashes and control characters so they cannot escape the origin.
  if (/^\/(?![\/\\])[^\\\u0000-\u001f\u007f]*$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '';
  } catch { return ''; }
}

function safeHtml(value) {
  return String(value || '')
    .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(script|style|iframe|object|embed)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

module.exports = { mediaReference, record, resolveMediaUrl, safeExternalUrl, safeHtml, text };
