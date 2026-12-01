const authorize = require('../src/middlewares/authorize');

function run(middleware, req) {
  const next = jest.fn();
  middleware(req, {}, next);
  return next;
}

describe('authorize', () => {
  test('permite un rol autorizado', () => {
    const next = run(authorize('admin', 'editor'), { user: { role: 'editor' } });
    expect(next).toHaveBeenCalledWith();
  });

  test('rechaza un rol no autorizado con 403', () => {
    const next = run(authorize('admin'), { user: { role: 'operador' } });
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 403, code: 'FORBIDDEN' })
    );
  });

  test('rechaza una request sin usuario con 401', () => {
    const next = run(authorize('admin'), {});
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 401, code: 'UNAUTHENTICATED' })
    );
  });
});
