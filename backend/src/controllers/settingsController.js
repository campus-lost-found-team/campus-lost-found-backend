const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { CATEGORIES, LOCATIONS } = require('../utils/constants');
const { parseId } = require('../utils/validate');

const KEYS = ['site_name', 'home_title', 'home_text', 'announcement', 'categories', 'locations'];

async function read() {
  const { rows } = await pool.query('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
// the lists are changed in place so every part of the API sees the new values
function applyLists(settings) {
  [['categories', CATEGORIES], ['locations', LOCATIONS]].forEach(([key, list]) => {
    const values = (settings[key] || '').split('\n').map((v) => v.trim().slice(0, 50)).filter(Boolean);
    if (values.length) list.splice(0, list.length, ...new Set(values));
  });
}
async function get(req, res) {
  res.json({ settings: await read() });
}
async function save(req, res) {
  for (const key of KEYS) {
    const value = (req.body || {})[key];
    if (typeof value !== 'string') continue;
    await pool.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2',
      [key, value.trim().slice(0, 2000)]);
  }
  const settings = await read();
  applyLists(settings);
  res.json({ settings });
}
// always the same answer, so nobody can find out which emails have accounts
async function forgot(req, res) {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  await pool.query('UPDATE users SET reset_requested_at = NOW() WHERE LOWER(email) = $1', [email]);
  res.json({ message: 'Request sent. Visit the campus office with your ID card to get a temporary password.' });
}
async function resetPassword(req, res) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid user id' });
  const password = crypto.randomBytes(6).toString('hex');
  const { rowCount } = await pool.query(
    'UPDATE users SET password_hash = $1, reset_requested_at = NULL WHERE id = $2', [await bcrypt.hash(password, 10), id]);
  if (!rowCount) return res.status(404).json({ error: 'User not found' });
  res.json({ password });
}
read().then(applyLists).catch(() => {});

module.exports = { get, save, forgot, resetPassword };
