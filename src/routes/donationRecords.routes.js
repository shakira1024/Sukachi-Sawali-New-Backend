const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/donationRecords.controller');
router.use(authenticate, authorize('admin'));
router.get('/donations', controller.list);
module.exports = router;
