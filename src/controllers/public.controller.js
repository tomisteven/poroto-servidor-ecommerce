const asyncHandler = require('../utils/asyncHandler');
const settingsService = require('../services/settings.service');
const navigationService = require('../services/navigation.service');

const getSettings = asyncHandler(async (req, res) => {
  const settings = await settingsService.getPublicSettings();
  res.json({ success: true, data: settings });
});

const getNavigation = asyncHandler(async (req, res) => {
  const navigation = await navigationService.getPublicNavigation();
  res.json({ success: true, data: navigation });
});

module.exports = { getSettings, getNavigation };
