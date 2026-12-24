const { pool } = require('../config/database');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

// A receipt is intentionally available only when the donor supplies both the
// receipt number and the email recorded with the donation. This mirrors a
// private donation receipt without exposing the donor register publicly.
exports.receipt = asyncHandler(async (req, res) => {
  const receiptNumber = String(req.query.receipt || '').trim();
  const email = String(req.query.email || '').trim().toLowerCase();

  if (!receiptNumber || !email) {
    throw new ApiError(400, 'Receipt number and donation email are required.');
  }

  const [[donation]] = await pool.execute(
    `SELECT name, name_on_receipt AS nameOnReceipt, amount,
            payment_id AS paymentId, receipt_no AS receiptNumber, created_at AS createdAt
       FROM donations
      WHERE receipt_no = ? AND LOWER(email) = ?
      LIMIT 1`,
    [receiptNumber, email],
  );

  if (!donation) throw new ApiError(404, 'No matching donation receipt was found.');
  res.json({ success: true, data: donation });
});
