const authService = require('../services/auth.service');
const asyncHandler = require('../utils/asyncHandler');
const { validateLoginIdentifier, validatePassword } = require('../utils/validation');

const login = asyncHandler(async (req, res) => {
  const result = await authService.login(validateLoginIdentifier(req.body.identifier || req.body.email), validatePassword(req.body.password));
  res.status(200).json({ success: true, data: result });
});

const me = asyncHandler(async (req, res) => {
  res.status(200).json({ success: true, data: authService.toPublicAdmin(req.admin) });
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.admin.id);
  res.status(200).json({ success: true, message: 'Logged out successfully.' });
});

const changePassword = asyncHandler(async (req, res) => {
  const currentPassword = validatePassword(req.body.currentPassword, 'Current password');
  const newPassword = validatePassword(req.body.newPassword, 'New password');
  if (currentPassword === newPassword) {
    return res.status(400).json({ success: false, message: 'New password must be different from the current password.' });
  }
  await authService.changePassword(req.admin, currentPassword, newPassword);
  return res.status(200).json({ success: true, message: 'Password changed. Please log in again.' });
});

module.exports = { login, me, logout, changePassword };
