const ApiError = require('../utils/ApiError');

const authorize = (...roles) => (req, res, next) => {
  if (!req.admin || !roles.includes(req.admin.role)) {
    return next(new ApiError(403, 'You do not have permission to access this resource.'));
  }
  return next();
};

module.exports = authorize;
