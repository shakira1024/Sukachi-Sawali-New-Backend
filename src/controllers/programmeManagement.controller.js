const programmes = require('../services/programmeManagement.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

exports.list = asyncHandler(async (req, res) => res.json({ success: true, data: await programmes.list(req.query) }));
exports.detail = asyncHandler(async (req, res) => { const programme = await programmes.find(req.params.id); if (!programme) throw new ApiError(404, 'Programme not found'); res.json({ success: true, data: programme }); });
exports.create = asyncHandler(async (req, res) => { try { res.status(201).json({ success: true, data: await programmes.create(req.body, req.admin.id) }); } catch (error) { throw new ApiError(400, error.message); } });
exports.update = asyncHandler(async (req, res) => { try { const programme = await programmes.update(req.params.id, req.body, req.admin.id); if (!programme) throw new ApiError(404, 'Programme not found'); res.json({ success: true, data: programme }); } catch (error) { throw new ApiError(error.message === 'CONFLICT' ? 409 : 400, error.message === 'CONFLICT' ? 'Programme changed elsewhere.' : error.message); } });
exports.navigation = asyncHandler(async (req, res) => res.json({ success: true, data: await programmes.publicNavigation() }));
