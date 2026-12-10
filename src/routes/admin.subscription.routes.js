const express = require('express');
const controller = require('../controllers/subscription.controller');
const validate = require('../middlewares/validate');
const authorize = require('../middlewares/authorize');
const { ROLES } = require('../config/constants');
const {
  subscriptionPlanSchema,
  subscriptionCategorySchema,
  subscriptionSettingsSchema,
  subscriptionActionSchema,
  subscriptionPaymentMarkSchema,
  subscriptionSeoGenerationSchema,
} = require('../validators/subscription.validator');

const router = express.Router();
const editorOnly = authorize(ROLES.ADMIN, ROLES.EDITOR);

router.get('/subscriptions/settings', controller.getSettings);
router.patch(
  '/subscriptions/settings',
  editorOnly,
  validate(subscriptionSettingsSchema),
  controller.updateSettings
);

router.get('/subscriptions/plans', controller.listPlans);
router.get('/subscriptions/categories', controller.listCategories);
router.post(
  '/subscriptions/categories',
  editorOnly,
  validate(subscriptionCategorySchema),
  controller.createCategory
);
router.patch(
  '/subscriptions/categories/:id',
  editorOnly,
  validate(subscriptionCategorySchema),
  controller.updateCategory
);
router.delete('/subscriptions/categories/:id', editorOnly, controller.deleteCategory);
router.post(
  '/subscriptions/plans',
  editorOnly,
  validate(subscriptionPlanSchema),
  controller.createPlan
);
router.post(
  '/subscriptions/plans/generate-seo',
  editorOnly,
  validate(subscriptionSeoGenerationSchema),
  controller.generatePlanSeo
);
router.get('/subscriptions/plans/:id', controller.getPlan);
router.patch(
  '/subscriptions/plans/:id',
  editorOnly,
  validate(subscriptionPlanSchema),
  controller.updatePlan
);
router.delete('/subscriptions/plans/:id', editorOnly, controller.deletePlan);

router.get('/subscriptions', controller.listSubscriptions);
router.get('/subscriptions/scheduler/status', controller.getSchedulerStatus);
router.post('/subscriptions/scheduler/run', editorOnly, controller.runScheduler);
router.get('/subscriptions/:id', controller.getSubscription);
router.post(
  '/subscriptions/:id/actions',
  editorOnly,
  validate(subscriptionActionSchema),
  controller.applyAction
);
router.post('/subscriptions/:id/preapproval', editorOnly, controller.createPreapproval);
router.post('/subscriptions/:id/payment-link', editorOnly, controller.createPaymentLink);
router.post('/subscriptions/:id/retry-payment', editorOnly, controller.retryPayment);
router.post('/subscriptions/:id/sync-payment', editorOnly, controller.syncPayment);
router.post(
  '/subscriptions/:id/deliveries/:deliveryId/mark-paid',
  editorOnly,
  validate(subscriptionPaymentMarkSchema),
  controller.markDeliveryPaid
);

module.exports = router;
