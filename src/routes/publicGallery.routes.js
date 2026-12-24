const router = require('express').Router(); const c = require('../controllers/publicGallery.controller');
router.get('/collections', c.list); router.get('/collections/:slug', c.detail); module.exports = router;
