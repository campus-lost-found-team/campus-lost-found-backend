const { CATEGORIES } = require('./constants');

// A real text of the right length (numbers, objects, null are rejected)
function isText(value, min, max) {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
}

// Only "YYYY-MM-DD" and only real dates (2026-02-31 is rejected)
function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// The date of a lost/found item cannot be in the future (one day of room for time zones)
function isNotInFuture(value) {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return value <= tomorrow;
}

// "bags" -> "Bags". Returns null when the category is not in the list.
function normalizeCategory(value) {
  if (typeof value !== 'string') return null;
  const found = CATEGORIES.find((c) => c.toLowerCase() === value.trim().toLowerCase());
  return found || null;
}

function parseId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Page and limit from the query string, with safe limits
function parsePaging(query, defaultLimit = 20, maxLimit = 100) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || defaultLimit, 1), maxLimit);
  return { page, limit, offset: (page - 1) * limit };
}

// Public pages show only the first name of the person who reported
function firstName(fullName) {
  return typeof fullName === 'string' ? fullName.trim().split(/\s+/)[0] : '';
}

module.exports = { isText, isValidDate, isNotInFuture, normalizeCategory, parseId, parsePaging, firstName };
