const router = require('express').Router();
const controller = require('../controllers/donationReceipt.controller');

router.get('/receipt', controller.receipt);

module.exports = router;
