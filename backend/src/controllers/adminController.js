const pool = require('../db');
const telegram = require('../services/telegram');
const { parseId } = require('../utils/validate');

// GET /api/admin/dashboard : everything the admin dashboard page needs, in one answer
async function dashboard(req, res) {
  const [stats, claims, fresh, newest, activity, unread, telegramStatus] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE type = 'lost')::int AS lost,
              COUNT(*) FILTER (WHERE type = 'found')::int AS found,
              COUNT(*) FILTER (WHERE status = 'returned')::int AS returned,
              (SELECT COUNT(*)::int FROM users) AS users
       FROM items`),
    pool.query(`SELECT COUNT(*)::int AS n FROM claims WHERE status = 'pending'`),
    pool.query(`SELECT COUNT(*)::int AS n FROM items WHERE created_at > NOW() - INTERVAL '24 hours'`),
    pool.query(
      `SELECT i.id, i.type, i.title, i.location, i.created_at,
              CASE WHEN i.status = 'open' AND EXISTS (SELECT 1 FROM claims c WHERE c.item_id = i.id AND c.status = 'pending')
                   THEN 'pending' ELSE i.status END AS status
       FROM items i ORDER BY i.created_at DESC, i.id DESC LIMIT 5`),
    pool.query(`SELECT kind, title, detail, created_at FROM activity_log ORDER BY created_at DESC, id DESC LIMIT 5`),
    pool.query('SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND is_read = FALSE', [req.user.id]),
    telegram.getStatus()
  ]);

  res.json({
    stats: stats.rows[0],
    pendingClaims: claims.rows[0].n,
    newToday: fresh.rows[0].n,
    unreadNotifications: unread.rows[0].n,
    telegram: telegramStatus,
    newestReports: newest.rows,
    activity: activity.rows
  });
}

// GET /api/admin/users
async function listUsers(req, res) {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.role, u.created_at, u.reset_requested_at,
            (SELECT COUNT(*)::int FROM items i WHERE i.user_id = u.id) AS reports
     FROM users u ORDER BY u.created_at DESC, u.id DESC`);
  res.json({ users: rows });
}

// PATCH /api/admin/users/:id/role   { role: "admin" | "user" }
async function setUserRole(req, res) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid user id' });
  const role = req.body && req.body.role;
  if (!['user', 'admin'].includes(role)) return res.status(400).json({ error: 'role must be "user" or "admin"' });
  if (id === req.user.id) return res.status(400).json({ error: 'You cannot change your own role' });

  const { rows } = await pool.query(
    'UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role', [role, id]);
  if (!rows[0]) return res.status(404).json({ error: 'User not found' });
  res.json({ user: rows[0] });
}

// POST /api/admin/telegram/test : sends a test message to the admin group
async function telegramTest(req, res) {
  if (!telegram.enabled()) {
    return res.json({ ok: false, status: 'off', message: 'Telegram is not set up. Add TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_CHAT_ID to .env' });
  }
  telegram.resetStatusCache();
  const ok = await telegram.toAdminGroup('✅ Test message from Campus Lost &amp; Found. Telegram alerts work.');
  res.json({ ok, status: await telegram.getStatus(), message: ok ? 'Test message sent to the admin group' : 'Telegram refused the message. Check the token and the chat id' });
}

module.exports = { dashboard, listUsers, setUserRole, telegramTest };
