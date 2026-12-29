// All settings are read here, once. The rest of the code imports this file.
require('dotenv').config({ quiet: true });

const text = (value) => (value || '').trim();
const noSlash = (value) => text(value).replace(/\/+$/, '');

const isProduction = process.env.NODE_ENV === 'production';
const frontendUrl = noSlash(process.env.FRONTEND_URL) || 'http://127.0.0.1:5500';

function originOf(url) {
  try { return new URL(url).origin; } catch (e) { return null; }
}

// Websites that may call this API
const corsOrigins = new Set();
if (originOf(frontendUrl)) corsOrigins.add(originOf(frontendUrl));
text(process.env.CORS_ORIGINS).split(',').map(noSlash).filter(Boolean).forEach((o) => corsOrigins.add(o));
if (!isProduction) {
  corsOrigins.add('http://localhost:5500');
  corsOrigins.add('http://127.0.0.1:5500');
}

const config = {
  isProduction,
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  frontendUrl,                                        // used in Telegram links
  publicApiUrl: noSlash(process.env.PUBLIC_API_URL),  // used so Telegram can show photos
  corsOrigins: [...corsOrigins],
  trustProxy: process.env.TRUST_PROXY === 'true' || isProduction,
  authRateLimitMax: Number(process.env.RATE_LIMIT_AUTH_MAX) || 30,
  telegram: {
    token: text(process.env.TELEGRAM_BOT_TOKEN),
    adminChatId: text(process.env.TELEGRAM_ADMIN_CHAT_ID),
    channelId: text(process.env.TELEGRAM_CHANNEL_ID),
    apiBase: noSlash(process.env.TELEGRAM_API_BASE) || 'https://api.telegram.org'
  }
};

// Stop the server at start-up when something important is missing
function assertConfig() {
  const problems = [];
  if (!config.jwtSecret || config.jwtSecret.length < 16) {
    problems.push('JWT_SECRET is missing or too short (use at least 16 random characters).');
  }
  if (config.isProduction) {
    if (!process.env.FRONTEND_URL) problems.push('FRONTEND_URL is required in production.');
    if (!process.env.DATABASE_URL && !process.env.DB_HOST) problems.push('DATABASE_URL (or DB_HOST) is required in production.');
  }
  if (problems.length) {
    throw new Error('Configuration problem:\n - ' + problems.join('\n - '));
  }
}

module.exports = config;
module.exports.assertConfig = assertConfig;
