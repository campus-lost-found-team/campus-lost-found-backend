const pool = require('../db');

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id >= 1 ? id : null;
}

async function createClaim(req, res) {
  const itemId = parseId(req.params.id);
  if (!itemId) return res.status(400).json({ error: 'Invalid item id' });

  const { message } = req.body || {};
  if (message !== undefined && (typeof message !== 'string' || message.length > 1000)) {
    return res.status(400).json({ error: 'message must be text up to 1000 characters' });
  }

  try {
    const item = await pool.query('SELECT user_id, status FROM items WHERE id = $1', [itemId]);
    if (item.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    if (item.rows[0].user_id === req.user.id) {
      return res.status(400).json({ error: 'You cannot claim your own item' });
    }
    if (item.rows[0].status !== 'open') {
      return res.status(409).json({ error: 'This item is no longer open' });
    }

    const duplicate = await pool.query(
      `SELECT id FROM claims
       WHERE item_id = $1 AND claimant_id = $2 AND status = 'pending'`,
      [itemId, req.user.id]
    );
    if (duplicate.rows.length > 0) {
      return res.status(409).json({ error: 'You already have a pending claim on this item' });
    }

    const result = await pool.query(
      `INSERT INTO claims (item_id, claimant_id, message)
       VALUES ($1, $2, $3)
       RETURNING id, item_id, claimant_id, message, status, created_at`,
      [itemId, req.user.id, message ? message.trim() : null]
    );
    return res.status(201).json({ claim: result.rows[0] });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function listItemClaims(req, res) {
  const itemId = parseId(req.params.id);
  if (!itemId) return res.status(400).json({ error: 'Invalid item id' });

  try {
    const item = await pool.query('SELECT user_id FROM items WHERE id = $1', [itemId]);
    if (item.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    if (item.rows[0].user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only the item owner or an admin can view claims' });
    }

    const result = await pool.query(
      `SELECT c.id, c.item_id, c.message, c.status, c.created_at,
              u.id AS claimant_id, u.name AS claimant_name
       FROM claims c
       JOIN users u ON u.id = c.claimant_id
       WHERE c.item_id = $1
       ORDER BY c.created_at DESC`,
      [itemId]
    );
    return res.json({ claims: result.rows });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function myClaims(req, res) {
  try {
    const result = await pool.query(
      `SELECT c.id, c.item_id, c.message, c.status, c.created_at,
              i.title AS item_title, i.type AS item_type
       FROM claims c
       JOIN items i ON i.id = c.item_id
       WHERE c.claimant_id = $1
       ORDER BY c.created_at DESC`,
      [req.user.id]
    );
    return res.json({ claims: result.rows });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

async function decideClaim(req, res, decision) {
  const claimId = parseId(req.params.id);
  if (!claimId) return res.status(400).json({ error: 'Invalid claim id' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const found = await client.query(
      `SELECT c.id, c.item_id, c.status AS claim_status,
              i.user_id AS owner_id, i.status AS item_status
       FROM claims c
       JOIN items i ON i.id = c.item_id
       WHERE c.id = $1
       FOR UPDATE OF c, i`,
      [claimId]
    );
    if (found.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Claim not found' });
    }

    const row = found.rows[0];
    if (row.owner_id !== req.user.id && req.user.role !== 'admin') {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the item owner or an admin can decide claims' });
    }
    if (row.claim_status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `Claim is already ${row.claim_status}` });
    }

    if (decision === 'approved') {
      if (row.item_status !== 'open') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This item is no longer open' });
      }
      await client.query(`UPDATE claims SET status = 'approved' WHERE id = $1`, [claimId]);
      await client.query(`UPDATE items SET status = 'claimed' WHERE id = $1`, [row.item_id]);
      await client.query(
        `UPDATE claims SET status = 'rejected'
         WHERE item_id = $1 AND id <> $2 AND status = 'pending'`,
        [row.item_id, claimId]
      );
    } else {
      await client.query(`UPDATE claims SET status = 'rejected' WHERE id = $1`, [claimId]);
    }

    const result = await client.query(
      `SELECT id, item_id, claimant_id, message, status, created_at
       FROM claims WHERE id = $1`,
      [claimId]
    );
    await client.query('COMMIT');
    return res.json({ claim: result.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
}

function approveClaim(req, res) {
  return decideClaim(req, res, 'approved');
}

function rejectClaim(req, res) {
  return decideClaim(req, res, 'rejected');
}

module.exports = { createClaim, listItemClaims, myClaims, approveClaim, rejectClaim };