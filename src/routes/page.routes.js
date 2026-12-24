const express = require('express');
const { getPageBySlug, getPages } = require('../controllers/page.controller');
const publicCms = require('../controllers/publicCms.controller');

const router = express.Router();
router.get('/', getPages);
router.get('/legacy/:slug', getPageBySlug);
router.get('/public/:slug', publicCms.page);

module.exports = router;
