const env = require('../config/env');

const isProduction = env.NODE_ENV === 'production';

function baseCookieOptions() {
  const options = {
    httpOnly: true,
    secure: isProduction,
    sameSite: env.COOKIE_SAMESITE,
  };

  if (env.COOKIE_DOMAIN) {
    options.domain = env.COOKIE_DOMAIN;
  }

  return options;
}

function accessCookieOptions() {
  return { ...baseCookieOptions(), path: '/', maxAge: env.ACCESS_COOKIE_MAX_AGE };
}

function refreshCookieOptions() {
  return {
    ...baseCookieOptions(),
    path: '/api/auth',
    maxAge: env.REFRESH_COOKIE_MAX_AGE,
  };
}

function setAuthCookies(res, { accessToken, refreshToken }) {
  res.cookie('accessToken', accessToken, accessCookieOptions());
  res.cookie('refreshToken', refreshToken, refreshCookieOptions());
}

function clearAuthCookies(res) {
  res.clearCookie('accessToken', { ...baseCookieOptions(), path: '/' });
  res.clearCookie('refreshToken', { ...baseCookieOptions(), path: '/api/auth' });
}

module.exports = {
  accessCookieOptions,
  refreshCookieOptions,
  setAuthCookies,
  clearAuthCookies,
};
