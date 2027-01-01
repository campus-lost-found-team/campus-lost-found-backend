// The alert flow the teacher asked for.
// When something happens, people are told in 3 places:
//   1) the website bell  (rows in the "notifications" table)
//   2) the admin dashboard  (rows in the "activity_log" table)
//   3) Telegram  (admin group and, for public news, the school channel)
// Nothing here throws: an alert problem must never break the real action.
const pool = require('../db');
const config = require('../config');
const telegram = require('./telegram');

const { esc } = telegram;

const itemLink = (id) => `${config.frontendUrl}/item.html?id=${id}`;
const claimsLink = () => `${config.frontendUrl}/admin-claims.html?status=pending`;

// Telegram can show a photo only if it can open the address from the internet (https)
function photoUrlFor(item) {
  if (item.image_url && item.image_url.startsWith('/uploads/') && !config.publicApiUrl.startsWith('https://')) {
    const file = require('path').join(__dirname, '..', '..', 'uploads', require('path').basename(item.image_url));
    if (require('fs').existsSync(file)) return file;
  }
  if (item.image_url && config.publicApiUrl.startsWith('https://')) return config.publicApiUrl + item.image_url;
  return null;
}

// ---------- small helpers ----------
async function safely(label, fn) {
  try { await fn(); } catch (err) { console.error(`Alert problem (${label}):`, err.message); }
}

async function notifyUser(userId, { type, title, message, itemId = null, claimId = null }) {
  await pool.query(
    `INSERT INTO notifications (user_id, type, title, message, item_id, claim_id) VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, type, title, message, itemId, claimId]
  );
}

// Every admin except the person who did the action
async function notifyAdmins({ type, title, message, itemId = null, claimId = null, exceptUserId = 0 }) {
  await pool.query(
    `INSERT INTO notifications (user_id, type, title, message, item_id, claim_id)
     SELECT id, $1, $2, $3, $4, $5 FROM users WHERE role = 'admin' AND id <> $6`,
    [type, title, message, itemId, claimId, exceptUserId]
  );
}

async function logActivity(kind, title, detail, itemId = null) {
  await pool.query(`INSERT INTO activity_log (kind, title, detail, item_id) VALUES ($1, $2, $3, $4)`, [kind, title, detail, itemId]);
}

async function userName(userId) {
  const { rows } = await pool.query('SELECT name FROM users WHERE id = $1', [userId]);
  return rows[0] ? rows[0].name : 'An admin';
}

// Runs a Telegram send in the background and writes "Telegram alert sent" when it worked
function inBackground(item, sends) {
  Promise.allSettled(sends).then((results) => {
    const worked = results.some((r) => r.status === 'fulfilled' && r.value === true);
    if (worked) return safely('log telegram', () => logActivity('telegram', 'Telegram alert sent', `for ${item.title}`, item.id));
  });
}

// ---------- 1. a new report ----------
async function newItem(item, reporter) {
  await safely('new item', async () => {
    await notifyAdmins({
      type: 'new_item',
      title: `New ${item.type} report`,
      message: `${item.title} · ${item.location}`,
      itemId: item.id,
      exceptUserId: reporter.id
    });
    await logActivity('report', 'New report', `${item.title} (${item.type})`, item.id);
  });

  const label = item.type === 'lost' ? 'LOST' : 'FOUND';
  const body = `${label}: <b>${esc(item.title)}</b>\nPlace: ${esc(item.location)}\nDate: ${esc(item.date_event)}\n${itemLink(item.id)}`;
  const kept = /Kept at: (.+)/.exec(item.description || '');
  const where = kept ? `\nCollect at: ${esc(kept[1])}` : '';
  const photo = photoUrlFor(item);
  inBackground(item, [
    telegram.toAdminGroup(`New report\n${body}${where}`, photo),
    telegram.toChannel(body + where, photo)
  ]);
}

// ---------- 2. a new claim ----------
async function newClaim({ claim, item, claimantId }) {
  await safely('new claim', async () => {
    await notifyUser(item.user_id, {
      type: 'new_claim',
      title: 'Someone claimed your item',
      message: `"${item.title}" has a claim. An admin will check it.`,
      itemId: item.id,
      claimId: claim.id
    });
    await notifyAdmins({
      type: 'new_claim',
      title: 'New claim to review',
      message: item.title,
      itemId: item.id,
      claimId: claim.id,
      exceptUserId: claimantId
    });
    await logActivity('claim', 'Claim sent', `for ${item.title}`, item.id);
  });

  // no names and no claim text in Telegram
  inBackground(item, [
    telegram.toAdminGroup(`New claim to review\n<b>${esc(item.title)}</b>\n${claimsLink()}`)
  ]);
}

// ---------- 3. an admin approved or rejected a claim ----------
async function claimDecided({ claim, item, decision, note, adminId, autoRejectedClaimants = [] }) {
  await safely('claim decided', async () => {
    if (decision === 'approved') {
      await notifyUser(claim.claimant_id, {
        type: 'claim_approved',
        title: 'Your claim was approved',
        message: `Please contact the admin office to collect "${item.title}".`,
        itemId: item.id,
        claimId: claim.id
      });
      await notifyUser(item.user_id, {
        type: 'claim_approved',
        title: 'Your item has an owner',
        message: `"${item.title}" was claimed and checked. An admin will arrange the handover.`,
        itemId: item.id,
        claimId: claim.id
      });
    } else {
      await notifyUser(claim.claimant_id, {
        type: 'claim_rejected',
        title: 'Your claim was not approved',
        message: note ? `"${item.title}": ${note}` : `"${item.title}": the admin could not confirm that this item is yours.`,
        itemId: item.id,
        claimId: claim.id
      });
    }
    for (const claimantId of autoRejectedClaimants) {
      await notifyUser(claimantId, {
        type: 'claim_rejected',
        title: 'Your claim was not approved',
        message: `"${item.title}": another claim was approved for this item.`,
        itemId: item.id
      });
    }
    const adminName = await userName(adminId);
    await logActivity('claim', adminName, `${decision} the claim for ${item.title}`, item.id);
  });

  inBackground(item, [telegram.toAdminGroup(`Claim ${decision}\n<b>${esc(item.title)}</b>`)]);
}

// ---------- 4. the item was given back ----------
async function itemReturned({ item, adminId, claimantId }) {
  await safely('item returned', async () => {
    const message = `"${item.title}" was returned to its owner.`;
    await notifyUser(item.user_id, { type: 'item_returned', title: 'Item returned', message, itemId: item.id });
    if (claimantId && claimantId !== item.user_id) {
      await notifyUser(claimantId, { type: 'item_returned', title: 'Item returned', message, itemId: item.id });
    }
    const adminName = await userName(adminId);
    await logActivity('returned', adminName, `marked ${item.title} as returned`, item.id);
  });

  const body = `RETURNED: <b>${esc(item.title)}</b>\nPlace: ${esc(item.location)}`;
  inBackground(item, [telegram.toChannel(body), telegram.toAdminGroup(body)]);
}

module.exports = { newItem, newClaim, claimDecided, itemReturned, notifyUser };
