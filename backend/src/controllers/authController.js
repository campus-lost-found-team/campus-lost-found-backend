const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const config = require('../config');
const { isText } = require('../utils/validate');
const { imageUrlFor, removeFile, removeStoredImage } = require('../middleware/upload');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function makeToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

// Never send the password hash to the website
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, created_at: u.created_at });

// POST /api/auth/register  { name, email, password }
async function register(req, res) {
  const { name, email, password } = req.body || {};

  if (!isText(name, 1, 100)) return res.status(400).json({ error: 'Name is required (1 to 100 characters)' });
  if (!isText(email, 3, 255) || !EMAIL_REGEX.test(email.trim())) return res.status(400).json({ error: 'Please enter a valid email' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return res.status(400).json({ error: 'Password must be 8 to 72 characters' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  try {
    // the role is never taken from the request: everyone who registers is a normal user
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
       RETURNING id, name, email, role, created_at`,
      [name.trim(), email.trim().toLowerCase(), passwordHash]
    );
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'This email is already registered' });
    throw err;
  }
}

// POST /api/auth/login  { email, password }
async function login(req, res) {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email.trim().toLowerCase()]);
  const user = rows[0];
  // the same message for "no such email" and "wrong password"
  const ok = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!ok) return res.status(401).json({ error: 'Email or password is incorrect' });

  res.json({ token: makeToken(user), user: publicUser(user) });
}

// GET /api/auth/me
async function me(req, res) {
  const { rows } = await pool.query('SELECT id, name, email, role, avatar_url, created_at FROM users WHERE id = $1', [req.user.id]);
  if (!rows[0]) return res.status(401).json({ error: 'Your account no longer exists. Please log in again' });
  res.json({ user: rows[0] });
}

// PUT /api/auth/me  (form: name, optional image, optional remove_avatar)
async function updateMe(req, res) {
  const { name, remove_avatar } = req.body || {};
  if (!isText(name, 1, 100)) {
    if (req.file) removeFile(req.file.path);
    return res.status(400).json({ error: 'Name is required (1 to 100 characters)' });
  }
  const old = (await pool.query('SELECT avatar_url FROM users WHERE id = $1', [req.user.id])).rows[0];
  if (!old) return res.status(401).json({ error: 'Your account no longer exists. Please log in again' });
  const avatar = req.file ? imageUrlFor(req.file) : remove_avatar ? null : old.avatar_url;
  const { rows } = await pool.query(
    `UPDATE users SET name = $1, avatar_url = $2 WHERE id = $3
     RETURNING id, name, email, role, avatar_url, created_at`,
    [name.trim(), avatar, req.user.id]
  );
  if (avatar !== old.avatar_url) removeStoredImage(old.avatar_url);
  res.json({ user: rows[0] });
}

// PUT /api/auth/password  { current_password, new_password }
async function changePassword(req, res) {
  const { current_password: current, new_password: next } = req.body || {};
  if (typeof next !== 'string' || next.length < 8 || next.length > 72) {
    return res.status(400).json({ error: 'New password must be 8 to 72 characters' });
  }
  const user = (await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id])).rows[0];
  const ok = user && typeof current === 'string' && (await bcrypt.compare(current, user.password_hash));
  // 400, not 401: the website would log the person out on a 401
  if (!ok) return res.status(400).json({ error: 'Current password is incorrect' });
  await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(next, 10), req.user.id]);
  res.json({ message: 'Password changed' });
}

module.exports = { register, login, me, updateMe, changePassword };
