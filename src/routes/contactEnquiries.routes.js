const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/contactEnquiries.controller');
router.post('/contact-enquiries', rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { success:false, message:'Too many submissions. Please try again later.' } }), controller.submit);
router.get('/enquiries', authenticate, authorize('admin'), controller.list);
router.get('/enquiries/:id', authenticate, authorize('admin'), controller.get);
module.exports = router;
