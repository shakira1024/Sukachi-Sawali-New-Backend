/**
 * Framework-neutral CMS rendering contract.
 *
 * This module intentionally has no React, Next.js, database, or browser
 * dependency.  It is the canonical compatibility boundary between imported
 * Elementor-shaped JSON and the future shared Admin/public renderer.
 */
'use strict';

const SECTION_TYPES = Object.freeze([
  'hero-banner', 'about', 'rich-text', 'text-image', 'services-grid',
  'what-we-do', 'why-choose-us', 'impact-statistics', 'gallery',
  'donation-cta', 'contact', 'faq', 'button', 'spacer-divider',
]);
const SECTION_ALIASES = Object.freeze({ hero: 'hero-banner', banner: 'hero-banner', spacer: 'spacer-divider', divider: 'spacer-divider' });

const WIDGET_KINDS = Object.freeze([
  'heading', 'rich-text', 'image', 'button', 'video', 'icon-list',
  'icon-box', 'image-box', 'counter', 'faq', 'gallery', 'unknown',
]);

const SOURCE_KIND = Object.freeze({
  heading: 'heading',
  'text-editor': 'rich-text',
  image: 'image',
  button: 'button',
  video: 'video',
  'icon-list': 'icon-list',
  'icon-box': 'icon-box',
  'elementskit-icon-box': 'icon-box',
  'image-box': 'image-box',
  'elementskit-image-box': 'image-box',
  'elementskit-funfact': 'counter',
  funfact: 'counter',
  counter: 'counter',
  accordion: 'faq',
  'elementskit-accordion': 'faq',
  toggle: 'faq',
  'image-gallery': 'gallery',
  gallery: 'gallery',
  'elementskit-gallery': 'gallery',
  'client-logo': 'gallery',
});

function isSectionType(value) { return SECTION_TYPES.includes(value); }
function canonicalSectionType(value) { const normalized = String(value || '').trim().toLowerCase(); return SECTION_ALIASES[normalized] || normalized; }
function widgetKindFor(source, sectionType) {
  const normalized = String(source || '').toLowerCase();
  if (SOURCE_KIND[normalized]) return SOURCE_KIND[normalized];
  if (normalized.includes('gallery') || normalized.includes('logo')) return 'gallery';
  if (normalized.includes('accordion') || normalized.includes('faq')) return 'faq';
  if (normalized.includes('icon') && normalized.includes('box')) return 'icon-box';
  if (normalized.includes('image') && normalized.includes('box')) return 'image-box';
  if (normalized.includes('counter') || normalized.includes('funfact')) return 'counter';
  if (sectionType === 'gallery') return 'gallery';
  if (sectionType === 'faq') return 'faq';
  return 'unknown';
}

module.exports = { SECTION_TYPES, SECTION_ALIASES, WIDGET_KINDS, canonicalSectionType, isSectionType, widgetKindFor };
