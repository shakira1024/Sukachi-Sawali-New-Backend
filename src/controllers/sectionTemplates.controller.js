const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const templates = require('../models/sectionTemplates.model');

const validTypes = new Set([
  'hero-banner', 'about', 'rich-text', 'text-image', 'services-grid',
  'what-we-do', 'why-choose-us', 'impact-statistics', 'gallery',
  'donation-cta', 'contact', 'faq', 'button', 'spacer-divider',
]);

const validateTemplate = (body) => {
  if (!body.name || typeof body.name !== 'string' || !body.name.trim()) {
    throw new ApiError(400, 'A template name is required.');
  }
  if (!validTypes.has(body.sectionType)) {
    throw new ApiError(400, 'Invalid section type.');
  }
  if (!body.content || typeof body.content !== 'object') {
    throw new ApiError(400, 'Template content is required.');
  }
};

exports.list = asyncHandler(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const sectionType = typeof req.query.sectionType === 'string' ? req.query.sectionType : '';
  if (sectionType && !validTypes.has(sectionType)) {
    throw new ApiError(400, 'Invalid section type filter.');
  }
  const items = await templates.list({ search, sectionType });
  res.json({ success: true, data: { items, total: items.length } });
});

exports.detail = asyncHandler(async (req, res) => {
  const template = await templates.find(req.params.id);
  if (!template) throw new ApiError(404, 'Template not found.');
  res.json({ success: true, data: template });
});

exports.create = asyncHandler(async (req, res) => {
  validateTemplate(req.body);
  const template = await templates.create(req.body, req.admin.id);
  res.status(201).json({ success: true, data: template });
});

exports.update = asyncHandler(async (req, res) => {
  validateTemplate(req.body);
  const existing = await templates.find(req.params.id);
  if (!existing) throw new ApiError(404, 'Template not found.');
  const template = await templates.update(req.params.id, req.body);
  res.json({ success: true, data: template });
});

exports.remove = asyncHandler(async (req, res) => {
  const [result] = await templates.remove(req.params.id);
  if (!result.affectedRows) throw new ApiError(404, 'Template not found.');
  res.status(204).end();
});

exports.duplicate = asyncHandler(async (req, res) => {
  const template = await templates.duplicate(req.params.id, req.admin.id);
  if (!template) throw new ApiError(404, 'Template not found.');
  res.status(201).json({ success: true, data: template });
});

exports.saveSection = asyncHandler(async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) throw new ApiError(400, 'A template name is required.');
  const template = await templates.fromSection(req.params.id, name, req.admin.id);
  if (!template) throw new ApiError(404, 'Section not found.');
  res.status(201).json({ success: true, data: template });
});

exports.apply = asyncHandler(async (req, res) => {
  const documentId = Number(req.body.documentId);
  if (!Number.isSafeInteger(documentId) || documentId < 1) {
    throw new ApiError(400, 'A valid target CMS document is required.');
  }
  const section = await templates.applyToDocument(req.params.id, documentId, req.admin.id);
  if (!section) throw new ApiError(404, 'Template or target CMS document not found.');
  res.status(201).json({ success: true, data: section });
});
