const AppError = require('../utils/AppError');

function authorize(...roles) {
  return function authorizeMiddleware(req, res, next) {
    if (!req.user) {
      return next(new AppError('Necesitás iniciar sesión.', 401, 'UNAUTHENTICATED'));
    }

    if (roles.length > 0 && !roles.includes(req.user.role)) {
      return next(
        new AppError('No tenés permisos para realizar esta acción.', 403, 'FORBIDDEN')
      );
    }

    return next();
  };
}

module.exports = authorize;
