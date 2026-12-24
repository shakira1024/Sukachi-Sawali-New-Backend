const sections=require('../models/pageSections.model'),publishing=require('../models/pagePublishing.model'),ApiError=require('../utils/ApiError'),asyncHandler=require('../utils/asyncHandler');
const getDocument=async(req)=>{const doc=await sections.documentById(req.params.documentId);if(!doc)throw new ApiError(404,'Page not found');return doc};
exports.status=asyncHandler(async(req,res)=>res.json({success:true,data:await publishing.state(await getDocument(req))}));
exports.published=asyncHandler(async(req,res)=>{const data=await publishing.published(req.params.documentId);if(!data)throw new ApiError(404,'Published snapshot not found');res.json({success:true,data})});
const change=(action)=>asyncHandler(async(req,res)=>{const version=Number(req.body.version);if(!Number.isSafeInteger(version))throw new ApiError(400,'Document version is required');const data=await publishing.mutate(req.params.documentId,version,req.admin.id,action);if(!data)throw new ApiError(404,'Document not found');res.json({success:true,data})});
exports.publish=change('publishing');exports.update=change('updating');exports.unpublish=change('unpublishing');
