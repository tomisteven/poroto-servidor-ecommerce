const asyncHandler = require('../utils/asyncHandler');
const { logAudit } = require('../services/audit.service');
const planService = require('../services/subscriptionPlan.service');
const categoryService = require('../services/subscriptionCategory.service');
const adminSubscriptionService = require('../services/adminSubscription.service');
const settingsService = require('../services/subscriptionSettings.service');
const aiContent = require('../services/aiContent.service');

const listPlans = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { items: await planService.listPlans({ includeInactive: true }) } });
});

const listCategories = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { items: await categoryService.listCategories() } });
});

const createCategory = asyncHandler(async (req, res) => {
  const category = await categoryService.createCategory(req.body);
  res.status(201).json({ success: true, data: { category } });
});

const updateCategory = asyncHandler(async (req, res) => {
  const category = await categoryService.updateCategory(req.params.id, req.body);
  res.json({ success: true, data: { category } });
});

const deleteCategory = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await categoryService.deleteCategory(req.params.id) });
});

const getPlan = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { plan: await planService.getPlan(req.params.id) } });
});

const generatePlanSeo = asyncHandler(async (req, res) => {
  const data = await aiContent.generateSubscriptionSeo(req.body);
  await logAudit({
    req,
    action: 'subscription.plan.generate_seo',
    moduleName: 'subscriptions',
    entity: 'SubscriptionPlan',
    changes: { name: req.body.name },
  });
  res.json({ success: true, data });
});

const createPlan = asyncHandler(async (req, res) => {
  const plan = await planService.createPlan(req.body);
  await logAudit({
    req,
    action: 'subscription.plan.create',
    moduleName: 'subscriptions',
    entity: 'SubscriptionPlan',
    entityId: plan.id,
    changes: { name: plan.name, slug: plan.slug },
  });
  res.status(201).json({ success: true, data: { plan } });
});

const updatePlan = asyncHandler(async (req, res) => {
  const plan = await planService.updatePlan(req.params.id, req.body);
  await logAudit({
    req,
    action: 'subscription.plan.update',
    moduleName: 'subscriptions',
    entity: 'SubscriptionPlan',
    entityId: plan.id,
    changes: { name: plan.name, slug: plan.slug },
  });
  res.json({ success: true, data: { plan } });
});

const deletePlan = asyncHandler(async (req, res) => {
  const data = await planService.deletePlan(req.params.id);
  await logAudit({
    req,
    action: 'subscription.plan.delete',
    moduleName: 'subscriptions',
    entity: 'SubscriptionPlan',
    entityId: data.id,
  });
  res.json({ success: true, data });
});

const listSubscriptions = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await adminSubscriptionService.listSubscriptions(req.query) });
});

const getSubscription = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await adminSubscriptionService.getSubscriptionDetail(req.params.id) });
});

const applyAction = asyncHandler(async (req, res) => {
  const data = await adminSubscriptionService.applySubscriptionAction(
    req.params.id,
    req.body,
    req
  );
  await logAudit({
    req,
    action: `subscription.${req.body.action}`,
    moduleName: 'subscriptions',
    entity: 'Subscription',
    entityId: req.params.id,
    changes: req.body,
  });
  res.json({ success: true, data });
});

const getSettings = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await settingsService.getSubscriptionSettings() });
});

const getSchedulerStatus = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await adminSubscriptionService.getSchedulerStatus() });
});

const runScheduler = asyncHandler(async (req, res) => {
  const summary = await adminSubscriptionService.runSchedulerNow();
  await logAudit({
    req,
    action: 'subscription.scheduler.run',
    moduleName: 'subscriptions',
    entity: 'SubscriptionScheduler',
    changes: summary,
  });
  res.json({ success: true, data: summary });
});

const createPreapproval = asyncHandler(async (req, res) => {
  const data = await adminSubscriptionService.createPreapproval(req.params.id, { req });
  await logAudit({
    req,
    action: 'subscription.preapproval.create',
    moduleName: 'subscriptions',
    entity: 'Subscription',
    entityId: req.params.id,
    changes: { preapprovalId: data.preapprovalId, amount: req.body?.amount },
  });
  res.status(201).json({ success: true, data });
});

const createPaymentLink = asyncHandler(async (req, res) => {
  const data = await adminSubscriptionService.createPaymentLink(req.params.id, { req });
  await logAudit({
    req,
    action: 'subscription.payment_link.create',
    moduleName: 'subscriptions',
    entity: 'Subscription',
    entityId: req.params.id,
    changes: { deliveryId: data.delivery?.id || data.delivery?._id, amount: data.delivery?.total },
  });
  res.status(201).json({ success: true, data });
});

const retryPayment = asyncHandler(async (req, res) => {
  const data = await adminSubscriptionService.retryPayment(req.params.id, { req });
  await logAudit({
    req,
    action: 'subscription.payment.retry',
    moduleName: 'subscriptions',
    entity: 'Subscription',
    entityId: req.params.id,
    changes: { mode: data.mode || 'payment_link' },
  });
  res.json({ success: true, data });
});

const syncPayment = asyncHandler(async (req, res) => {
  const data = await adminSubscriptionService.syncPayment(req.params.id);
  await logAudit({
    req,
    action: 'subscription.payment.sync',
    moduleName: 'subscriptions',
    entity: 'Subscription',
    entityId: req.params.id,
    changes: { authorizedPayments: data.authorizedPayments },
  });
  res.json({ success: true, data });
});

const markDeliveryPaid = asyncHandler(async (req, res) => {
  const data = await adminSubscriptionService.markDeliveryPaid(
    req.params.id,
    req.params.deliveryId,
    req.body,
    req
  );
  await logAudit({
    req,
    action: 'subscription.delivery.mark_paid',
    moduleName: 'subscriptions',
    entity: 'SubscriptionDelivery',
    entityId: req.params.deliveryId,
    changes: { amount: req.body?.amount, note: req.body?.note },
  });
  res.json({ success: true, data });
});

const updateSettings = asyncHandler(async (req, res) => {
  const settings = await settingsService.updateSubscriptionSettings(req.body);
  await logAudit({
    req,
    action: 'subscription.settings.update',
    moduleName: 'subscriptions',
    entity: 'SubscriptionSettings',
    changes: req.body,
  });
  res.json({ success: true, data: settings });
});

module.exports = {
  listPlans,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  getPlan,
  generatePlanSeo,
  createPlan,
  updatePlan,
  deletePlan,
  listSubscriptions,
  getSubscription,
  applyAction,
  getSettings,
  getSchedulerStatus,
  runScheduler,
  createPreapproval,
  createPaymentLink,
  retryPayment,
  syncPayment,
  markDeliveryPaid,
  updateSettings,
};
