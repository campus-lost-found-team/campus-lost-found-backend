const pool = require('../db');
const alerts = require('../services/alerts');
const { removeFile, imageUrlFor, removeStoredImage } = require('../middleware/upload');
const { ITEM_TYPES, ITEM_STATUSES } = require('../utils/constants');
const { isText, isValidDate, isNotInFuture, normalizeCategory, parseId, parsePaging, firstName } = require('../utils/validate');

// The columns every item answer needs
const ITEM_SELECT = `
  i.id, i.user_id, i.type, i.title, i.description, i.category, i.location,
  i.date_event, i.image_url, i.status, i.created_at, i.returned_at,
  u.name AS poster_name,
  EXISTS (SELECT 1 FROM claims c WHERE c.item_id = i.id AND c.status = 'pending') AS has_pending_claim
  FROM items i JOIN users u ON u.id = i.user_id`;

// What the website is allowed to see.
//  - the public sees only the first name of the reporter
//  - user_id is shown only to admins; everyone else gets "is_owner" instead
function shape(row, viewer) {
  const isAdmin = Boolean(viewer && viewer.role === 'admin');
  const item = { ...row };
  item.posted_by = isAdmin ? row.poster_name : firstName(row.poster_name);
  item.is_owner = Boolean(viewer && viewer.id === row.user_id);
  delete item.poster_name;
  if (!isAdmin) delete item.user_id;
  return item;
}

async function fetchItem(id) {
  const { rows } = await pool.query(`SELECT ${ITEM_SELECT} WHERE i.id = $1`, [id]);
  return rows[0] || null;
}

// stop with a clear message, and delete the uploaded file (if any) because nothing was saved
function reject(req, res, status, message) {
  if (req.file) removeFile(req.file.path);
  return res.status(status).json({ error: message });
}

const clean = (value) => (typeof value === 'string' ? value.trim() : value);

// Checks the fields of a report. Returns { error } or { value }.
// For an update (partial = true) only the fields that were sent are checked.
function checkItemFields(body, partial) {
  const out = {};
  const has = (key) => body[key] !== undefined;

  if (!partial || has('type')) {
    if (!ITEM_TYPES.includes(body.type)) return { error: 'type must be "lost" or "found"' };
    out.type = body.type;
  }
  if (!partial || has('title')) {
    if (!isText(body.title, 1, 150)) return { error: 'title is required (1 to 150 characters)' };
    out.title = clean(body.title);
  }
  if (!partial || has('location')) {
    if (!isText(body.location, 1, 150)) return { error: 'location is required (1 to 150 characters)' };
    out.location = clean(body.location);
  }
  if (!partial || has('date_event')) {
    if (!isValidDate(body.date_event)) return { error: 'date_event must be a real date written as YYYY-MM-DD' };
    if (!isNotInFuture(body.date_event)) return { error: 'date_event cannot be in the future' };
    out.date_event = body.date_event;
  }
  if (has('description')) {
    if (body.description === null || body.description === '') out.description = null;
    else if (!isText(body.description, 1, 2000)) return { error: 'description can have up to 2000 characters' };
    else out.description = clean(body.description);
  }
  if (has('category')) {
    if (body.category === null || body.category === '') out.category = null;
    else {
      const category = normalizeCategory(body.category);
      if (!category) return { error: 'category is not in the list (see GET /api/meta)' };
      out.category = category;
    }
  }
  return { value: out };
}

// POST /api/items   (JSON, or multipart form with an optional file "image")
async function createItem(req, res) {
  const body = req.body || {};
  const checked = checkItemFields(body, false);
  if (checked.error) return reject(req, res, 400, checked.error);
  const f = checked.value;

  const { rows } = await pool.query(
    `INSERT INTO items (user_id, type, title, description, category, location, date_event, image_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [req.user.id, f.type, f.title, f.description || null, f.category || null, f.location, f.date_event,
      req.file ? imageUrlFor(req.file) : null]
  );

  const item = await fetchItem(rows[0].id);
  await alerts.newItem(item, req.user);        // website bell + dashboard + Telegram
  res.status(201).json({ item: shape(item, req.user) });
}

// GET /api/items?q=&type=&status=&category=&location=&from=&to=&mine=true&page=&limit=
async function listItems(req, res) {
  const { q, type, status, category, location, from, to, mine } = req.query;
  const { page, limit, offset } = parsePaging(req.query);

  const where = [];
  const params = [];
  const add = (sql, value) => { params.push(value); where.push(sql.replace('?', '$' + params.length)); };

  if (type !== undefined) {
    if (!ITEM_TYPES.includes(type)) return res.status(400).json({ error: 'type must be "lost" or "found"' });
    add('i.type = ?', type);
  }
  if (status !== undefined) {
    if (!ITEM_STATUSES.includes(status)) return res.status(400).json({ error: 'status must be open, claimed or returned' });
    add('i.status = ?', status);
  }
  if (category !== undefined) {
    const c = normalizeCategory(category);
    if (!c) return res.status(400).json({ error: 'category is not in the list (see GET /api/meta)' });
    add('i.category = ?', c);
  }
  if (from !== undefined) {
    if (!isValidDate(from)) return res.status(400).json({ error: 'from must be YYYY-MM-DD' });
    add('i.date_event >= ?', from);
  }
  if (to !== undefined) {
    if (!isValidDate(to)) return res.status(400).json({ error: 'to must be YYYY-MM-DD' });
    add('i.date_event <= ?', to);
  }
  // text search (the characters % and _ are escaped so they are searched as normal letters)
  const like = (s) => '%' + String(s).trim().replace(/[\\%_]/g, '\\$&') + '%';
  if (typeof location === 'string' && location.trim()) add('i.location ILIKE ?', like(location));
  if (typeof q === 'string' && q.trim()) {
    params.push(like(q));
    where.push(`(i.title ILIKE $${params.length} OR i.description ILIKE $${params.length})`);
  }
  if (mine === 'true') {
    if (!req.user) return res.status(401).json({ error: 'Please log in first' });
    add('i.user_id = ?', req.user.id);
  }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = (await pool.query(`SELECT COUNT(*)::int AS n FROM items i ${whereSql}`, params)).rows[0].n;
  const { rows } = await pool.query(
    `SELECT ${ITEM_SELECT} ${whereSql} ORDER BY i.created_at DESC, i.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  res.json({ items: rows.map((r) => shape(r, req.user)), page, limit, total });
}

// GET /api/items/:id
async function getItem(req, res) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid item id' });
  const item = await fetchItem(id);
  if (!item) return res.status(404).json({ error: 'Item not found' });
  res.json({ item: shape(item, req.user) });
}

