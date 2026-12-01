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

module.exports = {
  isConfigured,
  folderPath,
  uploadBuffer,
  destroy,
};
