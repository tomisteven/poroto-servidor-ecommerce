const express = require('express');
const env = require('../config/env');
const asyncHandler = require('../utils/asyncHandler');
const orderService = require('../services/order.service');
const subscriptionScheduler = require('../services/subscriptionScheduler.service');
const { timingSafeEqualStrings } = require('../utils/safeCompare');

const router = express.Router();

function cronAuth(req, res, next) {
  const secret = env.CRON_SECRET;
  if (!secret) {
    return res.status(503).json({
      success: false,
      code: 'CRON_SECRET_NOT_CONFIGURED',
      message: 'CRON_SECRET no está configurada en el servidor.',
    });
  }

  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ')
    ? authorization.slice(7).trim()
    : (req.get('x-cron-secret') || '').trim();

  if (!token || !timingSafeEqualStrings(token, secret)) {
    return res.status(401).json({
      success: false,
      code: 'INVALID_CRON_SECRET',
      message: 'Token de cron inválido.',
    });
  }

  return next();
}

const expireOrders = asyncHandler(async (req, res) => {
  const expired = await orderService.expirePendingOrders();
  res.json({ success: true, data: { expired, ranAt: new Date().toISOString() } });
});

const runSubscriptions = asyncHandler(async (req, res) => {
  const summary = await subscriptionScheduler.runSubscriptionScheduler();
  res.json({ success: true, data: { summary, ranAt: new Date().toISOString() } });
});

router.get('/orders', cronAuth, expireOrders);
router.post('/orders', cronAuth, expireOrders);
router.get('/subscriptions', cronAuth, runSubscriptions);
router.post('/subscriptions', cronAuth, runSubscriptions);

module.exports = router;
