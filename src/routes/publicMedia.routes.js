const router = require('express').Router();
const { publicFile } = require('../controllers/media.controller');

router.get('/*path', publicFile);

module.exports = router;
