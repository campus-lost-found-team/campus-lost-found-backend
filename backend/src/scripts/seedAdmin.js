// npm run seed:admin : creates the first admin (or makes an existing user an admin).
// Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD in .env first.
const bcrypt = require('bcryptjs');
const pool = require('../db');

(async () => {
  const name = (process.env.ADMIN_NAME || 'Admin').trim();
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';

  if (!email || password.length < 8) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 8 characters) in .env, then run again.');
    process.exitCode = 1;
    return pool.end();
  }

  try {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows[0]) {
      await pool.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [existing.rows[0].id]);
      console.log(`${email} already exists and is now an admin (the password was not changed).`);
    } else {
      const hash = await bcrypt.hash(password, 10);
      await pool.query(`INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin')`, [name, email, hash]);
      console.log(`Admin created: ${email}`);
    }
  } catch (err) {
    console.error('Could not create the admin:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
