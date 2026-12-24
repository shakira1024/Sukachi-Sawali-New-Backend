const ApiError = require('./ApiError');

const requireString = (value, field, minLength = 1) => {
  if (typeof value !== 'string' || value.trim().length < minLength) {
    throw new ApiError(400, `${field} is required.`);
  }
  return value.trim();
};

const validateEmail = (value) => {
  const email = requireString(value, 'Email').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new ApiError(400, 'A valid email is required.');
  }
  return email;
};

const validateLoginIdentifier = (value) => {
  const identifier = requireString(value, 'Username or email');
  if (identifier.length > 254) {
    throw new ApiError(400, 'Username or email is too long.');
  }
  return identifier.toLowerCase();
};

const validatePassword = (value, field = 'Password') => {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128) {
    throw new ApiError(400, `${field} must be 12 to 128 characters long.`);
  }
  return value;
};

module.exports = { requireString, validateEmail, validateLoginIdentifier, validatePassword };
