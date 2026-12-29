const { Pool, types } = require('pg');
const config = require('./config'); // also loads .env

// A DATE column (like date_event) must stay "2026-12-25", not become a JavaScript Date
// (a Date would shift to another day depending on the server time zone).
types.setTypeParser(1082, (value) => value);

let pool;
if (process.env.DATABASE_URL) {
  // Hosted database (Neon, Render...): needs SSL. Set DB_SSL=false for a local URL.
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false }
  });
} else {
  pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'campus_lost_found'
  });
}

pool.on('error', (err) => console.error('Unexpected database error:', err.message));

module.exports = pool;
