const express=require('express'); const {getStatus}=require('../controllers/siteKit.controller'); const authenticate=require('../middleware/authenticate'); const authorize=require('../middleware/authorize'); const router=express.Router();
router.get('/status',authenticate,authorize('admin'),getStatus); module.exports=router;
