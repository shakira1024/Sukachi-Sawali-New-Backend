const { pool } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const sizes = new Set([10,25,50,100]);
const sorts = { latest:'created_at DESC,id DESC', oldest:'created_at ASC,id ASC', amount_desc:'amount DESC,id DESC', amount_asc:'amount ASC,id ASC', donor_name:'name ASC,id DESC' };
exports.list = asyncHandler(async (req,res) => {
  const page=Math.max(1,Number(req.query.page)||1), pageSize=sizes.has(Number(req.query.pageSize))?Number(req.query.pageSize):25;
  const sort=sorts[String(req.query.sort||'latest')]; if(!sort) throw new ApiError(400,'Invalid sort.');
  const where=[], values=[]; const search=String(req.query.search||'').trim();
  if(search){ const like=`%${search}%`; where.push('(name LIKE ? OR email LIKE ? OR phone LIKE ? OR name_on_receipt LIKE ? OR payment_id LIKE ? OR receipt_no LIKE ?)'); values.push(like,like,like,like,like,like); }
  const from=String(req.query.from||'').trim(), to=String(req.query.to||'').trim();
  if(from&&!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new ApiError(400,'Invalid from date.'); if(to&&!/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new ApiError(400,'Invalid to date.');
  if(from){where.push('created_at >= ?');values.push(`${from} 00:00:00`)} if(to){where.push('created_at < DATE_ADD(?,INTERVAL 1 DAY)');values.push(to)}
  for(const [key,op] of [['minAmount','>='],['maxAmount','<=']]) if(req.query[key]!==undefined&&req.query[key]!==''){const n=Number(req.query[key]);if(!Number.isFinite(n)||n<0)throw new ApiError(400,`Invalid ${key}.`);where.push(`amount ${op} ?`);values.push(n)}
  const receipt=String(req.query.receipt||'all'); if(!['all','available','unavailable'].includes(receipt))throw new ApiError(400,'Invalid receipt filter.'); if(receipt==='available')where.push("receipt_no IS NOT NULL AND TRIM(receipt_no)<>''");if(receipt==='unavailable')where.push("(receipt_no IS NULL OR TRIM(receipt_no)='')");
  const clause=where.length?`WHERE ${where.join(' AND ')}`:''; const [[count]]=await pool.execute(`SELECT COUNT(*) total FROM donations ${clause}`,values);
  const [rows]=await pool.execute(`SELECT id,name,email,phone,name_on_receipt nameOnReceipt,pan_card panCard,amount,payment_id paymentId,receipt_no receiptNumber,created_at createdAt FROM donations ${clause} ORDER BY ${sort} LIMIT ? OFFSET ?`,[...values,pageSize,(page-1)*pageSize]);
  res.json({success:true,data:{items:rows,total:Number(count.total),page,pageSize}});
});
