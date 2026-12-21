const env = require('../config/env');
const AppError = require('../utils/AppError');

function notFoundHandler(req, res, next) {
  const path = String(req.originalUrl || '').split('?')[0];
  next(new AppError(`Ruta no encontrada: ${req.method} ${path}`, 404, 'NOT_FOUND'));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  let statusCode = error.statusCode || 500;
  let message = error.message || 'Ocurrió un error inesperado.';
  let code = error.code || 'INTERNAL_ERROR';
  let details = error.details;

  if (error.name === 'ValidationError' && error.errors) {
    statusCode = 422;
    code = 'MONGO_VALIDATION_ERROR';
    message = 'Revisá los datos ingresados.';
    details = Object.fromEntries(
      Object.entries(error.errors).map(([field, value]) => [field, [value.message]])
    );
  }

  if (error.name === 'CastError') {
    statusCode = 400;
    code = 'INVALID_ID';
    message = 'El identificador enviado no es válido.';
  }

  if (error.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_KEY';
    message = 'Ya existe un registro con esos datos.';
    details = error.keyValue;
  }

  if (error.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'El cuerpo de la solicitud no es JSON válido.';
  }

  if (error.name === 'MulterError') {
    statusCode = 422;
    code = 'UPLOAD_ERROR';
    message =
      error.code === 'LIMIT_FILE_SIZE'
        ? 'La imagen supera el máximo permitido de 4 MB.'
        : 'No pudimos procesar el archivo enviado.';
  }

  if (statusCode >= 500) {
    console.error('[error]', error);
  }

  const body = {
    success: false,
    message:
      statusCode >= 500 && !error.isOperational
        ? 'Ocurrió un error inesperado. Intentá nuevamente.'
        : message,
    code,
  };

  if (details) body.details = details;
  if (env.NODE_ENV !== 'production' && statusCode >= 500) body.stack = error.stack;

  res.status(statusCode).json(body);
}

module.exports = { notFoundHandler, errorHandler };
