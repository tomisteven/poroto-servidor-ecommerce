const express = require('express');
const controller = require('../controllers/analytics.controller');
const authorize = require('../middlewares/authorize');
const validate = require('../middlewares/validate');
const { ROLES } = require('../config/constants');
const { analyticsExclusionSchema } = require('../validators/analytics.validator');

const router = express.Router();

router.use(authorize(ROLES.ADMIN));
router.get('/analytics/summary', controller.summary);
router.get('/analytics/settings', controller.getSettings);
router.post(
  '/analytics/exclusions',
  validate(analyticsExclusionSchema),
  controller.addExclusion
);
router.delete(
  '/analytics/exclusions',
  validate(analyticsExclusionSchema),
  controller.removeExclusion
);

module.exports = router;
