const fs = require('fs');
const path = require('path');
const pool = require('../db');
const { UPLOAD_DIR } = require('../middleware/upload');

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

async function listItems(req, res) {
  const { type, status } = req.query;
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
    if (!['open', 'claimed', 'returned'].includes(status)) {
      return res.status(400).json({ error: 'invalid status' });
    }
    values.push(status);
    conditions.push(`i.status = $${values.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const result = await pool.query(
      `SELECT i.id, i.type, i.title, i.description, i.category, i.location,
              i.date_event, i.image_url, i.status, i.created_at,
              u.name AS posted_by
       FROM items i
       JOIN users u ON u.id = i.user_id
       ${where}
       ORDER BY i.created_at DESC`,
      values
    );
    return res.json({ items: result.rows });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function getItem(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ error: 'Invalid item id' });
  }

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

function removeFile(filePath) {
  fs.unlink(filePath, () => {});
}

async function uploadItemImage(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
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

    // លុបរូបចាស់ (បើមាន)
    const old = existing.rows[0].image_url;
    if (old) removeFile(path.join(UPLOAD_DIR, path.basename(old)));

    return res.json({ item: result.rows[0] });
  } catch (err) {
    removeFile(req.file.path);
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

module.exports = { createItem, listItems, getItem, uploadItemImage };