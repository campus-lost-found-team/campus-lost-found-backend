const pool = require('../db');
const alerts = require('../services/alerts');
const { CLAIM_STATUSES } = require('../utils/constants');
const { isText, parseId, parsePaging } = require('../utils/validate');

// Claim + item + claimant in one answer (used by the admin pages)
const CLAIM_SELECT = `
  c.id, c.item_id, c.message, c.status, c.admin_note, c.created_at, c.decided_at,
  i.title AS item_title, i.type AS item_type, i.location AS item_location, i.status AS item_status, i.image_url AS item_image_url,
  c.claimant_id, u.name AS claimant_name, u.email AS claimant_email
  FROM claims c
  JOIN items i ON i.id = c.item_id
  JOIN users u ON u.id = c.claimant_id`;

// POST /api/items/:id/claims   { message }   (a person says "this is mine")
async function createClaim(req, res) {
  const itemId = parseId(req.params.id);
  if (!itemId) return res.status(400).json({ error: 'Invalid item id' });

  const { message } = req.body || {};
  if (!isText(message, 5, 1000)) {
    return res.status(400).json({ error: 'Please describe something only the owner knows (5 to 1000 characters)' });
  }

  const { rows } = await pool.query('SELECT id, user_id, type, title, location, status FROM items WHERE id = $1', [itemId]);
  const item = rows[0];
  if (!item) return res.status(404).json({ error: 'Item not found' });
  if (item.type !== 'found') {
    return res.status(400).json({ error: 'Claims are only for found items. If you found this item, please create a "found" report' });
  }
  if (item.user_id === req.user.id) return res.status(400).json({ error: 'You cannot claim your own report' });
  if (item.status !== 'open') return res.status(409).json({ error: 'This item has already been claimed or returned' });

  try {
    const inserted = await pool.query(
      `INSERT INTO claims (item_id, claimant_id, message) VALUES ($1, $2, $3)
       RETURNING id, item_id, status, created_at`,
      [itemId, req.user.id, message.trim()]
    );
    const claim = inserted.rows[0];
    await alerts.newClaim({ claim, item, claimantId: req.user.id });
    res.status(201).json({ claim });
  } catch (err) {
    // the database allows only one pending claim per person and item
    if (err.code === '23505') return res.status(409).json({ error: 'You already have a pending claim on this item' });
    throw err;
  }
}

// GET /api/claims/mine : my own claims and what happened to them
async function myClaims(req, res) {
  const { rows } = await pool.query(
    `SELECT c.id, c.item_id, c.message, c.status, c.admin_note, c.created_at, c.decided_at,
            i.title AS item_title, i.type AS item_type, i.location AS item_location, i.status AS item_status
     FROM claims c JOIN items i ON i.id = c.item_id
     WHERE c.claimant_id = $1 ORDER BY c.created_at DESC`,
    [req.user.id]
  );
  res.json({ claims: rows });
}

// GET /api/claims?status=pending&page=&limit=   (admin only)
async function listClaims(req, res) {
  const { status } = req.query;
  const { page, limit, offset } = parsePaging(req.query);
  const params = [];
  let where = '';
  if (status !== undefined) {
    if (!CLAIM_STATUSES.includes(status)) return res.status(400).json({ error: 'status must be pending, approved or rejected' });
    params.push(status);
    where = 'WHERE c.status = $1';
  }
  const total = (await pool.query(`SELECT COUNT(*)::int AS n FROM claims c ${where}`, params)).rows[0].n;
  // pending claims first (oldest first = the one waiting longest), then the rest (newest first)
  const { rows } = await pool.query(
    `SELECT ${CLAIM_SELECT} ${where}
     ORDER BY (c.status = 'pending') DESC,
              CASE WHEN c.status = 'pending' THEN c.created_at END ASC,
              c.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  res.json({ claims: rows, page, limit, total });
}

// GET /api/claims/:id  (admin only)
async function getClaim(req, res) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid claim id' });
  const { rows } = await pool.query(`SELECT ${CLAIM_SELECT} WHERE c.id = $1`, [id]);
  if (!rows[0]) return res.status(404).json({ error: 'Claim not found' });
  res.json({ claim: rows[0] });
}

// GET /api/items/:id/claims  (admin only)
async function listItemClaims(req, res) {
  const itemId = parseId(req.params.id);
  if (!itemId) return res.status(400).json({ error: 'Invalid item id' });
  const exists = await pool.query('SELECT 1 FROM items WHERE id = $1', [itemId]);
  if (!exists.rows[0]) return res.status(404).json({ error: 'Item not found' });
  const { rows } = await pool.query(`SELECT ${CLAIM_SELECT} WHERE c.item_id = $1 ORDER BY c.created_at DESC`, [itemId]);
  res.json({ claims: rows });
}

// Approve or reject. Only an admin can do it (checked in the route).
// It runs inside a transaction and locks the rows, so two admins clicking at the
// same moment cannot approve two different claims for the same item.
function decide(decision) {
  return async function decideClaim(req, res) {
    const claimId = parseId(req.params.id);
    if (!claimId) return res.status(400).json({ error: 'Invalid claim id' });

    const note = req.body && req.body.note;
    if (note !== undefined && note !== null && !isText(note, 0, 300)) {
      return res.status(400).json({ error: 'note can have up to 300 characters' });
    }
    const cleanNote = typeof note === 'string' && note.trim() ? note.trim() : null;

    const client = await pool.connect();
    let claim;
    let item;
    let autoRejected = [];
    try {
      await client.query('BEGIN');
      const found = await client.query(
        `SELECT c.id, c.item_id, c.claimant_id, c.status,
                i.user_id, i.type, i.title, i.location, i.date_event, i.image_url, i.status AS item_status
         FROM claims c JOIN items i ON i.id = c.item_id
         WHERE c.id = $1 FOR UPDATE OF c, i`,
        [claimId]
      );
      const row = found.rows[0];
      if (!row) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Claim not found' }); }
      if (row.status !== 'pending') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This claim was already decided' }); }
      if (decision === 'approved' && row.item_status !== 'open') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This item is no longer open' });
      }

      const updated = await client.query(
        `UPDATE claims SET status = $1, admin_note = $2, decided_by = $3, decided_at = NOW()
         WHERE id = $4 RETURNING id, item_id, claimant_id, status, admin_note, decided_at`,
        [decision, cleanNote, req.user.id, claimId]
      );
      claim = updated.rows[0];
      item = { id: row.item_id, user_id: row.user_id, type: row.type, title: row.title, location: row.location, date_event: row.date_event, image_url: row.image_url };

      if (decision === 'approved') {
        await client.query(`UPDATE items SET status = 'claimed' WHERE id = $1`, [row.item_id]);
        // the other waiting claims for this item cannot win any more
        const others = await client.query(
          `UPDATE claims SET status = 'rejected', admin_note = 'Another claim was approved', decided_by = $2, decided_at = NOW()
           WHERE item_id = $1 AND status = 'pending' RETURNING claimant_id`,
          [row.item_id, req.user.id]
        );
        autoRejected = others.rows.map((r) => r.claimant_id);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    await alerts.claimDecided({ claim, item, decision, note: cleanNote, adminId: req.user.id, autoRejectedClaimants: autoRejected });
    res.json({ claim, item_status: decision === 'approved' ? 'claimed' : undefined });
  };
}

module.exports = {
  createClaim, myClaims, listClaims, getClaim, listItemClaims,
  approveClaim: decide('approved'),
  rejectClaim: decide('rejected')
};
