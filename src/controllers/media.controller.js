const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const media = require('../models/media.model');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { checksum, dimensions, imageMimeTypes, publicUrl, safeRelativePath } = require('../utils/media');

function assertFile(file) {
  if (!file || !imageMimeTypes.has(path.extname(file.originalname).toLowerCase()) || !imageMimeTypes.has(path.extname(file.filename).toLowerCase())) throw new ApiError(400, 'Only approved image formats may be uploaded.');
}

function uploadAsset(file, adminId) {
  assertFile(file);
  const storagePath = safeRelativePath(path.relative(env.media.storagePath, file.path));
  if (!storagePath) throw new ApiError(400, 'Invalid upload path.');
  const mimeType = imageMimeTypes.get(path.extname(file.filename).toLowerCase());
  return Promise.all([checksum(file.path), Promise.resolve(dimensions(file.path, mimeType))]).then(([hash, size]) => media.create({ storagePath, originalFilename: file.originalname, filename: file.filename, title: path.parse(file.originalname).name, mimeType, extension: path.extname(file.filename).slice(1).toLowerCase(), fileSize: file.size, width: size.width, height: size.height, checksum: hash, isPublic: true, createdBy: adminId }));
}

exports.list = asyncHandler(async (req, res) => res.json({ success: true, data: await media.list(req.query, env.media.publicBaseUrl) }));
exports.detail = asyncHandler(async (req, res) => { const item = await media.find(req.params.id, env.media.publicBaseUrl); if (!item || item.is_trashed) throw new ApiError(404, 'Media not found.'); res.json({ success: true, data: item }); });
exports.upload = asyncHandler(async (req, res) => { const files = req.files || []; if (!files.length) throw new ApiError(400, 'Select at least one image.'); const items = []; for (const file of files) items.push(await uploadAsset(file, req.admin.id)); res.status(201).json({ success: true, data: { items: await Promise.all(items.map((item) => media.find(item.id, env.media.publicBaseUrl))) } }); });
exports.update = asyncHandler(async (req, res) => { if (!String(req.body.title || '').trim()) throw new ApiError(400, 'A media title is required.'); if (!(await media.updateMetadata(req.params.id, req.body))) throw new ApiError(404, 'Media not found.'); res.json({ success: true, data: await media.find(req.params.id, env.media.publicBaseUrl) }); });
exports.replace = asyncHandler(async (req, res) => { if (!req.file) throw new ApiError(400, 'Select an image replacement.'); assertFile(req.file); const storagePath = safeRelativePath(path.relative(env.media.storagePath, req.file.path)); const mimeType = imageMimeTypes.get(path.extname(req.file.filename).toLowerCase()); const [hash, size] = await Promise.all([checksum(req.file.path), Promise.resolve(dimensions(req.file.path, mimeType))]); if (!(await media.replace(req.params.id, { storagePath, originalFilename: req.file.originalname, filename: req.file.filename, mimeType, extension: path.extname(req.file.filename).slice(1).toLowerCase(), fileSize: req.file.size, width: size.width, height: size.height, checksum: hash, title: path.parse(req.file.originalname).name }))) throw new ApiError(404, 'Media not found.'); res.json({ success: true, data: await media.find(req.params.id, env.media.publicBaseUrl) }); });
exports.remove = asyncHandler(async (req, res) => { const item = await media.find(req.params.id, env.media.publicBaseUrl); if (!item || item.is_trashed) throw new ApiError(404, 'Media not found.'); const refs = await media.references(item.id, item.url || ''); if (Object.values(refs).some(Boolean)) throw new ApiError(409, 'This media is still referenced and cannot be removed.'); await media.trash(item.id); res.status(204).end(); });
exports.publicFile = asyncHandler(async (req, res) => {
  let requestedPath;
  try {
    const wildcardPath = Array.isArray(req.params.path) ? req.params.path.join('/') : req.params.path;
    requestedPath = decodeURIComponent(wildcardPath || req.path);
  } catch { throw new ApiError(404, 'Media not found.'); }
  const storagePath = safeRelativePath(requestedPath);
  if (!storagePath) throw new ApiError(404, 'Media not found.');
  const { pool } = require('../config/database');
  const [assets] = await pool.execute('SELECT mime_type FROM cms_media_assets WHERE storage_path=? AND is_public=1 AND is_trashed=0 LIMIT 1', [storagePath]);
  const [variants] = assets.length ? [[]] : await pool.execute('SELECT v.mime_type FROM cms_media_variants v INNER JOIN cms_media_assets a ON a.id=v.media_asset_id WHERE v.storage_path=? AND a.is_public=1 AND a.is_trashed=0 LIMIT 1', [storagePath]);
  const item = assets[0] || variants[0];
  if (!item || !String(item.mime_type).startsWith('image/')) throw new ApiError(404, 'Media not found.');
  const target = path.resolve(env.media.storagePath, storagePath);
  if (!target.startsWith(`${env.media.storagePath}${path.sep}`) || !fs.existsSync(target)) throw new ApiError(404, 'Media file not found.');
  res.type(item.mime_type);
  res.set('Cache-Control', 'public, max-age=86400');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.sendFile(target);
});
