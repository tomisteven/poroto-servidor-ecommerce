const express = require('express');
const controller = require('../controllers/admin.content.controller');
const validate = require('../middlewares/validate');
const authorize = require('../middlewares/authorize');
const { ROLES } = require('../config/constants');
const {
  bannerSchema,
  pageSchema,
  postSchema,
  faqSchema,
  menuSchema,
  redirectSchema,
  homeSectionSchema,
  couponSchema,
  siteSettingsSchema,
  themeSettingsSchema,
  contentGenerationSchema,
} = require('../validators/content.validator');

const router = express.Router();
const editorOnly = authorize(ROLES.ADMIN, ROLES.EDITOR);

router.get('/content/summary', controller.summary);
router.post('/content/generate', editorOnly, validate(contentGenerationSchema), controller.generateContent);

router.get('/content/banners', controller.listBanners);
router.get('/content/banners/:id', controller.getBanner);
router.post('/content/banners', editorOnly, validate(bannerSchema), controller.createBanner);
router.patch('/content/banners/:id', editorOnly, validate(bannerSchema), controller.updateBanner);
router.delete('/content/banners/:id', editorOnly, controller.deleteBanner);

router.get('/content/pages', controller.listPages);
router.get('/content/pages/:id', controller.getPage);
router.post('/content/pages', editorOnly, validate(pageSchema), controller.createPage);
router.patch('/content/pages/:id', editorOnly, validate(pageSchema), controller.updatePage);
router.delete('/content/pages/:id', editorOnly, controller.deletePage);

router.get('/content/posts', controller.listPosts);
router.get('/content/posts/:id', controller.getPost);
router.post('/content/posts', editorOnly, validate(postSchema), controller.createPost);
router.patch('/content/posts/:id', editorOnly, validate(postSchema), controller.updatePost);
router.delete('/content/posts/:id', editorOnly, controller.deletePost);

router.get('/content/faqs', controller.listFaqs);
router.get('/content/faqs/:id', controller.getFaq);
router.post('/content/faqs', editorOnly, validate(faqSchema), controller.createFaq);
router.patch('/content/faqs/:id', editorOnly, validate(faqSchema), controller.updateFaq);
router.delete('/content/faqs/:id', editorOnly, controller.deleteFaq);

router.get('/content/menus', controller.listMenus);
router.get('/content/menus/:id', controller.getMenu);
router.post('/content/menus', editorOnly, validate(menuSchema), controller.createMenu);
router.patch('/content/menus/:id', editorOnly, validate(menuSchema), controller.updateMenu);
router.delete('/content/menus/:id', editorOnly, controller.deleteMenu);

router.get('/content/redirects', controller.listRedirects);
router.post('/content/redirects', editorOnly, validate(redirectSchema), controller.createRedirect);
router.patch('/content/redirects/:id', editorOnly, validate(redirectSchema), controller.updateRedirect);
router.delete('/content/redirects/:id', editorOnly, controller.deleteRedirect);

router.get('/content/home', controller.listHomeSections);
router.get('/content/home/:id', controller.getHomeSection);
router.post('/content/home', editorOnly, validate(homeSectionSchema), controller.createHomeSection);
router.patch('/content/home/:id', editorOnly, validate(homeSectionSchema), controller.updateHomeSection);
router.delete('/content/home/:id', editorOnly, controller.deleteHomeSection);

router.get('/content/coupons', controller.listCoupons);
router.get('/content/coupons/:id', controller.getCoupon);
router.post('/content/coupons', editorOnly, validate(couponSchema), controller.createCoupon);
router.patch('/content/coupons/:id', editorOnly, validate(couponSchema), controller.updateCoupon);
router.delete('/content/coupons/:id', editorOnly, controller.deleteCoupon);

router.get('/settings/site', editorOnly, controller.getSiteSettings);
router.patch('/settings/site', editorOnly, validate(siteSettingsSchema), controller.updateSiteSettings);
router.get('/settings/theme', editorOnly, controller.getThemeSettings);
router.patch('/settings/theme', editorOnly, validate(themeSettingsSchema), controller.updateThemeSettings);
router.post('/settings/theme/publish', editorOnly, controller.publishTheme);

module.exports = router;
