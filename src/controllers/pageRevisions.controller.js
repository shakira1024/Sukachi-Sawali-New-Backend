const sections = require('../models/pageSections.model');
const revisions = require('../models/pageRevisions.model');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

exports.list = asyncHandler(async (req, res) => {
  const document = await sections.documentById(req.params.documentId);
  if (!document) throw new ApiError(404, 'Page not found');
  res.json({ success: true, data: { document, revisions: await revisions.list(document.id) } });
});

exports.detail = asyncHandler(async (req, res) => {
  const revision = await revisions.find(req.params.id);
  if (!revision) throw new ApiError(404, 'Revision not found');
  res.json({ success: true, data: revision });
});

exports.create = asyncHandler(async (req, res) => {
  const id = await revisions.createSnapshot(req.params.documentId, req.admin.id, 'Manual draft snapshot');
  res.status(201).json({ success: true, data: { id } });
});

exports.compare = asyncHandler(async (req, res) => {
  const fromId = Number(req.query.from);
  const toId = req.query.to ? Number(req.query.to) : null;
  if (!Number.isSafeInteger(fromId) || (toId && !Number.isSafeInteger(toId))) {
    throw new ApiError(400, 'Valid revision identifiers are required');
  }
  const comparison = await revisions.compare(req.params.documentId, fromId, toId);
  if (!comparison) throw new ApiError(404, 'Revision not found for this document');
  res.json({ success: true, data: comparison });
});

exports.restore = asyncHandler(async (req, res) => {
  const result = await revisions.restore(req.params.id, req.admin.id);
  if (!result) throw new ApiError(404, 'Revision not found');
  res.json({ success: true, data: result });
});
