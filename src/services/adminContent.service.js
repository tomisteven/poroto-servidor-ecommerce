const Banner = require('../models/Banner');
const HomeSection = require('../models/HomeSection');
const Page = require('../models/Page');
const Post = require('../models/Post');
const Faq = require('../models/Faq');
const Menu = require('../models/Menu');
const Redirect = require('../models/Redirect');
const Coupon = require('../models/Coupon');
const SiteSettings = require('../models/SiteSettings');
const ThemeSettings = require('../models/ThemeSettings');
const Order = require('../models/Order');
const Product = require('../models/Product');
const AppError = require('../utils/AppError');
const cleanHtml = require('../utils/sanitizeHtml');
const { uniqueSlug } = require('../utils/slug');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { resolveImage } = require('./media.service');
const { revalidate } = require('./revalidate.service');
const { normalizeProductDisplay } = require('./settings.service');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function listDocuments(Model, query = {}, options = {}) {
  const { page, limit, skip } = parsePagination(query, {
    defaultLimit: options.defaultLimit || 20,
    maxLimit: options.maxLimit || 100,
  });
  const filter = { ...(options.baseFilter || {}) };
  const search = String(query.search || '').trim();

  if (search && options.searchFields?.length) {
    const escaped = escapeRegex(search);
    filter.$or = options.searchFields.map((field) => ({
      [field]: { $regex: escaped, $options: 'i' },
    }));
  }

  const [items, total] = await Promise.all([
    Model.find(filter).sort(options.sort || '-createdAt').skip(skip).limit(limit).lean(),
    Model.countDocuments(filter),
  ]);

  return { items, pagination: buildPagination(total, page, limit) };
}

function normalizeMenuItems(items = []) {
  return items.map((item) => ({
    label: String(item.label || '').trim().slice(0, 80),
    url: String(item.url || '').trim().slice(0, 500),
    type: ['link', 'category', 'page', 'group'].includes(item.type) ? item.type : 'link',
    referenceId: item.referenceId || null,
    order: Number(item.order) || 0,
    isActive: item.isActive !== false,
    openInNewTab: Boolean(item.openInNewTab),
    children: normalizeMenuItems(item.children || []),
  }));
}

function normalizeRedirect(value) {
  // Sin espacios ni caracteres de control: además de normalizar, evita que un
  // destino como "/\t/evil.com" se interprete como "//evil.com" al redirigir.
  const raw = String(value || '')
    .replace(/[\u0000-\u0020\u007f]/g, '')
    .trim();
  if (!raw) return '/';
  return `/${raw.replace(/^\/+/, '')}`;
}

// La sección de texto enriquecido del home se renderiza como HTML en el
// storefront. Se sanea igual que páginas, posts y descripciones de producto.
function sanitizeHomeSectionContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return content;
  const clean = { ...content };
  if (typeof clean.text === 'string') clean.text = cleanHtml(clean.text);
  return clean;
}

function prepareHomeSection(data) {
  const prepared = { ...data };
  if (data.content !== undefined) {
    prepared.content = sanitizeHomeSectionContent(data.content);
  }
  if (data.draftContent !== undefined && data.draftContent !== null) {
    prepared.draftContent = sanitizeHomeSectionContent(data.draftContent);
  }
  return prepared;
}

async function getBanner(id) {
  const banner = await Banner.findById(id).lean();
  if (!banner) throw new AppError('El banner no existe.', 404, 'BANNER_NOT_FOUND');
  return banner;
}

