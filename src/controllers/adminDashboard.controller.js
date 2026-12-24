const dashboard = require('../services/dashboard.service');
const asyncHandler = require('../utils/asyncHandler');

const respond = (operation) => asyncHandler(async (req, res) => {
  const data = await operation();
  res.status(200).json({ success: true, data });
});

module.exports = {
  stats: respond(dashboard.getStats),
  recentDonations: respond(() => dashboard.getRecentDonations(10)),
  monthlyDonations: respond(dashboard.getMonthlyDonations),
  recentContent: respond(() => dashboard.getRecentContent(10)),
};
