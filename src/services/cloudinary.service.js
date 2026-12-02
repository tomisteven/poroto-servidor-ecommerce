const { v2: cloudinary } = require('cloudinary');
const env = require('../config/env');
const AppError = require('../utils/AppError');

let configured = false;

function isConfigured() {
  return Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
}

function ensureConfigured() {
  if (!isConfigured()) {
    throw new AppError(
      'Cloudinary no está configurado. Completá CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET.',
      503,
      'MEDIA_NOT_CONFIGURED'
    );
  }

  if (!configured) {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    configured = true;
  }
}

function folderPath(folder) {
  return [env.CLOUDINARY_FOLDER, folder]
    .filter(Boolean)
    .join('/')
    .replace(/\/+/g, '/')
    .replace(/^\/|\/$/g, '');
}

function uploadBuffer(buffer, { folder = 'general' } = {}) {
  ensureConfigured();

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: folderPath(folder),
        resource_type: 'image',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp', 'avif'],
        use_filename: true,
        unique_filename: true,
        overwrite: false,
      },
      (error, result) => {
        if (error) {
          reject(
            new AppError(
              'No pudimos subir la imagen a Cloudinary. Intentá nuevamente.',
              502,
              'CLOUDINARY_UPLOAD_ERROR'
            )
          );
          return;
        }

        resolve(result);
      }
    );

    stream.end(buffer);
  });
}

async function destroy(publicId) {
  ensureConfigured();

  try {
    return await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true,
    });
  } catch (error) {
    throw new AppError(
      'No pudimos eliminar la imagen de Cloudinary. Intentá nuevamente.',
      502,
      'CLOUDINARY_DELETE_ERROR'
    );
  }
}

function signUpload({ folder = 'banners', resourceType = 'video' } = {}) {
  ensureConfigured();

  if (!['image', 'video'].includes(resourceType)) {
    throw new AppError('Tipo de archivo no válido.', 422, 'INVALID_MEDIA_TYPE');
  }

  const timestamp = Math.round(Date.now() / 1000);
  const targetFolder = folderPath(folder);
  const signature = cloudinary.utils.api_sign_request(
    { timestamp, folder: targetFolder },
    env.CLOUDINARY_API_SECRET
  );

  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    timestamp,
    signature,
    folder: targetFolder,
    resourceType,
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`,
  };
}

module.exports = {
  isConfigured,
  folderPath,
  uploadBuffer,
  signUpload,
  destroy,
};
