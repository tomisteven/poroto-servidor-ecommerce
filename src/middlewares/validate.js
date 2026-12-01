const AppError = require('../utils/AppError');

function validate(schema, source = 'body') {
  return function validateMiddleware(req, res, next) {
    const result = schema.safeParse(req[source]);

    if (!result.success) {
      return next(
        new AppError(
          'Revisá los datos ingresados.',
          422,
          'VALIDATION_ERROR',
          result.error.flatten().fieldErrors
        )
      );
    }

    req[source] = result.data;
    return next();
  };
}

module.exports = validate;
