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

const getSettings = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await analyticsService.getExclusionSettings(req.ip),
  });
});

const addExclusion = asyncHandler(async (req, res) => {
  const added = await analyticsService.addExcludedIp(req.body.ip);
  res.json({
    success: true,
    data: {
      ...(await analyticsService.getExclusionSettings(req.ip)),
      added,
    },
  });
});

const removeExclusion = asyncHandler(async (req, res) => {
  const removed = await analyticsService.removeExcludedIp(req.body.ip);
  res.json({
    success: true,
    data: {
      ...(await analyticsService.getExclusionSettings(req.ip)),
      removed,
    },
  });
});

module.exports = {
  track,
  summary,
  getSettings,
  addExclusion,
  removeExclusion,
};