async function prepareBanner(data, existing = null) {
  const prepared = { ...data };
  prepared.template = data.template || existing?.template || 'onda';
  prepared.highlights = Array.isArray(data.highlights)
    ? data.highlights.slice(0, 3).map((item) => ({
        title: String(item?.title || '').trim(),
        text: String(item?.text || '').trim(),
      }))
    : [];
  prepared.imageDesktop = data.imageDesktop ? await resolveImage(data.imageDesktop) : null;
  prepared.imageMobile = data.imageMobile ? await resolveImage(data.imageMobile) : null;
  if (existing && !data.imageDesktop) prepared.imageDesktop = null;
  if (existing && !data.imageMobile) prepared.imageMobile = null;
  if (prepared.position === 'hero') {
    // Las plantillas de portada son estáticas: usan una única foto y textos.
    prepared.imageMobile = null;
    prepared.videoDesktop = null;
    prepared.videoMobile = null;
    prepared.titleEffect = 'none';
    prepared.darkOverlay = false;
  }
  return prepared;
}

async function ensureSingleActiveHero(banner) {
  if (banner.position !== 'hero' || !banner.isActive) return;
  await Banner.updateMany(
    { _id: { $ne: banner._id }, position: 'hero', isActive: true },
    { $set: { isActive: false } }
  );
}

async function ensureSingleActivePopup(banner) {
  if (banner.position !== 'popup' || !banner.isActive) return;
  await Banner.updateMany(
    { _id: { $ne: banner._id }, position: 'popup', isActive: true },
    { $set: { isActive: false } }
  );
}

async function createBanner(data) {
  const banner = await Banner.create(await prepareBanner(data));
  await ensureSingleActiveHero(banner);
  await ensureSingleActivePopup(banner);
  await revalidate(['content', 'home', 'banners'], ['/']);
  return banner.toJSON();
}

async function updateBanner(id, data) {
  const banner = await Banner.findById(id);
  if (!banner) throw new AppError('El banner no existe.', 404, 'BANNER_NOT_FOUND');
  banner.set(await prepareBanner(data, banner));
  await banner.save();
  await ensureSingleActiveHero(banner);
  await ensureSingleActivePopup(banner);
  await revalidate(['content', 'home', 'banners'], ['/']);
  return banner.toJSON();
}

async function deleteBanner(id) {
  const banner = await Banner.findByIdAndDelete(id);
  if (!banner) throw new AppError('El banner no existe.', 404, 'BANNER_NOT_FOUND');
  await revalidate(['content', 'home', 'banners'], ['/']);
  return { id };
}

async function listPages(query) {
  return listDocuments(Page, query, {
    searchFields: ['title', 'slug'],
    sort: 'order -createdAt',
  });
}

async function getPage(id) {
  const page = await Page.findById(id).lean();
  if (!page) throw new AppError('La página no existe.', 404, 'PAGE_NOT_FOUND');
  return page;
}

async function preparePage(data, existing = null) {
  const prepared = { ...data };
  prepared.content = cleanHtml(data.content);
  prepared.draftContent = cleanHtml(data.draftContent);
  prepared.coverImage = data.coverImage ? await resolveImage(data.coverImage) : null;

  if (data.slug) prepared.slug = await uniqueSlug(Page, data.slug, existing?._id);
  else if (!existing) prepared.slug = await uniqueSlug(Page, data.title);
  else delete prepared.slug;

  if (data.status === 'publicado' && !data.publishedAt) {
    prepared.publishedAt = existing?.publishedAt || new Date();
  }

  return prepared;
}

async function createPage(data) {
  const page = await Page.create(await preparePage(data));
  await revalidate(['content', 'pages'], [`/${page.slug}`]);
  return page.toJSON();
}

async function updatePage(id, data) {
  const page = await Page.findById(id);
  if (!page) throw new AppError('La página no existe.', 404, 'PAGE_NOT_FOUND');
  page.set(await preparePage(data, page));
  await page.save();
  await revalidate(['content', 'pages'], [`/${page.slug}`]);
  return page.toJSON();
}

async function deletePage(id) {
  const page = await Page.findByIdAndDelete(id);
  if (!page) throw new AppError('La página no existe.', 404, 'PAGE_NOT_FOUND');
  await revalidate(['content', 'pages'], [`/${page.slug}`]);
  return { id };
}

async function listPosts(query) {
  return listDocuments(Post, query, {
    searchFields: ['title', 'slug'],
    sort: '-publishedAt -createdAt',
  });
}

