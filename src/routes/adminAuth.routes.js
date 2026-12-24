const express = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const loginRateLimiter = require('../middleware/loginRateLimiter');
const controller = require('../controllers/adminAuth.controller');

const router = express.Router();
router.post('/login', loginRateLimiter, controller.login);
router.get('/me', authenticate, authorize('admin'), controller.me);
router.post('/logout', authenticate, authorize('admin'), controller.logout);
router.put('/change-password', authenticate, authorize('admin'), controller.changePassword);

module.exports = router;
