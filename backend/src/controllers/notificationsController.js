const pool = require('../db');
const { parseId, parsePaging } = require('../utils/validate');

// GET /api/notifications?unread=true&page=&limit=
async function listNotifications(req, res) {
  const { page, limit, offset } = parsePaging(req.query, 20, 50);
  const onlyUnread = req.query.unread === 'true';
  const where = onlyUnread ? 'AND is_read = FALSE' : '';

  const { rows } = await pool.query(
    `SELECT id, type, title, message, item_id, claim_id, is_read, created_at
     FROM notifications WHERE user_id = $1 ${where}
     ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    [req.user.id, limit, offset]
  );
  const counts = (await pool.query(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE is_read = FALSE)::int AS unread
     FROM notifications WHERE user_id = $1`, [req.user.id]
  )).rows[0];

  res.json({ notifications: rows, unread_count: counts.unread, total: counts.total, page, limit });
}

// GET /api/notifications/unread-count : the number on the bell (the website asks every 30 seconds)
async function unreadCount(req, res) {
  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND is_read = FALSE', [req.user.id]);
  res.json({ unread_count: rows[0].n });
}

// PATCH /api/notifications/:id/read
async function markRead(req, res) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid notification id' });
  // "AND user_id" means nobody can touch another person's notifications
  const { rows } = await pool.query(
    'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING id, is_read', [id, req.user.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Notification not found' });
  res.json({ notification: rows[0] });
}

// PATCH /api/notifications/read-all
async function markAllRead(req, res) {
  const result = await pool.query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE', [req.user.id]);
  res.json({ updated: result.rowCount });
}

module.exports = { listNotifications, unreadCount, markRead, markAllRead };