async function getPost(id) {
  const post = await Post.findById(id).populate('author', 'name email').lean();
  if (!post) throw new AppError('El artículo no existe.', 404, 'POST_NOT_FOUND');
  return post;
}

async function preparePost(data, existing = null) {
  const prepared = { ...data };
  prepared.content = cleanHtml(data.content);
  prepared.draftContent = cleanHtml(data.draftContent);
  prepared.coverImage = data.coverImage ? await resolveImage(data.coverImage) : null;
  prepared.categories = [...new Set((data.categories || []).map((item) => item.trim()).filter(Boolean))];
  prepared.tags = [...new Set((data.tags || []).map((item) => item.trim()).filter(Boolean))];

  if (data.slug) prepared.slug = await uniqueSlug(Post, data.slug, existing?._id);
  else if (!existing) prepared.slug = await uniqueSlug(Post, data.title);
  else delete prepared.slug;

  if (data.status === 'publicado' && !data.publishedAt) {
    prepared.publishedAt = existing?.publishedAt || new Date();
  }

  return prepared;
}

async function createPost(data) {
  const post = await Post.create(await preparePost(data));
  await revalidate(['content', 'posts'], ['/blog', `/blog/${post.slug}`]);
  return post.toJSON();
}

async function updatePost(id, data) {
  const post = await Post.findById(id);
  if (!post) throw new AppError('El artículo no existe.', 404, 'POST_NOT_FOUND');
  post.set(await preparePost(data, post));
  await post.save();
  await revalidate(['content', 'posts'], ['/blog', `/blog/${post.slug}`]);
  return post.toJSON();
}

async function deletePost(id) {
  const post = await Post.findByIdAndDelete(id);
  if (!post) throw new AppError('El artículo no existe.', 404, 'POST_NOT_FOUND');
  await revalidate(['content', 'posts'], ['/blog', `/blog/${post.slug}`]);
  return { id };
}

async function listFaqs(query) {
  return listDocuments(Faq, query, {
    searchFields: ['question', 'answer', 'category'],
    sort: 'category order',
    defaultLimit: 100,
    maxLimit: 200,
  });
}

async function getFaq(id) {
  const faq = await Faq.findById(id).lean();
  if (!faq) throw new AppError('La pregunta no existe.', 404, 'FAQ_NOT_FOUND');
  return faq;
}

async function createFaq(data) {
  const faq = await Faq.create(data);
  await revalidate(['content', 'faqs'], ['/preguntas-frecuentes']);
  return faq.toJSON();
}

async function updateFaq(id, data) {
  const faq = await Faq.findById(id);
  if (!faq) throw new AppError('La pregunta no existe.', 404, 'FAQ_NOT_FOUND');
  faq.set(data);
  await faq.save();
  await revalidate(['content', 'faqs'], ['/preguntas-frecuentes']);
  return faq.toJSON();
}

async function deleteFaq(id) {
  const faq = await Faq.findByIdAndDelete(id);
  if (!faq) throw new AppError('La pregunta no existe.', 404, 'FAQ_NOT_FOUND');
  await revalidate(['content', 'faqs'], ['/preguntas-frecuentes']);
  return { id };
}

async function listMenus() {
  const items = await Menu.find().sort('location name').lean();
  return { items };
}

async function getMenu(id) {
  const menu = await Menu.findById(id).lean();
  if (!menu) throw new AppError('El menú no existe.', 404, 'MENU_NOT_FOUND');
  return menu;
}

async function prepareMenu(data) {
  return { ...data, items: normalizeMenuItems(data.items) };
}

async function createMenu(data) {
  const menu = await Menu.create(await prepareMenu(data));
  await revalidate(['navigation'], ['/']);
  return menu.toJSON();
}

async function updateMenu(id, data) {
  const menu = await Menu.findById(id);
  if (!menu) throw new AppError('El menú no existe.', 404, 'MENU_NOT_FOUND');
  menu.set(await prepareMenu(data));
  await menu.save();
  await revalidate(['navigation'], ['/']);
  return menu.toJSON();
}

