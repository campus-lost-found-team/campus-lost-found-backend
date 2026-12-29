// npm run seed:demo : fills the database with sample data for testing and for the demo.
// It adds 3 fake users (@demo.campus) and 16 reports. Running it again replaces them.
// It refuses to run in production unless you add --force.
const bcrypt = require('bcryptjs');
const pool = require('../db');
const config = require('../config');

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo12345';

// [type, title, location, category, status, minutes ago]
const REPORTS = [
  ['lost',  'Black backpack',   'Library',      'Bags',        'open',     10],
  ['found', 'Water bottle',     'Cafeteria',    'Other',       'open',     120],
  ['found', 'Student ID card',  'Main gate',    'Documents',   'open',     1560],   // has a pending claim
  ['lost',  'USB drive',        'Computer lab', 'Electronics', 'open',     1700],
  ['lost',  'Math textbook',    'Classroom',    'Books',       'open',     2900],
  ['found', 'Set of keys',      'Main gate',    'Keys',        'returned', 3200],   // returned
  ['found', 'Grey hoodie',      'Gym',          'Clothing',    'open',     4300],
  ['lost',  'Brown wallet',     'Computer lab', 'Wallet',      'open',     5800],
  ['found', 'Wireless earbuds', 'Library',      'Electronics', 'open',     7200],
  ['lost',  'Umbrella',         'Classroom',    'Other',       'open',     8600],
  ['found', 'Phone charger',    'Classroom',    'Electronics', 'open',     10100],
  ['lost',  'Notebook',         'Cafeteria',    'Books',       'open',     11500],
  ['found', 'Glasses case',     'Library',      'Other',       'open',     14400],
  ['lost',  'Water flask',      'Gym',          'Other',       'open',     17000],
  ['found', 'Calculator',       'Computer lab', 'Electronics', 'open',     20000],
  ['found', 'Pen set',          'Classroom',    'Other',       'open',     28800]
];

(async () => {
  if (config.isProduction && !process.argv.includes('--force')) {
    console.error('This script adds fake data. It will not run in production (add --force if you really want it).');
    process.exitCode = 1;
    return pool.end();
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM users WHERE email LIKE '%@demo.campus'`);   // removes their reports too

    const hash = await bcrypt.hash(PASSWORD, 10);
    const ids = [];
    for (const [name, email] of [['Sok Dara', 'dara@demo.campus'], ['Chan Sreyneang', 'sreyneang@demo.campus'], ['Vann Piseth', 'piseth@demo.campus']]) {
      const r = await client.query('INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id', [name, email, hash]);
      ids.push(r.rows[0].id);
    }

    const itemIds = [];
    for (let i = 0; i < REPORTS.length; i++) {
      const [type, title, location, category, status, minutes] = REPORTS[i];
      const r = await client.query(
        `INSERT INTO items (user_id, type, title, description, category, location, date_event, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, (NOW() - make_interval(mins => $7::int))::date, $8, NOW() - make_interval(mins => $7::int))
         RETURNING id`,
        [ids[i % 2], type, title, `Sample report: ${title}.`, category, location, minutes, status]
      );
      itemIds.push(r.rows[0].id);
    }

    // a pending claim on the Student ID card (reported by user 0, claimed by user 2)
    await client.query(`INSERT INTO claims (item_id, claimant_id, message, created_at) VALUES ($1, $2, $3, NOW() - interval '8 minutes')`,
      [itemIds[2], ids[2], 'It has my photo and my student number 12345 on the back.']);
    // an approved claim on the returned keys
    await client.query(`INSERT INTO claims (item_id, claimant_id, message, status, decided_at) VALUES ($1, $2, $3, 'approved', NOW() - interval '50 hours')`,
      [itemIds[5], ids[2], 'The keychain is a small red robot.']);

    await client.query(`INSERT INTO activity_log (kind, title, detail, item_id, created_at) VALUES
      ('claim',    'Claim sent',          'for Student ID card',          $1, NOW() - interval '8 minutes'),
      ('telegram', 'Telegram alert sent', 'for Black backpack',           $2, NOW() - interval '10 minutes'),
      ('report',   'New report',          'Water bottle (found)',         $3, NOW() - interval '120 minutes'),
      ('returned', 'Admin Office',        'marked Set of keys as returned', $4, NOW() - interval '50 hours')`,
      [itemIds[2], itemIds[0], itemIds[1], itemIds[5]]);

    await client.query('COMMIT');
    console.log(`Demo data added: 3 users (password: ${PASSWORD}), ${REPORTS.length} reports, 2 claims.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Could not add demo data:', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
})();
