const { pool } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { notify } = require('../services/contactEnquiries.service');
const sizes = new Set([10, 25, 50, 100]);
const clean = (value, max) => String(value || '').trim().slice(0, max);

exports.submit = asyncHandler(async (req, res) => {
  if (clean(req.body.website, 200)) throw new ApiError(400, 'Invalid submission.');
  const firstName = clean(req.body.firstName, 100), lastName = clean(req.body.lastName, 100);
  const email = clean(req.body.email, 254).toLowerCase(), phone = clean(req.body.phone, 30), message = clean(req.body.message, 5000);
  if (!firstName || !lastName || !email || !phone) throw new ApiError(400, 'First name, last name, email and phone are required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Enter a valid email address.');
  if (!/^[0-9+()\-\s]{7,30}$/.test(phone)) throw new ApiError(400, 'Enter a valid phone number.');
  const [recent] = await pool.execute('SELECT id FROM contact_enquiries WHERE email=? AND phone=? AND COALESCE(message,\'\')=? AND created_at >= DATE_SUB(NOW(), INTERVAL 2 MINUTE) LIMIT 1', [email, phone, message]);
  if (recent.length) throw new ApiError(409, 'This enquiry was already received. Please wait before submitting again.');
  const [result] = await pool.execute('INSERT INTO contact_enquiries (first_name,last_name,email,phone,message) VALUES (?,?,?,?,?)', [firstName,lastName,email,phone,message || null]);
  let notificationDelivered = false;
  try { notificationDelivered = (await notify({ firstName,lastName,email,phone,message })).sent; console.info('Contact enquiry notification processed', { enquiryId: result.insertId, delivered: notificationDelivered }); } catch (error) { console.error('Contact enquiry notification failed', { enquiryId: result.insertId, code: error.code || error.name }); }
  res.status(201).json({ success: true, data: { id: result.insertId, notificationDelivered }, message: 'Your enquiry has been received.' });
});

exports.list = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1), pageSize = sizes.has(Number(req.query.pageSize)) ? Number(req.query.pageSize) : 25;
  const sortMap = { latest: 'created_at DESC,id DESC', oldest: 'created_at ASC,id ASC' }; const sort = sortMap[String(req.query.sort || 'latest')];
  if (!sort) throw new ApiError(400, 'Invalid sort.'); const where=[], values=[]; const search=clean(req.query.search, 200);
  if(search){const like=`%${search}%`;where.push('(first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR phone LIKE ?)');values.push(like,like,like,like);}
  for(const [key, operator] of [['from','>='],['to','<']]) { const value=clean(req.query[key],10); if(!value) continue; if(!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ApiError(400, `Invalid ${key} date.`); where.push(key==='to'?'created_at < DATE_ADD(?, INTERVAL 1 DAY)':`created_at ${operator} ?`); values.push(key==='to'?value:`${value} 00:00:00`); }
  const clause=where.length?`WHERE ${where.join(' AND ')}`:''; const [[count]]=await pool.execute(`SELECT COUNT(*) total FROM contact_enquiries ${clause}`,values);
  const [items]=await pool.execute(`SELECT id,first_name firstName,last_name lastName,email,phone,message,created_at createdAt FROM contact_enquiries ${clause} ORDER BY ${sort} LIMIT ? OFFSET ?`,[...values,pageSize,(page-1)*pageSize]);
  res.json({success:true,data:{items,total:Number(count.total),page,pageSize}});
});
exports.get = asyncHandler(async (req,res) => { const [rows]=await pool.execute('SELECT id,first_name firstName,last_name lastName,email,phone,message,created_at createdAt FROM contact_enquiries WHERE id=?',[Number(req.params.id)]); if(!rows.length) throw new ApiError(404,'Enquiry not found.'); res.json({success:true,data:rows[0]}); });
