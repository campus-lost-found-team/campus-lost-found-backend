const pool = require('../db');

const VALID_TYPES = ['lost', 'found'];

async function createItem(req, res) {
  const { type, title, description, category, location, date_event } = req.body || {};

  if (!type || !title) {
    return res.status(400).json({ error: 'type and title are required' });
  }
  if (!VALID_TYPES.includes(type)) {
    return res.status(400).json({ error: "type must be 'lost' or 'found'" });
  }
  if (title.trim().length === 0 || title.length > 150) {
    return res.status(400).json({ error: 'title must be 1-150 characters' });
  }
  if (date_event && Number.isNaN(Date.parse(date_event))) {
    return res.status(400).json({ error: 'date_event must be a valid date (YYYY-MM-DD)' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO items (user_id, type, title, description, category, location, date_event)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, user_id, type, title, description, category, location,
                 date_event, image_url, status, created_at`,
      [
        req.user.id,
        type,
        title.trim(),
        description || null,
        category || null,
        location || null,
        date_event || null,
      ]
    );

    return res.status(201).json({ item: result.rows[0] });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

module.exports = { createItem };