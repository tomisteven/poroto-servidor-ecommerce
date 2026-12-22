const express = require('express');
const storefrontController = require('../controllers/storefront.controller');
const orderController = require('../controllers/order.controller');
const analyticsController = require('../controllers/analytics.controller');
const marketingController = require('../controllers/marketing.controller');
const validate = require('../middlewares/validate');
const { optionalAuth } = require('../middlewares/optionalAuth');
const upload = require('../middlewares/upload');
const { validateImageUpload } = require('../middlewares/validateImageUpload');
const {
  checkoutLimiter,
  uploadLimiter,
  chatLimiter,
  trackingLimiter,
  refreshLimiter,
  lookupLimiter,
  geoLimiter,
  visitLimiter,
} = require('../middlewares/rateLimit');
const {
  orderSchema,
  shippingQuoteSchema,
  couponValidateSchema,
  contactSchema,
  newsletterSchema,
  cardPaymentSchema,
} = require('../validators/order.validator');
const { customSubscriptionSchema, planSubscriptionQuoteSchema, planSubscriptionSchema } = require('../validators/subscription.validator');
const { chatSchema } = require('../validators/chat.validator');
const { visitSchema } = require('../validators/analytics.validator');
const { unsubscribeSchema } = require('../validators/marketing.validator');

const router = express.Router();

router.get('/home', storefrontController.home);
router.get('/products', storefrontController.products);
router.get('/products/:slug', storefrontController.product);
router.get('/categories', storefrontController.categories);
router.get('/categories/:slug', storefrontController.category);
router.get('/brands', storefrontController.brands);
router.get('/brands/:slug', storefrontController.brand);
router.get('/banners', storefrontController.banners);
router.get('/pages/:slug', storefrontController.page);
router.get('/posts', storefrontController.posts);
router.get('/posts/:slug', storefrontController.post);
router.get('/faqs', storefrontController.faqs);
router.get('/search', storefrontController.search);
router.get('/sitemap', storefrontController.sitemap);
router.get('/redirects', storefrontController.redirects);
router.get('/settings', storefrontController.settings);
router.get('/subscriptions', storefrontController.subscriptions);
router.get('/subscriptions/custom', storefrontController.customSubscriptionPlan);
router.get('/subscriptions/catalog', storefrontController.subscriptionCatalog);
router.get('/subscriptions/plans/:slug', storefrontController.subscriptionPlan);
router.post(
  '/subscriptions/plans/:slug/quote',
  checkoutLimiter,
  optionalAuth,
  validate(planSubscriptionQuoteSchema),
  storefrontController.quoteSubscriptionPlan
);
router.post(
  '/subscriptions/plans/:slug',
  checkoutLimiter,
  optionalAuth,
  validate(planSubscriptionSchema),
  storefrontController.createSubscriptionPlan
);
router.post(
  '/subscriptions/custom',
  checkoutLimiter,
  optionalAuth,
  validate(customSubscriptionSchema),
  storefrontController.createCustomSubscription
);

router.get('/shipping/reverse-geocode', geoLimiter, storefrontController.reverseGeocode);
router.get('/shipping/address-search', geoLimiter, storefrontController.addressSearch);
router.post('/chat', chatLimiter, validate(chatSchema), storefrontController.chat);
router.post('/visit', visitLimiter, validate(visitSchema), analyticsController.track);
router.post('/shipping/quote', lookupLimiter, validate(shippingQuoteSchema), storefrontController.shippingQuote);
router.post('/coupons/validate', lookupLimiter, validate(couponValidateSchema), storefrontController.validateCoupon);
router.post('/contact', checkoutLimiter, validate(contactSchema), storefrontController.contact);
router.post('/newsletter', checkoutLimiter, validate(newsletterSchema), storefrontController.newsletter);
router.post(
  '/newsletter/unsubscribe',
  lookupLimiter,
  validate(unsubscribeSchema),
  marketingController.unsubscribe
);

router.post('/orders', checkoutLimiter, optionalAuth, validate(orderSchema), orderController.create);
router.get('/orders/:orderNumber', trackingLimiter, optionalAuth, orderController.get);
router.post(
  '/orders/:orderNumber/payment',
  checkoutLimiter,
  optionalAuth,
  validate(cardPaymentSchema),
  orderController.payWithCard
);
router.post(
  '/orders/:orderNumber/cancel',
  checkoutLimiter,
  optionalAuth,
  orderController.cancel
);
router.post(
  '/orders/:orderNumber/receipt',
  uploadLimiter,
  optionalAuth,
  upload.single('file'),
  validateImageUpload,
  orderController.uploadReceipt
);

module.exports = router;
