const gallery = require('../services/galleryManagement.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
exports.list = asyncHandler(async (req, res) => res.json({ success: true, data: await gallery.publicList(req.query) }));
exports.detail = asyncHandler(async (req, res) => { const data = await gallery.publicDetail(req.params.slug); if (!data) throw new ApiError(404, 'Published gallery collection not found.'); res.json({ success: true, data }); });