async function deleteMenu(id) {
  const menu = await Menu.findByIdAndDelete(id);
  if (!menu) throw new AppError('El menú no existe.', 404, 'MENU_NOT_FOUND');
  await revalidate(['navigation'], ['/']);
  return { id };
}

async function listRedirects(query) {
  return listDocuments(Redirect, query, {
    searchFields: ['from', 'to'],
    sort: '-createdAt',
    defaultLimit: 100,
    maxLimit: 200,
  });
}

async function createRedirect(data) {
  const redirect = await Redirect.create({
    ...data,
    from: normalizeRedirect(data.from),
    to: normalizeRedirect(data.to),
  });
  await revalidate(['content']);
  return redirect.toJSON();
}

async function updateRedirect(id, data) {
  const redirect = await Redirect.findById(id);
  if (!redirect) throw new AppError('La redirección no existe.', 404, 'REDIRECT_NOT_FOUND');
  redirect.set({
    ...data,
    from: normalizeRedirect(data.from),
    to: normalizeRedirect(data.to),
  });
  await redirect.save();
  await revalidate(['content']);
  return redirect.toJSON();
}

async function deleteRedirect(id) {
  const redirect = await Redirect.findByIdAndDelete(id);
  if (!redirect) throw new AppError('La redirección no existe.', 404, 'REDIRECT_NOT_FOUND');
  await revalidate(['content']);
  return { id };
}

async function listHomeSections() {
  const items = await HomeSection.find().sort('order').lean();
  return { items };
}

async function getHomeSection(id) {
  const section = await HomeSection.findById(id).lean();
  if (!section) throw new AppError('La sección no existe.', 404, 'HOME_SECTION_NOT_FOUND');
  return section;
}

async function createHomeSection(data) {
  const prepared = prepareHomeSection(data);
  const section = await HomeSection.create({
    ...prepared,
    publishedAt:
      prepared.status === 'publicado' ? prepared.publishedAt || new Date() : prepared.publishedAt,
  });
  await revalidate(['content', 'home'], ['/']);
  return section.toJSON();
}

async function updateHomeSection(id, data) {
  const section = await HomeSection.findById(id);
  if (!section) throw new AppError('La sección no existe.', 404, 'HOME_SECTION_NOT_FOUND');
  const prepared = prepareHomeSection(data);
  section.set({
    ...prepared,
    publishedAt:
      prepared.status === 'publicado'
        ? prepared.publishedAt || section.publishedAt || new Date()
        : prepared.publishedAt,
  });
  await section.save();
  await revalidate(['content', 'home'], ['/']);
  return section.toJSON();
}

async function deleteHomeSection(id) {
  const section = await HomeSection.findByIdAndDelete(id);
  if (!section) throw new AppError('La sección no existe.', 404, 'HOME_SECTION_NOT_FOUND');
  await revalidate(['content', 'home'], ['/']);
  return { id };
}

async function listCoupons(query) {
  return listDocuments(Coupon, query, {
    searchFields: ['code', 'description'],
    sort: '-createdAt',
    defaultLimit: 100,
    maxLimit: 200,
  });
}

async function getCoupon(id) {
  const coupon = await Coupon.findById(id).lean();
  if (!coupon) throw new AppError('El cupón no existe.', 404, 'COUPON_NOT_FOUND');
  return coupon;
}

async function createCoupon(data) {
  const coupon = await Coupon.create({ ...data, usedCount: 0 });
  return coupon.toJSON();
}

async function updateCoupon(id, data) {
  const coupon = await Coupon.findById(id);
  if (!coupon) throw new AppError('El cupón no existe.', 404, 'COUPON_NOT_FOUND');
  coupon.set(data);
  await coupon.save();
  return coupon.toJSON();
}

async function deleteCoupon(id) {
  const coupon = await Coupon.findByIdAndDelete(id);
  if (!coupon) throw new AppError('El cupón no existe.', 404, 'COUPON_NOT_FOUND');
  return { id };
}

