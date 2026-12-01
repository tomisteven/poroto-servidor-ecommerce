const asyncHandler = require('../utils/asyncHandler');
const content = require('../services/adminContent.service');
const aiContent = require('../services/aiContent.service');

const summary = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await content.getSummary() });
});

const generateContent = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await aiContent.generateContent(req.body) });
});

const listBanners = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: await content.listDocuments(
      require('../models/Banner'),
      req.query,
      { searchFields: ['name', 'title'], sort: 'position order' }
    ),
  });
});
const getBanner = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getBanner(req.params.id) }));
const createBanner = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await content.createBanner(req.body) }));
const updateBanner = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updateBanner(req.params.id, req.body) }));
const deleteBanner = asyncHandler(async (req, res) => res.json({ success: true, data: await content.deleteBanner(req.params.id) }));

const listPages = asyncHandler(async (req, res) => res.json({ success: true, data: await content.listPages(req.query) }));
const getPage = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getPage(req.params.id) }));
const createPage = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await content.createPage(req.body) }));
const updatePage = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updatePage(req.params.id, req.body) }));
const deletePage = asyncHandler(async (req, res) => res.json({ success: true, data: await content.deletePage(req.params.id) }));

const listPosts = asyncHandler(async (req, res) => res.json({ success: true, data: await content.listPosts(req.query) }));
const getPost = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getPost(req.params.id) }));
const createPost = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await content.createPost(req.body) }));
const updatePost = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updatePost(req.params.id, req.body) }));
const deletePost = asyncHandler(async (req, res) => res.json({ success: true, data: await content.deletePost(req.params.id) }));

const listFaqs = asyncHandler(async (req, res) => res.json({ success: true, data: await content.listFaqs(req.query) }));
const getFaq = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getFaq(req.params.id) }));
const createFaq = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await content.createFaq(req.body) }));
const updateFaq = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updateFaq(req.params.id, req.body) }));
const deleteFaq = asyncHandler(async (req, res) => res.json({ success: true, data: await content.deleteFaq(req.params.id) }));

const listMenus = asyncHandler(async (req, res) => res.json({ success: true, data: await content.listMenus() }));
const getMenu = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getMenu(req.params.id) }));
const createMenu = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await content.createMenu(req.body) }));
const updateMenu = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updateMenu(req.params.id, req.body) }));
const deleteMenu = asyncHandler(async (req, res) => res.json({ success: true, data: await content.deleteMenu(req.params.id) }));

const listRedirects = asyncHandler(async (req, res) => res.json({ success: true, data: await content.listRedirects(req.query) }));
const createRedirect = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await content.createRedirect(req.body) }));
const updateRedirect = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updateRedirect(req.params.id, req.body) }));
const deleteRedirect = asyncHandler(async (req, res) => res.json({ success: true, data: await content.deleteRedirect(req.params.id) }));

const listHomeSections = asyncHandler(async (req, res) => res.json({ success: true, data: await content.listHomeSections() }));
const getHomeSection = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getHomeSection(req.params.id) }));
const createHomeSection = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await content.createHomeSection(req.body) }));
const updateHomeSection = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updateHomeSection(req.params.id, req.body) }));
const deleteHomeSection = asyncHandler(async (req, res) => res.json({ success: true, data: await content.deleteHomeSection(req.params.id) }));

const listCoupons = asyncHandler(async (req, res) => res.json({ success: true, data: await content.listCoupons(req.query) }));
const getCoupon = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getCoupon(req.params.id) }));
const createCoupon = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: await content.createCoupon(req.body) }));
const updateCoupon = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updateCoupon(req.params.id, req.body) }));
const deleteCoupon = asyncHandler(async (req, res) => res.json({ success: true, data: await content.deleteCoupon(req.params.id) }));

const getSiteSettings = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getSiteSettings() }));
const updateSiteSettings = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updateSiteSettings(req.body) }));
const getThemeSettings = asyncHandler(async (req, res) => res.json({ success: true, data: await content.getThemeSettings() }));
const updateThemeSettings = asyncHandler(async (req, res) => res.json({ success: true, data: await content.updateThemeSettings(req.body) }));
const publishTheme = asyncHandler(async (req, res) => res.json({ success: true, data: await content.publishTheme() }));

module.exports = {
  summary,
  generateContent,
  listBanners, getBanner, createBanner, updateBanner, deleteBanner,
  listPages, getPage, createPage, updatePage, deletePage,
  listPosts, getPost, createPost, updatePost, deletePost,
  listFaqs, getFaq, createFaq, updateFaq, deleteFaq,
  listMenus, getMenu, createMenu, updateMenu, deleteMenu,
  listRedirects, createRedirect, updateRedirect, deleteRedirect,
  listHomeSections, getHomeSection, createHomeSection, updateHomeSection, deleteHomeSection,
  listCoupons, getCoupon, createCoupon, updateCoupon, deleteCoupon,
  getSiteSettings, updateSiteSettings, getThemeSettings, updateThemeSettings, publishTheme,
};
