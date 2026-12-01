const express = require('express');
const authRoutes = require('./auth.routes');
const adminRoutes = require('./admin.routes');
const publicRoutes = require('./public.routes');
const storefrontRoutes = require('./storefront.routes');
const customerRoutes = require('./customer.routes');
const paymentRoutes = require('./payment.routes');
const posSyncRoutes = require('./pos.sync.routes');
const cronRoutes = require('./cron.routes');

const router = express.Router();

router.get('/health', (req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      service: 'poroto-petshop-api',
      timestamp: new Date().toISOString(),
    },
  });
});

router.use('/auth', authRoutes);

// POS sync routes (deben ir ANTES de /admin para no ser capturadas por adminRoutes)
router.use('/admin/pos', posSyncRoutes);

// Vercel Cron y servicios externos de scheduling (autenticados por CRON_SECRET)
router.use('/internal/cron', cronRoutes);

router.use('/admin', adminRoutes);
router.use('/public', publicRoutes);
router.use('/storefront', storefrontRoutes);
router.use('/account', customerRoutes);
router.use('/payments', paymentRoutes);

module.exports = router;
