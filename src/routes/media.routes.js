const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const router = require('express').Router();
const controller = require('../controllers/media.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const env = require('../config/env');
const { imageMimeTypes } = require('../utils/media');

const storage = multer.diskStorage({
  destination(req, file, callback) { const now = new Date(); const dir = path.join(env.media.storagePath, String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0')); fs.mkdirSync(dir, { recursive: true }); callback(null, dir); },
  filename(req, file, callback) { callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`); },
});
const upload = multer({ storage, limits: { fileSize: env.media.maxUploadBytes, files: 10 }, fileFilter(req, file, callback) { callback(null, imageMimeTypes.has(path.extname(file.originalname).toLowerCase())); } });

router.use(authenticate, authorize('admin'));
router.get('/media', controller.list);
router.post('/media/upload', upload.array('files', 10), controller.upload);
router.get('/media/:id', controller.detail);
router.put('/media/:id', controller.update);
router.post('/media/:id/replace', upload.single('file'), controller.replace);
router.delete('/media/:id', controller.remove);

module.exports = router;
