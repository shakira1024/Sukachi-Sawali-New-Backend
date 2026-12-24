const express = require('express');
const { getProgrammes } = require('../controllers/programme.controller');
const { navigation } = require('../controllers/programmeManagement.controller');

const router = express.Router();
router.get('/navigation', navigation);
router.get('/', getProgrammes);

module.exports = router;
