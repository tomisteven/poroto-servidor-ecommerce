const Menu = require('../models/Menu');
const Category = require('../models/Category');
const Page = require('../models/Page');

async function resolveItem(item) {
  const resolved = {
    ...item,
    children: await resolveItems(item.children || []),
  };

  if (resolved.url) return resolved;

  if (resolved.type === 'category' && resolved.referenceId) {
    const category = await Category.findById(resolved.referenceId).select('slug').lean();
    if (category) resolved.url = `/${category.slug}`;
  }

  if (resolved.type === 'page' && resolved.referenceId) {
    const page = await Page.findById(resolved.referenceId).select('slug').lean();
    if (page) resolved.url = `/${page.slug}`;
  }

  return resolved;
}

async function resolveItems(items = []) {
  return Promise.all(items.map(resolveItem));
}

async function getPublicNavigation() {
  const menus = await Menu.find({ isActive: true }).sort('location').lean();
  const resolved = await Promise.all(
    menus.map(async (menu) => ({
      ...menu,
      items: await resolveItems(menu.items || []),
    }))
  );

  return { menus: resolved };
}

module.exports = { getPublicNavigation };
