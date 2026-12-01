const AppError = require('../utils/AppError');

const posAuth = (req, res, next) => {
  const key = process.env.POS_SYNC_API_KEY;

  if (!key) {
    return next(new AppError('POS_SYNC_API_KEY no configurada en el servidor', 503));
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError('Token de acceso requerido', 401, 'MISSING_TOKEN'));
  }

  const token = authHeader.split(' ')[1];
  if (token !== key) {
    return next(new AppError('Token inválido', 401, 'INVALID_TOKEN'));
  }

  next();
};

module.exports = posAuth;
