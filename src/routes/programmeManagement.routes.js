const router = require('express').Router();
const controller = require('../controllers/programmeManagement.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');

router.use(authenticate, authorize('admin'));
router.get('/programmes', controller.list);
router.post('/programmes', controller.create);
router.get('/programmes/:id', controller.detail);
router.put('/programmes/:id', controller.update);

module.exports = router;
