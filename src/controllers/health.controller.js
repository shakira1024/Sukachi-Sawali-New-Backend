const { verifyDatabaseConnection } = require('../config/database');

const getHealth = async (req, res, next) => {
  try {
    await verifyDatabaseConnection();
    res.status(200).json({
      success: true,
      data: { api: 'healthy', database: 'connected' },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { getHealth };
