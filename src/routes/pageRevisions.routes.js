const router = require('express').Router();
const controller = require('../controllers/pageRevisions.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');

router.use(authenticate, authorize('admin'));
router.get('/documents/:documentId/revisions', controller.list);
router.get('/revisions/:id', controller.detail);
router.post('/documents/:documentId/revisions', controller.create);
router.get('/documents/:documentId/revisions/compare', controller.compare);
router.post('/revisions/:id/restore', controller.restore);

module.exports = router;