// loads the item and checks that the user may change it
// (the reporter while it is still "open", or an admin at any time)
async function loadEditableItem(req, res) {
  const id = parseId(req.params.id);
  if (!id) { reject(req, res, 400, 'Invalid item id'); return null; }
  const { rows } = await pool.query('SELECT id, user_id, status, image_url FROM items WHERE id = $1', [id]);
  const item = rows[0];
  if (!item) { reject(req, res, 404, 'Item not found'); return null; }
  const isAdmin = req.user.role === 'admin';
  if (item.user_id !== req.user.id && !isAdmin) { reject(req, res, 403, 'You can only change your own reports'); return null; }
  if (!isAdmin && item.status !== 'open') { reject(req, res, 403, 'This report can no longer be changed because it was claimed or returned'); return null; }
  return item;
}

// PUT /api/items/:id   (send only the fields that change)
async function updateItem(req, res) {
  const body = req.body || {};
  if (body.status !== undefined) {
    return res.status(400).json({ error: 'The status cannot be edited here. It changes when an admin approves a claim or marks the item as returned' });
  }
  const item = await loadEditableItem(req, res);
  if (!item) return;

  const checked = checkItemFields(body, true);
  if (checked.error) return res.status(400).json({ error: checked.error });

  const fields = Object.keys(checked.value);
  if (fields.length === 0) return res.status(400).json({ error: 'Nothing to update' });

  const sets = fields.map((key, i) => `${key} = $${i + 1}`);
  await pool.query(`UPDATE items SET ${sets.join(', ')} WHERE id = $${fields.length + 1}`,
    [...fields.map((k) => checked.value[k]), item.id]);

  res.json({ item: shape(await fetchItem(item.id), req.user) });
}

// DELETE /api/items/:id
async function deleteItem(req, res) {
  const item = await loadEditableItem(req, res);
  if (!item) return;
  await pool.query('DELETE FROM items WHERE id = $1', [item.id]);
  removeStoredImage(item.image_url);
  res.json({ message: 'Item deleted' });
}

// POST /api/items/:id/image   (multipart form, file field "image"): add or replace the photo
async function uploadItemImage(req, res) {
  if (!req.file) return res.status(400).json({ error: 'Please choose an image file (field name: image)' });
  const item = await loadEditableItem(req, res);
  if (!item) return;
  await pool.query('UPDATE items SET image_url = $1 WHERE id = $2', [imageUrlFor(req.file), item.id]);
  removeStoredImage(item.image_url);
  res.json({ item: shape(await fetchItem(item.id), req.user) });
}

// PATCH /api/items/:id/returned   (admin only): the item was given back to its owner
async function markReturned(req, res) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid item id' });

  const client = await pool.connect();
  let item;
  let claimantId = null;
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT id, user_id, type, title, location, date_event, image_url, status FROM items WHERE id = $1 FOR UPDATE', [id]);
    item = found.rows[0];
    if (!item) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Item not found' }); }
    if (item.status === 'returned') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This item is already marked as returned' }); }

    await client.query(`UPDATE items SET status = 'returned', returned_at = NOW() WHERE id = $1`, [id]);
    const approved = await client.query(`SELECT claimant_id FROM claims WHERE item_id = $1 AND status = 'approved' LIMIT 1`, [id]);
    claimantId = approved.rows[0] ? approved.rows[0].claimant_id : null;
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await alerts.itemReturned({ item, adminId: req.user.id, claimantId });
  res.json({ item: shape(await fetchItem(id), req.user) });
}

module.exports = { createItem, listItems, getItem, updateItem, deleteItem, uploadItemImage, markReturned };
