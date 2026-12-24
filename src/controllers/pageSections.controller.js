const model = require('../models/pageSections.model');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { validateSectionStyle } = require('../utils/sectionStyleValidation');
const { validateMetadata } = require('../../../shared/cms-rendering/semantic-validation');

const valid = new Set(['hero-banner', 'about', 'rich-text', 'text-image', 'services-grid', 'what-we-do', 'why-choose-us', 'impact-statistics', 'gallery', 'donation-cta', 'contact', 'faq', 'button', 'spacer-divider']);
const cleanHtml = (value) => String(value || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=\s*(['"]).*?\1/gi, '').replace(/javascript\s*:/gi, '');
const sanitizeContent = (value) => {
  if (Array.isArray(value)) return value.map(sanitizeContent);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'richText' || key === 'description' ? cleanHtml(item) : sanitizeContent(item)]));
};
const validateAdvanced = (advanced, style = {}, content = {}) => { try { validateSectionStyle(style, advanced); if (advanced && advanced.cmsSemantic) validateMetadata(advanced.cmsSemantic, { section: { content } }); return advanced; } catch (error) { throw new ApiError(400, error.message); } };

exports.document = asyncHandler(async (req, res) => {
  const document = await model.documentById(req.params.documentId);
  if (!document) throw new ApiError(404, 'Page not found');
  res.json({ success: true, data: { document, sections: await model.sections(document.id) } });
});

exports.create = asyncHandler(async (req, res) => {
  if (!valid.has(req.body.sectionType)) throw new ApiError(400, 'Invalid section type');
  const document = await model.documentById(req.params.documentId);
  if (!document) throw new ApiError(404, 'Page not found');
  const content = sanitizeContent(req.body.content || {}); const payload = { ...req.body, content, advanced: validateAdvanced(req.body.advanced || {}, req.body.style || {}, content) };
  res.status(201).json({ success: true, data: { id: await model.create(document.id, payload, req.admin.id) } });
});

exports.update = asyncHandler(async (req, res) => {
  const content = sanitizeContent(req.body.content || {}); const payload = { ...req.body, content, advanced: validateAdvanced(req.body.advanced || {}, req.body.style || {}, content) };
  const result = await model.update(req.params.id, payload, req.admin.id);
  if (!result.affectedRows) throw new ApiError(409, 'Section changed or not found');
  res.json({ success: true });
});

exports.delete = asyncHandler(async (req, res) => {
  const result = await model.remove(req.params.id, req.admin.id);
  if (!result.affectedRows) throw new ApiError(404, 'Section not found');
  res.status(204).end();
});

exports.duplicate = asyncHandler(async (req, res) => {
  const id = await model.duplicate(req.params.id, req.admin.id);
  if (!id) throw new ApiError(404, 'Section not found');
  res.status(201).json({ success: true, data: { id } });
});

exports.reorder = asyncHandler(async (req, res) => {
  if (!Array.isArray(req.body.sectionIds)) throw new ApiError(400, 'Section IDs are required');
  try {
    const result = await model.reorder(req.params.documentId, req.body.sectionIds, req.admin.id, req.body.documentVersion);
    res.json({ success: true, data: result });
  } catch (error) {
    if (error.code === 'DOCUMENT_NOT_FOUND') throw new ApiError(404, error.message);
    if (error.code === 'DOCUMENT_VERSION_CONFLICT') throw new ApiError(409, error.message);
    if (error.code === 'INVALID_SECTION_ORDER' || error.code === 'INVALID_SEMANTIC_ORDER' || error.code === 'SECTION_ORDER_CAPACITY') throw new ApiError(400, error.message);
    throw error;
  }
});
