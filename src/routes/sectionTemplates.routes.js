const router = require('express').Router();
const controller = require('../controllers/sectionTemplates.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');

router.use(authenticate, authorize('admin'));
router.get('/section-templates', controller.list);
router.post('/section-templates', controller.create);
router.get('/section-templates/:id', controller.detail);
router.put('/section-templates/:id', controller.update);
router.delete('/section-templates/:id', controller.remove);
router.post('/section-templates/:id/duplicate', controller.duplicate);
router.post('/section-templates/:id/apply', controller.apply);
router.post('/sections/:id/save-as-template', controller.saveSection);

module.exports = router;
