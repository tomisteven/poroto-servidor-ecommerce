// Entry compatible con Vercel. El arranque local con puerto y cron vive en
// src/local.js; este archivo solo expone la app Express.
module.exports = require('./app');
