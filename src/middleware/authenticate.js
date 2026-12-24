const authService = require('../services/auth.service');

const authenticate = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({ success: false, message: 'Authentication is required.' });
    }
    req.admin = await authService.getAuthenticatedAdmin(token);
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = authenticate;
