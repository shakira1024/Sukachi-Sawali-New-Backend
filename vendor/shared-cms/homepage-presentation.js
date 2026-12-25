'use strict';

/* Homepage adapter: it uses only normalized CMS sections and the existing
 * Homepage class names. Static home-data is intentionally never imported. */
const React = require('react');
const NextLink = require('next/link').default;
const cms = require('./index');
const h = React.createElement;
const backend = (process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:5000').replace(/\/$/, '');
const html = (value, className = '') => value ? h('div', { className, dangerouslySetInnerHTML: { __html: cms.safeHtml(value) } }) : null;
const imageUrl = (value, urls) => { const ref = cms.mediaReference(value); return (ref.mediaId && urls[ref.mediaId]) || cms.resolveMediaUrl(ref, backend); };
const nodeWidgets = (node, device) => node?.section ? cms.normalizeSection(node.section, device).widgets : [];
const get = (node, role, device) => { const id = node?.metadata?.widgetOrder?.find((entry) => entry.role === role)?.widgetId; return nodeWidgets(node, device).find((widget) => String(widget.id) === String(id)); };
const label = (widget) => widget?.heading || widget?.subheading || '';
const child = (nodes, parent, role) => nodes.find((node) => node.visible && node.metadata?.parentSectionId === parent && (!role || node.role === role));
function Image({ source, urls, alt = '', className = '' }) { const url = imageUrl(source, urls); return url ? h('img', { src: url, alt, className, loading: 'lazy' }) : null; }
function Button({ widget, preview, className = 'homepage-button', arrow = false }) { if (!widget?.button?.url) return null; const text = widget.button.label || widget.heading || 'Learn more'; const children = [text, arrow && h('span', { key: 'arrow', 'aria-hidden': true }, '↗')].filter(Boolean); return preview ? h('button', { className, type: 'button', onClick: (event) => event.preventDefault() }, children) : h('a', { className, href: widget.button.url }, children); }
function Heading({ eyebrow, title, description, center = false }) { return h('header', { className: `homepage-heading${center ? ' homepage-heading--center' : ''}` }, eyebrow && h('p', null, eyebrow), title && h('h2', null, title), html(description, 'homepage-heading__description')); }
function ServiceCta({ content, media, preview }) { const action = cms.serviceCta(content, media); const label = action.label || 'Read More'; const href = action.url; if (!href && !preview) return h('span', { className: 'home-service-card__cta' }, label, h('span', { 'aria-hidden': true }, '→')); if (preview) return h('button', { type: 'button', className: 'home-service-card__cta', onClick: (event) => event.preventDefault() }, label, h('span', { 'aria-hidden': true }, '→')); return h(internalCmsHref(href) ? NextLink : 'a', { className: 'home-service-card__cta', href }, label, h('span', { 'aria-hidden': true }, '→')); }

function Hero({ node, nodes, device, urls, preview, focusNode }) { const meta = node.metadata?.presentation?.homepage || {}; const slides = Array.isArray(meta.slides) ? meta.slides : []; const [active, setActive] = React.useState(0); React.useEffect(() => { if (slides.length < 2) return undefined; const timer = setInterval(() => setActive((current) => (current + 1) % slides.length), Number(meta.autoplayDelayMs) || 6500); return () => clearInterval(timer); }, [slides.length, meta.autoplayDelayMs]); const kicker = get(node, 'kicker', device); const title = get(node, 'title', device); const description = get(node, 'description', device); const registration = child(nodes, node.role, 'home-registration'); const action = child(nodes, node.role, 'home-hero-action'); const main=!focusNode||focusNode===node, showRegistration=!focusNode||focusNode===registration, showAction=!focusNode||focusNode===action; const parts = String(label(title)).split(/(Build compassion)/i); return h('section', { className: 'home-hero', 'data-cms-composition': node.role }, h('div', { className: 'home-hero__slides', 'aria-hidden': true }, slides.map((slide, index) => { const source = imageUrl({ mediaId: slide.mediaId }, urls); const style = source ? { backgroundImage: `url(${source})`, backgroundPosition: slide.position || 'center' } : undefined; return h('div', { key: `${slide.mediaId}-${index}`, className: `home-hero__slide${active === index ? ' is-active' : ''}` }, h('span', { className: 'home-hero__slide-backdrop', style }), h('span', { className: 'home-hero__slide-image', style })); })), h('div', { className: 'home-hero__overlay' }), h('div', { className: 'home-container home-hero__content' }, main && kicker && h('p', { className: 'home-kicker' }, h('span', { 'aria-hidden': true }, '✦'), label(kicker)), main && title && h('h1', null, parts.map((part, index) => /^Build compassion$/i.test(part) ? h('span', { key: index }, part) : part)), main && html(description?.richText), showRegistration && (get(registration, 'registrations', device)?.items || []).map((item, index) => h('p', { className: 'home-hero__registration', key: index }, item.title || item.description || '')), showAction && h('div', { className: 'home-hero__actions' }, h(Button, { widget: get(action, 'primary-action', device), preview, className: 'homepage-button homepage-button--orange' })))); }
function Video({ node, device, preview }) {
  const widget = get(node, 'video', device);
  const frameRef = React.useRef(null);
  const [started, setStarted] = React.useState(false);
  let id = '';
  try {
    const parsed = new URL(widget?.videoUrl || '');
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'].includes(parsed.hostname.toLowerCase())) {
      const candidate = parsed.hostname.toLowerCase() === 'youtu.be' ? parsed.pathname.split('/')[1] : (parsed.searchParams.get('v') || parsed.pathname.match(/^\/embed\/([^/]+)/)?.[1]);
      if (/^[\w-]{11}$/.test(candidate || '')) id = candidate;
    }
  } catch { /* Keep unsupported URLs as a link. */ }
  React.useEffect(() => {
    setStarted(false);
    if (!id || !frameRef.current || preview) return undefined;
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.25) { setStarted(true); observer.disconnect(); }
    }, { threshold: 0.25 });
    observer.observe(frameRef.current);
    return () => observer.disconnect();
  }, [id, preview]);
  if (!widget?.videoUrl) return null;
  const embed = id ? `https://www.youtube.com/embed/${id}?autoplay=${preview ? 0 : 1}&controls=1&mute=1&playsinline=1&rel=0` : '';
  const play = () => setStarted(true);
  const player = id ? (started || preview
    ? h('iframe', { className: 'home-hero-video__player', src: embed, title: 'Sukachi Sawali Welfare Foundation video', tabIndex: preview ? -1 : undefined, allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share', referrerPolicy: 'strict-origin-when-cross-origin', allowFullScreen: true })
    : h('button', { type: 'button', 'aria-label': 'Play foundation video', className: 'home-hero-video__poster', style: { backgroundImage: `url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)` }, onClick: play }))
    : h('a', { href: preview ? undefined : widget.videoUrl, onClick: preview ? (event) => event.preventDefault() : undefined }, 'Open configured video');
  return h('section', { className: 'home-hero-video', 'aria-label': 'Foundation video' }, h('div', { className: 'home-container' }, h('div', { className: 'home-hero-video__frame', ref: frameRef }, player)));
}
function About({ node, nodes, device, urls, preview, focusNode }) { const copy = child(nodes, node.role, 'home-about-copy'); const action = child(nodes, node.role, 'home-about-action'); const impact = child(nodes, node.role, 'home-about-impact'); const badge = get(node, 'badge', device); const service = get(action, 'service', device); const statistic = get(impact, 'impact', device); const badgeValue = badge?.counter !== undefined && badge?.counter !== null && badge?.counter !== '' ? `${badge.counter}${badge.counterSuffix ? ` ${badge.counterSuffix}` : ''}` : ''; const media=!focusNode||focusNode===node, copyOnly=!focusNode||focusNode===copy, actionOnly=!focusNode||focusNode===action, impactOnly=!focusNode||focusNode===impact; return h('section', { className: 'home-section home-about' }, h('div', { className: `home-container home-about__grid${focusNode?' cms-homepage-focus':''}` }, media && h('div', { className: 'home-about__media' }, h(Image, { source: get(node, 'primary-image', device)?.image, urls, className: 'home-about__primary-image' }), h(Image, { source: get(node, 'collage', device)?.image, urls, className: 'home-about__collage' }), badge && h('div', { className: 'home-about__badge' }, h('span', null, label(badge)), badgeValue && h('strong', null, badgeValue))), (copyOnly||actionOnly) && h('div', { className: 'home-about__copy' }, copyOnly && h(Heading, { eyebrow: label(get(copy, 'eyebrow', device)), title: label(get(copy, 'title', device)) }), copyOnly && html(get(copy, 'description', device)?.richText), actionOnly && service && h('div', { className: 'home-about__service' }, h('span', { 'aria-hidden': true }, '✦'), h('div', null, h('h3', null, label(service)), html(service.richText))), actionOnly && h(Button, { widget: get(action, 'action', device), preview, arrow: true })), impactOnly && h('aside', { className: 'home-about__impact' }, h(Image, { source: statistic?.image, urls }), statistic && h('strong', null, label(statistic)), statistic?.richText && h('b', null, statistic.richText.replace(/<[^>]+>/g, '')), html(get(impact, 'description', device)?.richText)))); }
function Services({ node, nodes, device, urls, preview, focusNode }) {
  const allCards = nodes.filter((item) => item.visible && item.metadata?.parentSectionId === node.role && item.layout === 'homepage-service-card');
  // The eye icon previews the selected section, not every sibling in its
  // composition. Keep the original grid wrapper as layout context.
  const cards = focusNode?.layout === 'homepage-service-card' ? allCards.filter((item) => item.sectionKey === focusNode.sectionKey) : allCards;
  const contact = child(nodes, node.role, 'home-services-contact');
  const showCards = !focusNode || focusNode.layout === 'homepage-service-card';
  const showContact = Boolean(contact) && (!focusNode || focusNode.role === 'home-services-contact');
  const contactWidget = get(contact, 'contact', device);
  const description = get(node, 'description', device)?.richText;
  return h('section', { className: 'home-section home-services' }, h('div', { className: 'home-container' },
    h('header', { className: 'homepage-heading homepage-heading--center' }, label(get(node, 'eyebrow', device)) && h('p', null, label(get(node, 'eyebrow', device))), h('h2', null, label(get(node, 'title', device))), description && h('div', { className: 'homepage-heading__rule' }, h('span'), h('em', { dangerouslySetInnerHTML: { __html: cms.safeHtml(description) } }))),
    showCards && h('div', { className: 'home-services__grid' }, cards.map((card) => { const content = get(card, 'card', device); const media = get(card, 'media', device); return h('article', { className: 'home-service-card', key: card.sectionKey }, h('h3', null, label(content)), html(content?.richText), h(Image, { source: media?.image, urls, alt: label(content) }), h(ServiceCta, { content, media, preview })); })),
    showContact && h('div', { className: 'home-services__contact' }, contactWidget?.richText ? html(contactWidget.richText) : label(contactWidget))));
}
function WhatWeDo({ node, nodes, device, urls, preview, focusNode }) { const cardsNode = child(nodes, node.role, 'home-what-cards'); const media = child(nodes, node.role, 'home-what-media'); const cards = nodeWidgets(cardsNode, device).filter((widget) => cardsNode?.metadata?.widgetOrder?.some((entry) => entry.role === 'card' && String(entry.widgetId) === String(widget.id))); const heading=!focusNode||focusNode===node, cardsOnly=!focusNode||focusNode===cardsNode, mediaOnly=!focusNode||focusNode===media; return h('section', { className: 'home-section home-what-we-do' }, h('div', { className: `home-container home-what-we-do__grid${focusNode?' cms-homepage-focus':''}` }, (heading||cardsOnly) && h('div', { className: 'home-what-we-do__content' }, heading && h(Heading, { eyebrow: label(get(node, 'eyebrow', device)), title: label(get(node, 'title', device)) }), cardsOnly && h('div', { className: 'home-what-we-do__cards' }, cards.map((card) => h('article', { key: card.id }, h('span', { 'aria-hidden': true }, card.icon || ''), h('div', null, h('h3', null, label(card)), html(card.richText)))))), mediaOnly && h('div', { className: 'home-what-we-do__media' }, h(Button, { widget: get(media, 'action', device), preview, className: 'home-what-we-do__donate' }), h(Image, { source: get(media, 'primary-image', device)?.image, urls, className: 'home-what-we-do__main-image' }), h(Image, { source: get(media, 'detail-image', device)?.image, urls, className: 'home-what-we-do__detail-image' })))); }
function WhyChoose({ node, nodes, device, urls, focusNode }) { const copy = child(nodes, node.role, 'home-why-copy'); const list = get(copy, 'list', device); const media=!focusNode||focusNode===node, copyOnly=!focusNode||focusNode===copy; return h('section', { className: 'home-section home-why-choose' }, h('div', { className: `home-container home-why-choose__grid${focusNode?' cms-homepage-focus':''}` }, media && h('div', { className: 'home-why-choose__media' }, h(Image, { source: get(node, 'primary-image', device)?.image, urls }), h(Image, { source: get(node, 'detail-image', device)?.image, urls })), copyOnly && h('div', null, h(Heading, { eyebrow: label(get(copy, 'eyebrow', device)), title: label(get(copy, 'title', device)) }), html(get(copy, 'description', device)?.richText), h('ul', null, (list?.items || []).map((item, index) => h('li', { key: index }, h('span', { 'aria-hidden': true }, '✓'), item.title || item.description)))))); }
function Gallery({ node, nodes, device, urls, preview, focusNode }) {
  const [selected, setSelected] = React.useState(null);
  const items = child(nodes, node.role, 'home-gallery-items'); const gallery = get(items, 'gallery', device);
  const heading = !focusNode || focusNode === node; const media = !focusNode || focusNode === items;
  // Imported galleries may retain empty Elementor repeater entries. They are
  // not gallery assets and must not reserve a tile in any CMS presentation.
  const validItems = (gallery?.items || []).filter((item) => Boolean(imageUrl(item.image, urls)));
  const tiles = media ? h('div', { className: 'home-gallery__grid' }, validItems.map((item, index) => h('button', { className: 'home-gallery__tile', key: `${item.image?.mediaId || item.image?.url || 'image'}-${index}`, type: 'button', 'aria-label': `Open gallery image ${index + 1}`, onClick: preview ? (event) => event.preventDefault() : () => setSelected(imageUrl(item.image, urls)) }, h(Image, { source: item.image, urls, alt: item.title || `Gallery image ${index + 1}` })))) : null;
  const header = heading ? h('header', { className: 'home-gallery__heading' }, h('p', null, h('span', { 'aria-hidden': true }, '♧'), label(get(node, 'eyebrow', device))), h('h2', null, label(get(node, 'title', device)))) : null;
  return h('section', { className: 'home-section home-gallery' }, h('div', { className: 'home-container' }, header, tiles), selected && !preview && h('div', { className: 'home-lightbox', role: 'dialog', 'aria-modal': true, 'aria-label': 'Gallery image preview', onClick: () => setSelected(null) }, h('button', { className: 'home-lightbox__close', type: 'button', 'aria-label': 'Close image preview' }, '×'), h('img', { src: selected, alt: 'Sukachi Sawali community work' })));
}
function CmsHomepagePresentation({ nodes = [], device = 'desktop', mediaUrls = {}, preview = false, focusSectionId }) {
  const allNodes = nodes; const all = nodes.filter((node) => node.visible); const roots = all.filter((node) => !node.metadata?.parentSectionId);
  const map = { 'home-hero': Hero, 'home-video': Video, 'home-about-media': About, 'home-services-heading': Services, 'home-what-heading': WhatWeDo, 'home-why-media': WhyChoose, 'home-gallery-heading': Gallery };
  let targets = roots; let focusNode = null;
  if (focusSectionId !== undefined) {
    focusNode = allNodes.find((node) => Number(node.section?.id) === Number(focusSectionId)) || null;
    if (focusNode && !focusNode.visible) return h('article', { className: 'cms-homepage-presentation', 'data-cms-device': device, 'data-cms-inactive-section': String(focusSectionId) });
    let root = focusNode;
    while (root?.metadata?.parentSectionId) root = all.find((node) => node.role === root.metadata.parentSectionId);
    targets = root ? [root] : [];
  }
  return h('article', { className: 'cms-homepage-presentation', 'data-cms-device': device }, targets.map((node) => map[node.role] ? h(map[node.role], { key: node.sectionKey, node, nodes: all, device, urls: mediaUrls, preview, focusNode }) : null));
}
// CMS actions are stored as data. Relative paths belong to this Next.js app
// and therefore use Link for client-side navigation; external URLs retain
// their normal browser navigation semantics.
function internalCmsHref(value) { return typeof value === 'string' && /^\/(?!\/)/.test(value); }
function Button({ widget, preview, className = 'homepage-button', arrow = false }) {
  if (!widget?.button?.url) return null;
  const href = widget.button.url;
  const text = widget.button.label || widget.heading || 'Learn more';
  const children = [text, arrow && h('span', { key: 'arrow', 'aria-hidden': true }, '\u2197')].filter(Boolean);
  if (preview) return h('button', { className, type: 'button', onClick: (event) => event.preventDefault() }, children);
  if (internalCmsHref(href)) return h(NextLink, { className, href }, children);
  return h('a', { className, href, target: '_blank', rel: 'noreferrer' }, children);
}

module.exports = { CmsHomepagePresentation };
