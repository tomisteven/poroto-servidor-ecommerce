const asyncHandler = require('../utils/asyncHandler');
const analyticsService = require('../services/analytics.service');

const track = asyncHandler(async (req, res) => {
  await analyticsService.recordVisit({
    path: req.body.path,
    referrer: req.body.referrer || '',
    utmSource: req.body.utmSource || '',
    userAgent: req.get('user-agent') || '',
    ip: req.ip || '',
    country: req.get('x-vercel-ip-country') || '',
    city: req.get('x-vercel-ip-city') || '',
  });
  res.status(204).end();
});

const summary = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await analyticsService.getSummary({ days: req.query.days }),
  });
});

module.exports = { track, summary };
