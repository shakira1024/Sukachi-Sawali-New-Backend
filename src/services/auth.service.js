const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const adminUser = require('../models/adminUser.model');

const ensureJwtConfigured = () => {
  if (!env.jwt.secret || env.jwt.secret.length < 32) {
    throw new ApiError(503, 'Admin authentication is not configured.');
  }
};

const toPublicAdmin = (admin) => ({ id: admin.id, username: admin.username, email: admin.email, displayName: admin.displayName, role: admin.role });

const issueToken = (admin) => {
  ensureJwtConfigured();
  return jwt.sign({ role: admin.role, tokenVersion: admin.tokenVersion }, env.jwt.secret, {
    subject: String(admin.id), expiresIn: env.jwt.expiresIn, issuer: env.jwt.issuer, audience: env.jwt.audience,
  });
};

const login = async (identifier, password) => {
  ensureJwtConfigured();
  const admin = await adminUser.findByLoginIdentifier(identifier);
  const passwordMatches = admin ? await bcrypt.compare(password, admin.passwordHash) : false;
  if (!admin || !admin.isActive || !passwordMatches) {
    throw new ApiError(401, 'Invalid email or password.');
  }
  return { token: issueToken(admin), admin: toPublicAdmin(admin) };
};

const getAuthenticatedAdmin = async (token) => {
  ensureJwtConfigured();
  let payload;
  try {
    payload = jwt.verify(token, env.jwt.secret, { issuer: env.jwt.issuer, audience: env.jwt.audience });
  } catch (error) {
    throw new ApiError(401, 'Invalid or expired authentication token.');
  }
  const admin = await adminUser.findById(payload.sub);
  if (!admin || !admin.isActive || admin.tokenVersion !== payload.tokenVersion) {
    throw new ApiError(401, 'Authentication token has been revoked.');
  }
  return admin;
};

const changePassword = async (admin, currentPassword, newPassword) => {
  const record = await adminUser.findByEmail(admin.email);
  if (!record || !(await bcrypt.compare(currentPassword, record.passwordHash))) {
    throw new ApiError(401, 'Current password is incorrect.');
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await adminUser.updatePassword(admin.id, passwordHash);
};

const logout = (adminId) => adminUser.incrementTokenVersion(adminId);

module.exports = { login, getAuthenticatedAdmin, changePassword, logout, toPublicAdmin };
