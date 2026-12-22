const express = require('express');
const adminController = require('../controllers/admin.controller');
const catalogRoutes = require('./admin.catalog.routes');
const mediaRoutes = require('./admin.media.routes');
const contentRoutes = require('./admin.content.routes');
const orderRoutes = require('./admin.orders.routes');
const userRoutes = require('./admin.users.routes');
const subscriptionRoutes = require('./admin.subscription.routes');
const analyticsRoutes = require('./analytics.routes');
const marketingRoutes = require('./admin.marketing.routes');
const { authenticate } = require('../middlewares/auth');
const authorize = require('../middlewares/authorize');
const { STAFF_ROLES } = require('../config/constants');

const router = express.Router();

router.use(authenticate, authorize(...STAFF_ROLES));

router.get('/ping', adminController.ping);
router.use('/users', userRoutes);
router.use(catalogRoutes);
router.use(mediaRoutes);
router.use(contentRoutes);
router.use(orderRoutes);
router.use(subscriptionRoutes);
router.use(analyticsRoutes);
router.use(marketingRoutes);

module.exports = router;
