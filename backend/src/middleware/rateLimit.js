const { rateLimit } = require('express-rate-limit');
const config = require('../config');

// Slows down password guessing. It counts only FAILED attempts, so a whole school
// logging in from one Wi-Fi address is not blocked.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authRateLimitMax,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many failed attempts. Please try again in 15 minutes.' }
});

module.exports = { authLimiter };
