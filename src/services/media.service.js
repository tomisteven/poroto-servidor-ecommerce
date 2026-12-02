const MediaAsset = require('../models/MediaAsset');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const Banner = require('../models/Banner');
const Page = require('../models/Page');
const Post = require('../models/Post');
const ThemeSettings = require('../models/ThemeSettings');
const AppError = require('../utils/AppError');
const cloudinary = require('./cloudinary.service');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { MEDIA_FOLDERS } = require('../validators/media.validator');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function defaultAlt(filename = '') {
  const clean = filename
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return (clean || 'Imagen').slice(0, 180);
}

function serializeMedia(document) {
  if (!document) return null;
  if (typeof document.toJSON === 'function') return document.toJSON();
  return {
    ...document,
    id: document._id?.toString(),
    _id: undefined,
  };
}

async function listMedia(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 24, maxLimit: 100 });
  const filter = {};

  if (query.folder && MEDIA_FOLDERS.includes(query.folder)) {
    filter.folder = query.folder;
  }

  if (query.tag) {
    filter.tags = query.tag;
  }

  const search = String(query.search || '').trim();
  if (search) {
    const escaped = escapeRegex(search);
    filter.$or = [
      { alt: { $regex: escaped, $options: 'i' } },
      { tags: { $regex: escaped, $options: 'i' } },
    ];
  }

  const [items, total] = await Promise.all([
    MediaAsset.find(filter)
      .populate('uploadedBy', 'name email')
      .sort('-createdAt')
      .skip(skip)
      .limit(limit),
    MediaAsset.countDocuments(filter),
  ]);

  return {
    items: items.map(serializeMedia),
    pagination: buildPagination(total, page, limit),
  };
}

async function getMedia(id) {
  const media = await MediaAsset.findById(id).populate('uploadedBy', 'name email');
  if (!media) throw new AppError('La imagen no existe.', 404, 'MEDIA_NOT_FOUND');
  return serializeMedia(media);
}

async function uploadMedia({ file, folder, alt, tags, user }) {
  if (!file) {
    throw new AppError('Seleccioná una imagen para subir.', 422, 'FILE_REQUIRED');
  }

  const result = await cloudinary.uploadBuffer(file.buffer, { folder });

  try {
    const media = await MediaAsset.create({
      url: result.secure_url,
      publicId: result.public_id,
      folder,
      alt: alt || defaultAlt(file.originalname),
      width: result.width || 0,
      height: result.height || 0,
      format: result.format || '',
      bytes: result.bytes || file.size || 0,
      tags: tags || [],
      uploadedBy: user?._id || null,
    });

    return serializeMedia(await media.populate('uploadedBy', 'name email'));
  } catch (error) {
    await cloudinary.destroy(result.public_id).catch(() => {});
    throw error;
  }
}

async function updateMedia(id, data) {
  const media = await MediaAsset.findById(id);
  if (!media) throw new AppError('La imagen no existe.', 404, 'MEDIA_NOT_FOUND');

  media.alt = data.alt;
  media.folder = data.folder;
  media.tags = data.tags || [];
  await media.save();

  return serializeMedia(await media.populate('uploadedBy', 'name email'));
}

async function getMediaUsage(publicId) {
  const [products, categories, brands, banners, pages, posts, themes] = await Promise.all([
    Product.countDocuments({ 'images.publicId': publicId }),
    Category.countDocuments({ 'image.publicId': publicId }),
    Brand.countDocuments({ 'logo.publicId': publicId }),
    Banner.countDocuments({
      $or: [{ 'imageDesktop.publicId': publicId }, { 'imageMobile.publicId': publicId }],
    }),
    Page.countDocuments({ 'coverImage.publicId': publicId }),
    Post.countDocuments({ 'coverImage.publicId': publicId }),
    ThemeSettings.countDocuments({
      $or: [
        { 'logoLight.publicId': publicId },
        { 'logoDark.publicId': publicId },
        { 'favicon.publicId': publicId },
        { 'ogImage.publicId': publicId },
      ],
    }),
  ]);

  return { products, categories, brands, banners, pages, posts, themes };
}

async function deleteMedia(id) {
  const media = await MediaAsset.findById(id);
  if (!media) throw new AppError('La imagen no existe.', 404, 'MEDIA_NOT_FOUND');

  const usage = await getMediaUsage(media.publicId);
  const totalUsage = Object.values(usage).reduce((total, count) => total + count, 0);

  if (totalUsage > 0) {
    throw new AppError(
      'No podés eliminar una imagen que está en uso. Quitála primero de los contenidos que la usan.',
      409,
      'MEDIA_IN_USE',
      usage
    );
  }

  const result = await cloudinary.destroy(media.publicId);
  if (result?.result && result.result !== 'ok' && result.result !== 'not found') {
    throw new AppError(
      'Cloudinary no confirmó la eliminación de la imagen.',
      502,
      'CLOUDINARY_DELETE_ERROR'
    );
  }

  await media.deleteOne();
  return { id: media._id.toString(), publicId: media.publicId };
}

function normalizeImages(images, assets) {
  const assetMap = new Map(assets.map((asset) => [asset.publicId, asset]));

  const normalized = images.map((image, index) => {
    const asset = assetMap.get(image.publicId);

    return {
      url: asset.url,
      publicId: asset.publicId,
      alt: image.alt || asset.alt,
      order: Number.isFinite(image.order) ? image.order : index,
      isPrimary: Boolean(image.isPrimary),
    };
  });

  normalized.sort((a, b) => a.order - b.order);

  let hasPrimary = false;
  normalized.forEach((image, index) => {
    image.order = index;
    if (image.isPrimary && !hasPrimary) {
      hasPrimary = true;
    } else {
      image.isPrimary = false;
    }
  });

  if (!hasPrimary && normalized.length > 0) {
    normalized[0].isPrimary = true;
  }

  return normalized;
}

async function resolveImages(images = []) {
  if (!images.length) return [];

  const publicIds = [...new Set(images.map((image) => image.publicId))];
  const assets = await MediaAsset.find({ publicId: { $in: publicIds } }).lean();
  const found = new Set(assets.map((asset) => asset.publicId));
  const missing = publicIds.filter((publicId) => !found.has(publicId));

  if (missing.length > 0) {
    throw new AppError(
      'Una o más imágenes no existen en la biblioteca de medios.',
      422,
      'MEDIA_NOT_FOUND',
      { publicIds: missing }
    );
  }

  return normalizeImages(images, assets);
}

async function resolveImage(image) {
  if (!image) return null;
  const [resolved] = await resolveImages([image]);
  return resolved || null;
}

function getMediaStatus() {
  return {
    configured: cloudinary.isConfigured(),
    folder: cloudinary.folderPath('general'),
    maxFileSizeMb: 4,
    allowedFormats: ['JPG', 'PNG', 'WEBP', 'AVIF'],
    video: {
      enabled: cloudinary.isConfigured(),
      allowedFormats: ['MP4', 'WEBM', 'MOV'],
      mode: 'direct',
    },
  };
}

function createUploadSignature({ folder = 'banners', resourceType = 'video' } = {}) {
  return cloudinary.signUpload({ folder, resourceType });
}

module.exports = {
  listMedia,
  getMedia,
  uploadMedia,
  updateMedia,
  deleteMedia,
  resolveImages,
  resolveImage,
  getMediaStatus,
  createUploadSignature,
  serializeMedia,
  defaultAlt,
  normalizeImages,
};
