const fs = require('fs');
const path = require('path');
const pool = require('../db');
const { UPLOAD_DIR } = require('../middleware/upload');

const VALID_TYPES = ['lost', 'found'];
const VALID_STATUS = ['open', 'claimed', 'returned'];

function removeFile(filePath) {
  fs.unlink(filePath, () => {});
}

function parseId(req) {
  const id = Number(req.params.id);
  return Number.isInteger(id) && id >= 1 ? id : null;
}

function escapeLike(text) {
  // ការពារតួ % និង _ ដែលអ្នកប្រើវាយ កុំឱ្យក្លាយជា wildcard
  return text.replace(/[\\%_]/g, '\\$&');
}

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

async function listItems(req, res) {
  const { type, status, q, category, location, from, to } = req.query;
  const conditions = [];
  const values = [];

  if (type) {
    if (!VALID_TYPES.includes(type)) {
      return res.status(400).json({ error: "type must be 'lost' or 'found'" });
    }
    values.push(type);
    conditions.push(`i.type = $${values.length}`);
  }
  if (status) {
    if (!VALID_STATUS.includes(status)) {
      return res.status(400).json({ error: 'invalid status' });
    }
    values.push(status);
    conditions.push(`i.status = $${values.length}`);
  }
  if (q && typeof q === 'string' && q.trim()) {
    values.push(`%${escapeLike(q.trim())}%`);
    const n = values.length;
    conditions.push(
      `(i.title ILIKE $${n} OR i.description ILIKE $${n} OR i.location ILIKE $${n})`
    );
  }
  if (category && typeof category === 'string' && category.trim()) {
    values.push(`%${escapeLike(category.trim())}%`);
    conditions.push(`i.category ILIKE $${values.length}`);
  }
  if (location && typeof location === 'string' && location.trim()) {
    values.push(`%${escapeLike(location.trim())}%`);
    conditions.push(`i.location ILIKE $${values.length}`);
  }
  if (from) {
    if (Number.isNaN(Date.parse(from))) {
      return res.status(400).json({ error: 'from must be a valid date (YYYY-MM-DD)' });
    }
    values.push(from);
    conditions.push(`i.date_event >= $${values.length}`);
  }
  if (to) {
    if (Number.isNaN(Date.parse(to))) {
      return res.status(400).json({ error: 'to must be a valid date (YYYY-MM-DD)' });
    }
    values.push(to);
    conditions.push(`i.date_event <= $${values.length}`);
  }

  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const offset = (page - 1) * limit;

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const total = await pool.query(
      `SELECT COUNT(*)::int AS count FROM items i ${where}`,
      values
    );

    const result = await pool.query(
      `SELECT i.id, i.type, i.title, i.description, i.category, i.location,
              i.date_event, i.image_url, i.status, i.created_at,
              u.name AS posted_by
       FROM items i
       JOIN users u ON u.id = i.user_id
       ${where}
       ORDER BY i.created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    );

    return res.json({
      items: result.rows,
      page,
      limit,
      total: total.rows[0].count,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getItem(req, res) {
  const id = parseId(req);
  if (!id) return res.status(400).json({ error: 'Invalid item id' });

  try {
    const result = await pool.query(
      `SELECT i.id, i.type, i.title, i.description, i.category, i.location,
              i.date_event, i.image_url, i.status, i.created_at,
              i.user_id, u.name AS posted_by
       FROM items i
       JOIN users u ON u.id = i.user_id
       WHERE i.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    return res.json({ item: result.rows[0] });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function updateItem(req, res) {
  const id = parseId(req);
  if (!id) return res.status(400).json({ error: 'Invalid item id' });

  const { type, title, description, category, location, date_event, status } = req.body || {};

  if (type !== undefined && !VALID_TYPES.includes(type)) {
    return res.status(400).json({ error: "type must be 'lost' or 'found'" });
  }
  if (title !== undefined && (typeof title !== 'string' || title.trim().length === 0 || title.length > 150)) {
    return res.status(400).json({ error: 'title must be 1-150 characters' });
  }
  if (status !== undefined && !VALID_STATUS.includes(status)) {
    return res.status(400).json({ error: 'invalid status' });
  }
  if (date_event && Number.isNaN(Date.parse(date_event))) {
    return res.status(400).json({ error: 'date_event must be a valid date (YYYY-MM-DD)' });
  }

  try {
    const existing = await pool.query('SELECT user_id FROM items WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    if (existing.rows[0].user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You can only edit your own items' });
    }

    // COALESCE: field ដែលមិនផ្ញើមក រក្សាតម្លៃចាស់
    const result = await pool.query(
      `UPDATE items SET
         type = COALESCE($1, type),
         title = COALESCE($2, title),
         description = COALESCE($3, description),
         category = COALESCE($4, category),
         location = COALESCE($5, location),
         date_event = COALESCE($6, date_event),
         status = COALESCE($7, status)
       WHERE id = $8
       RETURNING id, user_id, type, title, description, category, location,
                 date_event, image_url, status, created_at`,
      [
        type ?? null,
        title ? title.trim() : null,
        description ?? null,
        category ?? null,
        location ?? null,
        date_event ?? null,
        status ?? null,
        id,
      ]
    );
    return res.json({ item: result.rows[0] });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function deleteItem(req, res) {
  const id = parseId(req);
  if (!id) return res.status(400).json({ error: 'Invalid item id' });

  try {
    const existing = await pool.query(
      'SELECT user_id, image_url FROM items WHERE id = $1',
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    if (existing.rows[0].user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You can only delete your own items' });
    }

    await pool.query('DELETE FROM items WHERE id = $1', [id]);

    // លុបរូបពី disk ផងដែរ
    const img = existing.rows[0].image_url;
    if (img) removeFile(path.join(UPLOAD_DIR, path.basename(img)));

    return res.status(204).send();
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function uploadItemImage(req, res) {
  const id = parseId(req);
  if (!id) {
    if (req.file) removeFile(req.file.path);
    return res.status(400).json({ error: 'Invalid item id' });
  }
  if (!req.file) {
    return res.status(400).json({ error: "image file is required (field name 'image')" });
  }

  try {
    const existing = await pool.query(
      'SELECT user_id, image_url FROM items WHERE id = $1',
      [id]
    );
    if (existing.rows.length === 0) {
      removeFile(req.file.path);
      return res.status(404).json({ error: 'Item not found' });
    }
    if (existing.rows[0].user_id !== req.user.id && req.user.role !== 'admin') {
      removeFile(req.file.path);
      return res.status(403).json({ error: 'You can only edit your own items' });
    }

    const imageUrl = `/uploads/${req.file.filename}`;
    const result = await pool.query(
      `UPDATE items SET image_url = $1 WHERE id = $2
       RETURNING id, user_id, type, title, image_url, status`,
      [imageUrl, id]
    );

    const old = existing.rows[0].image_url;
    if (old) removeFile(path.join(UPLOAD_DIR, path.basename(old)));

    return res.json({ item: result.rows[0] });
  } catch (err) {
    removeFile(req.file.path);
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

module.exports = {
  createItem,
  listItems,
  getItem,
  updateItem,
  deleteItem,
  uploadItemImage,
};