async function getSummary() {
  const [
    banners,
    pages,
    posts,
    faqs,
    menus,
    redirects,
    coupons,
    homeSections,
    orders,
    pendingOrders,
    customers,
    products,
  ] = await Promise.all([
    Banner.countDocuments(),
    Page.countDocuments(),
    Post.countDocuments(),
    Faq.countDocuments(),
    Menu.countDocuments(),
    Redirect.countDocuments(),
    Coupon.countDocuments(),
    HomeSection.countDocuments(),
    Order.countDocuments(),
    Order.countDocuments({ status: 'pendiente_pago' }),
    Order.distinct('customer.email'),
    Product.countDocuments({ status: 'activo' }),
  ]);

  return {
    banners,
    pages,
    posts,
    faqs,
    menus,
    redirects,
    coupons,
    homeSections,
    orders,
    pendingOrders,
    customers: customers.filter(Boolean).length,
    activeProducts: products,
  };
}

async function getSiteSettings() {
  const settings = await SiteSettings.findOne({ key: 'site' }).lean();
  return settings || { key: 'site' };
}

async function updateSiteSettings(data) {
  const settings = await SiteSettings.findOneAndUpdate(
    { key: 'site' },
    { $set: data },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  ).lean();
  await revalidate(['settings', 'navigation'], ['/', '/checkout']);
  return settings;
}

async function getThemeSettings() {
  const theme = await ThemeSettings.findOne({ key: 'theme' }).lean();
  return theme || { key: 'theme' };
}

async function prepareTheme(data, existing = null) {
  const prepared = { ...data };
  for (const key of ['logoLight', 'logoDark', 'favicon', 'ogImage']) {
    if (data[key]) prepared[key] = await resolveImage(data[key]);
    else if (existing && data[key] === null) prepared[key] = null;
  }
  const existingDisplay = existing?.productDisplay
    ? typeof existing.productDisplay.toObject === 'function'
      ? existing.productDisplay.toObject()
      : existing.productDisplay
    : {};
  const incomingDisplay =
    data.productDisplay && typeof data.productDisplay === 'object' ? data.productDisplay : {};
  prepared.productDisplay = normalizeProductDisplay({ ...existingDisplay, ...incomingDisplay });
  return prepared;
}

async function updateThemeSettings(data) {
  const existing = await ThemeSettings.findOne({ key: 'theme' });
  const prepared = await prepareTheme(data, existing);
  const theme = await ThemeSettings.findOneAndUpdate(
    { key: 'theme' },
    { $set: prepared },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  ).lean();
  await revalidate(['settings', 'theme'], ['/']);
  return theme;
}

async function publishTheme() {
  const theme = await ThemeSettings.findOne({ key: 'theme' });
  if (!theme) throw new AppError('El tema no existe.', 404, 'THEME_NOT_FOUND');
  theme.publishedAt = new Date();
  await theme.save();
  await revalidate(['settings', 'theme'], ['/']);
  return theme.toJSON();
}

module.exports = {
  listDocuments,
  getBanner,
  createBanner,
  updateBanner,
  deleteBanner,
  listPages,
  getPage,
  createPage,
  updatePage,
  deletePage,
  listPosts,
  getPost,
  createPost,
  updatePost,
  deletePost,
  listFaqs,
  getFaq,
  createFaq,
  updateFaq,
  deleteFaq,
  listMenus,
  getMenu,
  createMenu,
  updateMenu,
  deleteMenu,
  listRedirects,
  createRedirect,
  updateRedirect,
  deleteRedirect,
  listHomeSections,
  getHomeSection,
  createHomeSection,
  updateHomeSection,
  deleteHomeSection,
  sanitizeHomeSectionContent,
  normalizeRedirect,
  listCoupons,
  getCoupon,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  getSummary,
  getSiteSettings,
  updateSiteSettings,
  getThemeSettings,
  updateThemeSettings,
  publishTheme,
};
