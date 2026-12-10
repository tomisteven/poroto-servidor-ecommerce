const SubscriptionCategory = require('../models/SubscriptionCategory');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const AppError = require('../utils/AppError');
const { uniqueSlug } = require('../utils/slug');

function serializeCategory(category) {
  if (!category) return null;
  return {
    ...category,
    id: category._id ? category._id.toString() : category.id,
    _id: undefined,
  };
}

async function listCategories({ includeInactive = true } = {}) {
  const filter = includeInactive ? {} : { isActive: true };
  const categories = await SubscriptionCategory.find(filter).sort('order name').lean();
  return categories.map(serializeCategory);
}

async function createCategory(data = {}) {
  const prepared = {
    name: String(data.name || '').trim(),
    description: String(data.description || '').trim(),
    order: Math.max(Number(data.order) || 0, 0),
    isActive: data.isActive !== false,
    slug: data.slug ? data.slug : await uniqueSlug(SubscriptionCategory, data.name),
  };
  const category = await SubscriptionCategory.create(prepared);
  return serializeCategory(category.toObject());
}

async function updateCategory(id, data = {}) {
  const category = await SubscriptionCategory.findById(id);
  if (!category) throw new AppError('La categoría no existe.', 404, 'SUBSCRIPTION_CATEGORY_NOT_FOUND');
  category.name = String(data.name || category.name).trim();
  category.description =
    data.description === undefined ? category.description : String(data.description || '').trim();
  category.order = Math.max(Number(data.order ?? category.order) || 0, 0);
  category.isActive = data.isActive === undefined ? category.isActive : data.isActive !== false;
  if (data.slug) {
    category.slug = await uniqueSlug(SubscriptionCategory, data.slug, category._id);
  }
  await category.save();
  return serializeCategory(category.toObject());
}

async function deleteCategory(id) {
  const category = await SubscriptionCategory.findById(id);
  if (!category) throw new AppError('La categoría no existe.', 404, 'SUBSCRIPTION_CATEGORY_NOT_FOUND');
  const plans = await SubscriptionPlan.countDocuments({ category: id });
  if (plans > 0) {
    throw new AppError(
      'No podés eliminar una categoría con planes asociados.',
      409,
      'SUBSCRIPTION_CATEGORY_IN_USE',
      { plans }
    );
  }
  await category.deleteOne();
  return { id: id.toString() };
}

module.exports = {
  serializeCategory,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
};
