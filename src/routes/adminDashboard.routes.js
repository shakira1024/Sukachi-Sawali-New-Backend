const express = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/adminDashboard.controller');

const router = express.Router();
router.use(authenticate, authorize('admin'));
router.get('/stats', controller.stats);
router.get('/recent-donations', controller.recentDonations);
router.get('/monthly-donations', controller.monthlyDonations);
router.get('/recent-content', controller.recentContent);

module.exports = router;
