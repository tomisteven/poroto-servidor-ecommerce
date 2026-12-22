const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const storefrontService = require('../services/storefront.service');
const shippingService = require('../services/shipping.service');
const couponService = require('../services/coupon.service');
const emailService = require('../services/email.service');
const marketingService = require('../services/marketing.service');
const planService = require('../services/subscriptionPlan.service');
const subscriptionSettingsService = require('../services/subscriptionSettings.service');
const customSubscriptionService = require('../services/customSubscription.service');
const planSubscriptionService = require('../services/planSubscription.service');
const storeChatService = require('../services/storeChat.service');
const { getPublicSettings } = require('../services/settings.service');

const home = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.getHome() });
});

const products = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.listProducts(req.query) });
});

const product = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.getProductBySlug(req.params.slug) });
});

const categories = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { items: await storefrontService.getCategoryTree() } });
});

const category = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.getCategoryBySlug(req.params.slug) });
});

const brands = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { items: await storefrontService.listBrands() } });
});

const brand = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.getBrandBySlug(req.params.slug) });
});

const banners = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { items: await storefrontService.listBanners(req.query.position) } });
});

const page = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.getPageBySlug(req.params.slug) });
});

const posts = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.listPosts(req.query) });
});

const post = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.getPostBySlug(req.params.slug) });
});

const faqs = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { groups: await storefrontService.listFaqs() } });
});

const search = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.search(req.query) });
});

const sitemap = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await storefrontService.getSitemapData() });
});

const redirects = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { items: await storefrontService.listRedirects() } });
});

const shippingQuote = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await shippingService.quoteShipping(req.body) });
});

const reverseGeocode = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: { location: await shippingService.reverseGeocode(req.query) },
  });
});

const addressSearch = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: { items: await shippingService.searchAddresses(req.query.q) },
  });
});

const validateCoupon = asyncHandler(async (req, res) => {
  const coupon = await couponService.validateCoupon({
    ...req.body,
    user: req.user || null,
  });
  res.json({ success: true, data: { coupon } });
});

const contact = asyncHandler(async (req, res) => {
  const result = await emailService.sendContactMessage(req.body);
  if (!result?.sent) {
    throw new AppError(
      'No pudimos enviar tu consulta en este momento. Escribinos por WhatsApp.',
      503,
      'CONTACT_DELIVERY_FAILED'
    );
  }
  res.status(201).json({
    success: true,
    data: {
      message: 'Recibimos tu consulta. Te respondemos a la brevedad.',
      emailSent: true,
    },
  });
});

const newsletter = asyncHandler(async (req, res) => {
  await marketingService.subscribeFromNewsletter(req.body.email);
  const result = await emailService.sendNewsletterWelcome({ email: req.body.email });
  if (!result?.sent) {
    throw new AppError(
      'No pudimos completar tu suscripción en este momento. Intentá más tarde.',
      503,
      'NEWSLETTER_DELIVERY_FAILED'
    );
  }
  res.status(201).json({
    success: true,
    data: { message: 'Gracias por sumarte. Ya estás en nuestra lista.' },
  });
});

const settings = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await getPublicSettings() });
});

const subscriptions = asyncHandler(async (req, res) => {
  const [plans, settingsData] = await Promise.all([
    planService.listPlans(),
    subscriptionSettingsService.getPublicSubscriptionSettings(),
  ]);

  res.json({
    success: true,
    data: { plans: plans.map(planService.publicPlan), settings: settingsData },
  });
});

const subscriptionCatalog = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { items: await customSubscriptionService.getCustomCatalog() } });
});

const customSubscriptionPlan = asyncHandler(async (req, res) => {
  const plan = await customSubscriptionService.getCustomPlan();
  res.json({ success: true, data: { plan: planService.serializePlan(plan) } });
});

const createCustomSubscription = asyncHandler(async (req, res) => {
  const data = await customSubscriptionService.createCustomSubscription({
    ...req.body,
    user: req.user || null,
  });
  res.status(201).json({ success: true, data });
});

const subscriptionPlan = asyncHandler(async (req, res) => {
  const plan = await planSubscriptionService.getPlanBySlug(req.params.slug);
  res.json({ success: true, data: { plan: planService.publicPlan(plan) } });
});

const quoteSubscriptionPlan = asyncHandler(async (req, res) => {
  const data = await planSubscriptionService.quotePlan({
    slug: req.params.slug,
    ...req.body,
  });
  res.json({ success: true, data });
});

const createSubscriptionPlan = asyncHandler(async (req, res) => {
  const data = await planSubscriptionService.createPlanSubscription({
    slug: req.params.slug,
    ...req.body,
    user: req.user || null,
  });
  res.status(201).json({ success: true, data });
});

const chat = asyncHandler(async (req, res) => {
  const data = await storeChatService.answerStoreQuestion({
    message: req.body.message,
    history: req.body.history || [],
  });
  res.json({ success: true, data });
});

module.exports = {
  home,
  products,
  product,
  categories,
  category,
  brands,
  brand,
  banners,
  page,
  posts,
  post,
  faqs,
  search,
  sitemap,
  redirects,
  shippingQuote,
  reverseGeocode,
  addressSearch,
  validateCoupon,
  contact,
  newsletter,
  settings,
  subscriptions,
  subscriptionCatalog,
  customSubscriptionPlan,
  createCustomSubscription,
  subscriptionPlan,
  quoteSubscriptionPlan,
  createSubscriptionPlan,
  chat,
};
