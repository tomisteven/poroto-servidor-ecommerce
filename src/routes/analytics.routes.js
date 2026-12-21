const express = require('express');
const controller = require('../controllers/analytics.controller');
const authorize = require('../middlewares/authorize');
const { ROLES } = require('../config/constants');

const router = express.Router();

router.use(authorize(ROLES.ADMIN));
router.get('/analytics/summary', controller.summary);

module.exports = router;
