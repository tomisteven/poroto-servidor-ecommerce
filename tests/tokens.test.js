const mongoose = require('mongoose');
const {
  hashToken,
  signAccessToken,
  verifyAccessToken,
  verifyRefreshToken,
  issueSession,
} = require('../src/utils/tokens');

function buildUser(overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    role: 'admin',
    refreshTokens: [],
    save: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const req = { ip: '127.0.0.1', get: () => 'jest-test' };

describe('tokens', () => {
  test('firma y verifica un access token', () => {
    const user = buildUser();
    const token = signAccessToken(user);
    const payload = verifyAccessToken(token);

    expect(payload.sub).toBe(user._id.toString());
    expect(payload.role).toBe('admin');
    expect(payload.type).toBe('access');
  });

  test('rechaza un access token inválido', () => {
    expect(() => verifyAccessToken('token.invalido')).toThrow(
      expect.objectContaining({ code: 'INVALID_TOKEN', statusCode: 401 })
    );
  });

  test('issueSession guarda el refresh token hasheado y nunca en texto plano', async () => {
    const user = buildUser();
    const tokens = await issueSession(user, req);

    expect(user.save).toHaveBeenCalledTimes(1);
    expect(user.refreshTokens).toHaveLength(1);
    expect(user.refreshTokens[0].tokenHash).toBe(hashToken(tokens.refreshToken));
    expect(user.refreshTokens[0].tokenHash).not.toBe(tokens.refreshToken);

    const payload = verifyRefreshToken(tokens.refreshToken);
    expect(payload.sub).toBe(user._id.toString());
    expect(payload.type).toBe('refresh');
  });

  test('issueSession descarta refresh tokens vencidos', async () => {
    const expired = {
      tokenHash: 'viejo',
      expiresAt: new Date(Date.now() - 60_000),
    };
    const user = buildUser({ refreshTokens: [expired] });

    await issueSession(user, req);

    expect(user.refreshTokens).toHaveLength(1);
    expect(user.refreshTokens[0].tokenHash).not.toBe('viejo');
  });

  test('hashToken es determinístico', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).not.toBe(hashToken('abd'));
  });
});
