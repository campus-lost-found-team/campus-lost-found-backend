// npm run db:init : creates (or upgrades) all tables. Safe to run again.
const fs = require('fs');
const path = require('path');
const pool = require('../db');

(async () => {
  try {
    const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8');
    await pool.query(sql);
    console.log('Database is ready: tables created or upgraded.');
  } catch (err) {
    console.error('Could not set up the database:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
