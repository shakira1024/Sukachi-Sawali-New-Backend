'use strict';

const { record } = require('./media');
const DEVICES = Object.freeze(['desktop', 'tablet', 'mobile']);
const CUSTOM_PROPERTIES = new Set(['background-color', 'color', 'border', 'border-color', 'border-width', 'border-radius', 'margin', 'padding', 'width', 'max-width', 'min-height', 'text-align']);

function has(object, key) { return Object.prototype.hasOwnProperty.call(object, key); }
function responsive(object, key, device) { return has(object, `${key}_${device}`) ? object[`${key}_${device}`] : object[key]; }
function cssValue(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const item = value;
    if (item.size !== undefined && item.size !== '') {
      if (item.unit === 'custom' && typeof item.size === 'string' && /[a-z%(]/i.test(item.size)) return item.size;
      return `${item.size}${item.unit === 'custom' ? 'px' : item.unit || 'px'}`;
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) return `${value}px`;
  if (typeof value === 'string' && value.trim()) return /^-?[\d.]+$/.test(value.trim()) ? `${value.trim()}px` : value.trim();
  return undefined;
}
function widgetSetting(settings, key, device) { return settings[`${key}_${device}`] ?? settings[key]; }
function widgetSpacing(settings, key, device) {
  const item = record(widgetSetting(settings, key, device));
  if (!Object.keys(item).length) return undefined;
  const unit = item.unit || 'px'; const value = (side) => item[side] === '' || item[side] === undefined ? undefined : `${item[side]}${unit}`;
  const values = ['top', 'right', 'bottom', 'left'].map(value);
  return values.every((item) => item !== undefined) ? values.join(' ') : undefined;
}
function cleanFont(value) { return typeof value === 'string' && /^[A-Za-z0-9 ,'-]{1,120}$/.test(value) ? value : undefined; }
function mediaSetting(settings, key, device) {
  const value = widgetSetting(settings, key, device);
  if (typeof value === 'string') return value;
  const item = record(value);
  return item.url || item.src || item.value || '';
}
function resolveWidgetStyle(styleInput, advancedInput, device = 'desktop') {
  const style = record(styleInput); const advanced = record(advancedInput); const settings = record(style.elementor);
  const fontSize = cssValue(widgetSetting(settings, 'typography_font_size', device));
  const lineHeight = cssValue(widgetSetting(settings, 'typography_line_height', device));
  const border = record(widgetSetting(settings, '_border_width', device)); const radius = cssValue(widgetSetting(settings, '_border_radius', device) || widgetSetting(settings, 'image_border_radius', device));
  const borderWidth = ['top', 'right', 'bottom', 'left'].map((side) => border[side] === '' || border[side] === undefined ? undefined : `${border[side]}${border.unit || 'px'}`).filter(Boolean).join(' ') || undefined;
  const width = cssValue(widgetSetting(settings, '_element_custom_width', device) || widgetSetting(settings, 'width', device));
  const colors = { color: widgetSetting(settings, 'text_color', device) || widgetSetting(settings, 'title_color', device), backgroundColor: widgetSetting(settings, '_background_color', device), borderColor: widgetSetting(settings, '_border_color', device) || widgetSetting(settings, 'image_border_color', device) };
  const wrapper = { ...colors, textAlign: widgetSetting(settings, 'align', device), fontFamily: cleanFont(widgetSetting(settings, 'typography_font_family', device)), fontSize, fontWeight: widgetSetting(settings, 'typography_font_weight', device), lineHeight, borderStyle: widgetSetting(settings, '_border_border', device) || widgetSetting(settings, 'image_border_border', device), borderWidth, borderRadius: radius, padding: widgetSpacing(settings, '_padding', device), margin: widgetSpacing(settings, '_margin', device), width };
  const columns = Number(widgetSetting(settings, 'gallery_columns', device)); const gap = cssValue(widgetSetting(settings, 'image_spacing_custom', device));
  return { wrapper, richText: { color: colors.color, fontFamily: wrapper.fontFamily, fontSize, fontWeight: wrapper.fontWeight, lineHeight, textAlign: wrapper.textAlign }, image: { width, borderStyle: wrapper.borderStyle, borderWidth, borderColor: wrapper.borderColor, borderRadius: radius }, gallery: { columns: Number.isInteger(columns) && columns > 0 && columns < 8 ? columns : undefined, gap, borderRadius: radius }, background: { image: mediaSetting(settings, 'background_image', device) || mediaSetting(settings, '_background_image', device) || mediaSetting(settings, 'background_video_fallback', device), position: widgetSetting(settings, 'background_position', device) || widgetSetting(settings, '_background_position', device), size: widgetSetting(settings, 'background_size', device) || widgetSetting(settings, '_background_size', device), repeat: widgetSetting(settings, 'background_repeat', device) || widgetSetting(settings, '_background_repeat', device) }, advanced };
}
function elementorDimension(elementor, key, side) {
  const setting = record(elementor[key]);
  const value = side ? setting[side] : setting.size;
  return value === undefined || value === '' ? undefined : `${value}${setting.unit || 'px'}`;
}
function spacing(advanced, elementor, key, side, device) {
  return cssValue(responsive(advanced, key, device)) ||
    elementorDimension(elementor, `${key.startsWith('padding') ? 'padding' : 'margin'}_${device}`, side) ||
    elementorDimension(elementor, key.startsWith('padding') ? 'padding' : 'margin', side) ||
    elementorDimension(elementor, key.startsWith('padding') ? '_padding' : '_margin', side);
}
function safeCustomCss(value) {
  if (typeof value !== 'string' || /@import|expression\s*\(|javascript\s*:|url\s*\(|[{}<>]/i.test(value)) return {};
  return value.split(';').reduce((output, declaration) => {
    const [rawName, ...rawValue] = declaration.split(':');
    const name = rawName && rawName.trim().toLowerCase(); const css = rawValue.join(':').trim();
    if (!name || !css || !CUSTOM_PROPERTIES.has(name)) return output;
    output[name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = css;
    return output;
  }, {});
}
function resolveStyle(styleInput, advancedInput, device = 'desktop') {
  const style = record(styleInput); const advanced = record(advancedInput); const elementor = record(style.elementor);
  const get = (key) => responsive(style, key, device) ?? responsive(elementor, key, device);
  const borderWidth = cssValue(get('borderWidth') ?? elementor.border_width ?? elementor._border_width);
  const headingColor = get('headingColor') ?? elementor.title_color ?? elementor.heading_color;
  const width = responsive(advanced, 'sectionWidth', device) ?? elementor[`width_${device}`] ?? advanced.sectionWidth ?? elementor.width;
  const maxContentWidth = responsive(advanced, 'maxContentWidth', device);
  const bound = (value) => { const css = cssValue(value); return !css ? undefined : /^(auto|fit-content|max-content|min-content)$/i.test(css) ? css : `min(100%, ${css})`; };
  const backgroundImage = get('backgroundImage') || mediaSetting(elementor, 'background_image', device) || mediaSetting(elementor, '_background_image', device) || mediaSetting(elementor, 'background_video_fallback', device);
  return {
    visible: advanced[`${device}Visibility`] !== 'hidden' && advanced[`${device}Visibility`] !== false,
    section: { backgroundColor: get('backgroundColor') ?? elementor._background_color, color: get('textColor') ?? elementor.text_color, textAlign: get('textAlign') ?? elementor.align, fontSize: cssValue(get('fontSize') ?? elementor.typography_font_size), fontWeight: get('fontWeight') ?? elementor.typography_font_weight, lineHeight: cssValue(get('lineHeight') ?? elementor.typography_line_height), borderColor: get('borderColor') ?? elementor.border_color ?? elementor._border_color, borderWidth, borderRadius: cssValue(get('borderRadius') ?? elementor.border_radius ?? elementor._border_radius), boxShadow: get('boxShadow') ?? elementor.box_shadow_box_shadow, borderStyle: borderWidth ? 'solid' : undefined, paddingTop: spacing(advanced, elementor, 'paddingTop', 'top', device), paddingRight: spacing(advanced, elementor, 'paddingRight', 'right', device), paddingBottom: spacing(advanced, elementor, 'paddingBottom', 'bottom', device), paddingLeft: spacing(advanced, elementor, 'paddingLeft', 'left', device), marginTop: spacing(advanced, elementor, 'marginTop', 'top', device), marginRight: spacing(advanced, elementor, 'marginRight', 'right', device), marginBottom: spacing(advanced, elementor, 'marginBottom', 'bottom', device), marginLeft: spacing(advanced, elementor, 'marginLeft', 'left', device), backgroundImage, backgroundSize: backgroundImage ? widgetSetting(elementor, 'background_size', device) || widgetSetting(elementor, '_background_size', device) || 'cover' : undefined, backgroundPosition: backgroundImage ? widgetSetting(elementor, 'background_position', device) || widgetSetting(elementor, '_background_position', device) || 'center' : undefined, backgroundRepeat: backgroundImage ? widgetSetting(elementor, 'background_repeat', device) || widgetSetting(elementor, '_background_repeat', device) || 'no-repeat' : undefined },
    content: { width: bound(width) || '100%', maxWidth: bound(maxContentWidth) },
    heading: { color: headingColor, fontSize: cssValue(get('fontSize') ?? elementor.typography_font_size), fontWeight: get('fontWeight') ?? elementor.typography_font_weight },
    custom: safeCustomCss(advanced.customCss),
  };
}

module.exports = { CUSTOM_PROPERTIES, DEVICES, cssValue, resolveStyle, resolveWidgetStyle, safeCustomCss };
