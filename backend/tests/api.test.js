// Automatic tests for the whole API. Run with:  npm test
// They use a REAL PostgreSQL database and a FAKE Telegram server, and they DELETE ALL DATA in that database.
// For safety the database name must end with "_test".
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// ---------- a fake Telegram: it only records what the API sends ----------
const tg = { calls: [], mode: 'ok' };
const fakeTelegram = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const method = req.url.split('/').pop();
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch (e) { /* ignore */ }
    tg.calls.push({ method, body });
    if (tg.mode === 'down') { res.statusCode = 500; return res.end('{"ok":false}'); }
    res.setHeader('Content-Type', 'application/json');
    res.end('{"ok":true,"result":{}}');
  });
});
const sent = (chatId) => tg.calls.filter((c) => c.method !== 'getMe' && c.body.chat_id === chatId);
const text = (call) => call.body.text || call.body.caption || '';

const ADMIN_CHAT = '-1001111';
const CHANNEL = '-1002222';
const FRONTEND = 'http://127.0.0.1:5500';

let pool; let server; let base;
const createdImages = [];

async function waitFor(check, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
}

async function api(method, url, { token, body, form, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = 'Bearer ' + token;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers: h, body: payload });
  let json = null;
  try { json = await res.json(); } catch (e) { /* not JSON */ }
  return { status: res.status, body: json, headers: res.headers };
}

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const imageForm = (fields, buffer, mime, filename) => {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  form.append('image', new Blob([buffer], { type: mime }), filename);
  return form;
};

async function makeUser(name, email, role = 'user') {
  const reg = await api('POST', '/api/auth/register', { body: { name, email, password: 'password123' } });
  assert.equal(reg.status, 201, 'register ' + email);
  if (role === 'admin') await pool.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [reg.body.user.id]);
  const login = await api('POST', '/api/auth/login', { body: { email, password: 'password123' } });
  assert.equal(login.status, 200);
  return { id: reg.body.user.id, token: login.body.token, name, email };
}

const lostItem = (extra = {}) => ({ type: 'lost', title: 'Blue backpack', location: 'Library', date_event: daysAgo(1), category: 'Bags', ...extra });
const foundItem = (extra = {}) => ({ type: 'found', title: 'Water bottle', location: 'Cafeteria', date_event: daysAgo(0), category: 'Other', ...extra });

let admin; let anna; let bob; let carl;
let lostId; let foundId; let claimBob; let claimCarl;

before(async () => {
  await new Promise((r) => fakeTelegram.listen(0, '127.0.0.1', r));
  delete process.env.DATABASE_URL;                       // never touch a hosted database
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'a-test-secret-with-more-than-16-chars',
    FRONTEND_URL: FRONTEND,
    PUBLIC_API_URL: 'https://api.example.test',
    TELEGRAM_BOT_TOKEN: 'TESTTOKEN123',
    TELEGRAM_ADMIN_CHAT_ID: ADMIN_CHAT,
    TELEGRAM_CHANNEL_ID: CHANNEL,
    TELEGRAM_API_BASE: 'http://127.0.0.1:' + fakeTelegram.address().port,
    RATE_LIMIT_AUTH_MAX: '40',
    TRUST_PROXY: 'true',
    DB_NAME: process.env.TEST_DB_NAME || 'campus_lost_found_test',
    DB_HOST: process.env.TEST_DB_HOST || process.env.DB_HOST || 'localhost',
    DB_USER: process.env.TEST_DB_USER || process.env.DB_USER || 'postgres',
    DB_PASSWORD: process.env.TEST_DB_PASSWORD || process.env.DB_PASSWORD || ''
  });
  assert.ok(process.env.DB_NAME.endsWith('_test'), 'The test database name must end with _test (all data is deleted)');

  pool = require('../src/db');
  await pool.query(fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8'));
  await pool.query('TRUNCATE activity_log, notifications, claims, items, users RESTART IDENTITY CASCADE');

  server = require('../src/app').listen(0);
  await new Promise((r) => server.once('listening', r));
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  createdImages.forEach((u) => fs.rmSync(path.join(__dirname, '..', u), { force: true }));
  await new Promise((r) => server.close(r));
  await new Promise((r) => fakeTelegram.close(r));
  await pool.end();
});

describe('basics', () => {
  it('health check', async () => {
    const r = await api('GET', '/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.database, 'connected');
  });
  it('GET /api/meta gives the lists for the dropdowns', async () => {
    const r = await api('GET', '/api/meta');
    assert.ok(r.body.categories.includes('Bags'));
    assert.ok(r.body.locations.includes('Library'));
  });
  it('unknown URL is a JSON 404, broken JSON is a 400', async () => {
    assert.equal((await api('GET', '/api/nothing')).status, 404);
    const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(r.status, 400);
  });
  it('CORS allows our website and not a stranger', async () => {
    const ok = await api('GET', '/health', { headers: { Origin: FRONTEND } });
    assert.equal(ok.headers.get('access-control-allow-origin'), FRONTEND);
    const bad = await api('GET', '/health', { headers: { Origin: 'http://evil.example' } });
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
  });
  it('security headers are on and x-powered-by is off', async () => {
    const r = await api('GET', '/health');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-powered-by'), null);
  });
});

describe('accounts', () => {
  it('register rejects bad data with 400 (never 500)', async () => {
    const bad = [
      { name: 123, email: 'a@b.co', password: 'password123' },
      { name: 'A', email: 'not-an-email', password: 'password123' },
      { name: 'A', email: 'a@b.co', password: 'short' },
      { name: 'A', email: 'a@b.co', password: 'x'.repeat(73) },
      { name: 'x'.repeat(101), email: 'a@b.co', password: 'password123' },
      { name: 'A', email: { $ne: 1 }, password: 'password123' }
    ];
    for (const body of bad) assert.equal((await api('POST', '/api/auth/register', { body })).status, 400, JSON.stringify(body).slice(0, 60));
  });
  it('a person cannot make themselves admin', async () => {
    const r = await api('POST', '/api/auth/register', { body: { name: 'Eve', email: 'eve@x.com', password: 'password123', role: 'admin' } });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.role, 'user');
    assert.equal(r.body.user.password_hash, undefined);
  });
  it('the same email twice is 409 (also with other letter case)', async () => {
    assert.equal((await api('POST', '/api/auth/register', { body: { name: 'Eve 2', email: 'EVE@x.com', password: 'password123' } })).status, 409);
  });
  it('login: wrong password and unknown email give the same answer', async () => {
    const a = await api('POST', '/api/auth/login', { body: { email: 'eve@x.com', password: 'wrongwrong' } });
    const b = await api('POST', '/api/auth/login', { body: { email: 'nobody@x.com', password: 'wrongwrong' } });
    assert.equal(a.status, 401);
    assert.deepEqual(a.body, b.body);
    assert.equal((await api('POST', '/api/auth/login', { body: { email: 5, password: 'x' } })).status, 400);
  });
  it('me works with a token and fails without or with a fake one', async () => {
    admin = await makeUser('Admin Office', 'admin@school.edu', 'admin');
    anna = await makeUser('Anna Smith', 'anna@school.edu');
    bob = await makeUser('Bob Jones', 'bob@school.edu');
    carl = await makeUser('Carl Lee', 'carl@school.edu');
    const me = await api('GET', '/api/auth/me', { token: admin.token });
    assert.equal(me.body.user.role, 'admin');
    assert.equal((await api('GET', '/api/auth/me')).status, 401);
    assert.equal((await api('GET', '/api/auth/me', { token: 'fake.token.here' })).status, 401);
  });
  it('a token of a deleted user is a clean 401, not a crash', async () => {
    const ghost = await makeUser('Ghost', 'ghost@school.edu');
    await pool.query('DELETE FROM users WHERE id = $1', [ghost.id]);
    assert.equal((await api('POST', '/api/items', { token: ghost.token, body: lostItem() })).status, 401);
  });
});

describe('reporting an item', () => {
  it('needs a login', async () => {
    assert.equal((await api('POST', '/api/items', { body: lostItem() })).status, 401);
  });
  it('rejects bad data with a clear 400', async () => {
    const bad = [
      lostItem({ title: 123 }), lostItem({ title: '   ' }), lostItem({ title: 'x'.repeat(151) }),
      lostItem({ location: undefined }), lostItem({ date_event: undefined }),
      lostItem({ date_event: '2026-02-31' }), lostItem({ date_event: 'Dec 25 2026' }),
      lostItem({ date_event: '2099-01-01' }), lostItem({ category: 'Spaceships' }),
      lostItem({ type: 'borrowed' }), lostItem({ description: 'x'.repeat(2001) })
    ];
    for (const body of bad) assert.equal((await api('POST', '/api/items', { token: anna.token, body })).status, 400, JSON.stringify(body).slice(0, 80));
  });
  it('creates a lost report: right data, privacy rules, date stays a plain date', async () => {
    const r = await api('POST', '/api/items', { token: anna.token, body: lostItem({ category: 'bags' }) });
    assert.equal(r.status, 201);
    const item = r.body.item;
    lostId = item.id;
    assert.equal(item.status, 'open');
    assert.equal(item.category, 'Bags');
    assert.equal(item.date_event, daysAgo(1));
    assert.equal(item.posted_by, 'Anna');
    assert.equal(item.is_owner, true);
    assert.equal(item.user_id, undefined);
    assert.equal(item.poster_name, undefined);
    assert.equal(item.has_pending_claim, false);
    // the time must be the real time, whatever time zone the server or the database uses
    assert.ok(Math.abs(Date.now() - Date.parse(item.created_at)) < 10000, 'created_at is wrong by ' + Math.round((Date.now() - Date.parse(item.created_at)) / 3600000) + ' hours: ' + item.created_at);
  });

  it('ALERT: the admin gets a bell notification, the reporter does not', async () => {
    const mine = await api('GET', '/api/notifications', { token: admin.token });
    const n = mine.body.notifications.find((x) => x.type === 'new_item');
    assert.ok(n, 'admin has a new_item notification');
    assert.equal(n.title, 'New lost report');
    assert.equal(n.item_id, lostId);
    assert.equal(n.is_read, false);
    const annas = await api('GET', '/api/notifications', { token: anna.token });
    assert.equal(annas.body.notifications.length, 0);
  });
  it('ALERT: Telegram gets the report in the admin group AND the school channel', async () => {
    assert.ok(await waitFor(() => sent(ADMIN_CHAT).length >= 1 && sent(CHANNEL).length >= 1), 'both chats got a message');
    const adminMsg = text(sent(ADMIN_CHAT)[0]);
    const channelMsg = text(sent(CHANNEL)[0]);
    assert.match(adminMsg, /New report/);
    assert.match(adminMsg, /LOST/);
    assert.match(adminMsg, /Blue backpack/);
    assert.match(adminMsg, new RegExp(FRONTEND + '/item.html\\?id=' + lostId));
    assert.match(channelMsg, /Blue backpack/);
    assert.doesNotMatch(channelMsg, /New report/);
    // privacy: no names and no email in Telegram
    for (const msg of [adminMsg, channelMsg]) {
      assert.doesNotMatch(msg, /Anna|Smith|anna@school\.edu/);
    }
  });
  it('ALERT: the dashboard activity shows the report and the Telegram alert', async () => {
    assert.ok(await waitFor(async () => {
      const { rows } = await pool.query(`SELECT kind FROM activity_log`);
      return rows.some((r) => r.kind === 'report') && rows.some((r) => r.kind === 'telegram');
    }));
  });
  it('Telegram messages cannot be hijacked with HTML', async () => {
    const before = tg.calls.length;
    const r = await api('POST', '/api/items', { token: anna.token, body: lostItem({ title: '<b>Hacked</b> & <a href="x">link</a>' }) });
    assert.equal(r.status, 201);
    assert.ok(await waitFor(() => tg.calls.length >= before + 2));
    const msg = text(tg.calls.filter((c) => c.body.text && c.body.text.includes('Hacked')).pop());
    assert.match(msg, /&lt;b&gt;Hacked&lt;\/b&gt; &amp; &lt;a href/);
    await pool.query('DELETE FROM items WHERE id = $1', [r.body.item.id]);
  });

  it('a found report with a photo (one request): the file is saved and served', async () => {
    const form = imageForm(foundItem(), PNG, 'image/png', 'bottle.png');
    const r = await api('POST', '/api/items', { token: bob.token, form });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    foundId = r.body.item.id;
    assert.match(r.body.item.image_url, /^\/uploads\/[a-f0-9]{32}\.png$/);
    createdImages.push(r.body.item.image_url);
    const img = await fetch(base + r.body.item.image_url);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.equal(img.headers.get('cross-origin-resource-policy'), 'cross-origin');
  });
  it('Telegram shows the photo when the API has a public https address', async () => {
    assert.ok(await waitFor(() => tg.calls.some((c) => c.method === 'sendPhoto' && c.body.chat_id === CHANNEL)));
    const photo = tg.calls.find((c) => c.method === 'sendPhoto' && c.body.chat_id === CHANNEL);
    assert.match(photo.body.photo, /^https:\/\/api\.example\.test\/uploads\/[a-f0-9]{32}\.png$/);
    assert.match(photo.body.caption, /FOUND/);
  });
  it('a fake image (text with a .png name) is refused and nothing is saved', async () => {
    const count = async () => (await pool.query('SELECT COUNT(*)::int AS n FROM items')).rows[0].n;
    const n = await count();
    const r1 = await api('POST', '/api/items', { token: bob.token, form: imageForm(foundItem({ title: 'Fake' }), Buffer.from('<html>not an image</html>'), 'image/png', 'x.png') });
    assert.equal(r1.status, 400);
    const r2 = await api('POST', '/api/items', { token: bob.token, form: imageForm(foundItem({ title: 'Fake2' }), Buffer.from('hello'), 'text/plain', 'x.txt') });
    assert.equal(r2.status, 400);
    assert.equal(await count(), n);
  });
  it('invalid data with a file removes the uploaded file', async () => {
    const dir = path.join(__dirname, '..', 'uploads');
    const before = fs.readdirSync(dir).length;
    const r = await api('POST', '/api/items', { token: bob.token, form: imageForm(foundItem({ title: '' }), PNG, 'image/png', 'a.png') });
    assert.equal(r.status, 400);
    assert.ok(await waitFor(() => fs.readdirSync(dir).length === before), 'the uploaded file was removed');
  });
});

describe('browsing', () => {
  before(async () => {
    await api('POST', '/api/items', { token: carl.token, body: lostItem({ title: 'Math textbook', category: 'Books', location: 'Room A101' }) });
    await api('POST', '/api/items', { token: carl.token, body: foundItem({ title: '100% cotton hoodie', category: 'Clothing', location: 'Gym' }) });
  });
  it('lists newest first with paging', async () => {
    const r = await api('GET', '/api/items?limit=2');
    assert.equal(r.status, 200);
    assert.equal(r.body.items.length, 2);
    assert.equal(r.body.limit, 2);
    assert.ok(r.body.total >= 4);
    assert.equal(r.body.items[0].title, '100% cotton hoodie');
    const p2 = await api('GET', '/api/items?limit=2&page=2');
    assert.notEqual(p2.body.items[0].id, r.body.items[0].id);
  });
  it('filters: type, category, location, text, dates', async () => {
    assert.ok((await api('GET', '/api/items?type=lost')).body.items.every((i) => i.type === 'lost'));
    assert.equal((await api('GET', '/api/items?category=books')).body.items[0].title, 'Math textbook');
    assert.equal((await api('GET', '/api/items?location=gym')).body.items[0].title, '100% cotton hoodie');
    assert.equal((await api('GET', '/api/items?q=backpack')).body.total, 1);
    assert.equal((await api('GET', '/api/items?from=' + daysAgo(0) + '&to=' + daysAgo(0))).body.items.every((i) => i.date_event === daysAgo(0)), true);
  });
  it('the characters % and _ are searched as letters, not as wildcards', async () => {
    const all = (await api('GET', '/api/items')).body.total;
    const pct = await api('GET', '/api/items?q=' + encodeURIComponent('%'));
    assert.equal(pct.body.total, 1);
    assert.ok(pct.body.total < all);
    assert.equal((await api('GET', '/api/items?q=' + encodeURIComponent('_'))).body.total, 0);
  });
  it('bad filters are a 400', async () => {
    for (const q of ['type=x', 'status=x', 'category=x', 'from=2026-02-31', 'to=abc']) {
      assert.equal((await api('GET', '/api/items?' + q)).status, 400, q);
    }
  });
  it('mine=true needs a login and shows only my reports', async () => {
    assert.equal((await api('GET', '/api/items?mine=true')).status, 401);
    const r = await api('GET', '/api/items?mine=true', { token: carl.token });
    assert.equal(r.body.total, 2);
    assert.ok(r.body.items.every((i) => i.is_owner === true));
  });
  it('public lists never show emails or user ids; admins see the full name and id', async () => {
    const pub = JSON.stringify((await api('GET', '/api/items')).body);
    assert.doesNotMatch(pub, /@school\.edu|user_id|poster_name|Smith|Jones/);
    const adm = (await api('GET', '/api/items/' + lostId, { token: admin.token })).body.item;
    assert.equal(adm.posted_by, 'Anna Smith');
    assert.equal(adm.user_id, anna.id);
  });
  it('item detail: 404 and 400', async () => {
    assert.equal((await api('GET', '/api/items/99999')).status, 404);
    assert.equal((await api('GET', '/api/items/abc')).status, 400);
  });
});

describe('editing and deleting', () => {
  it('only the owner (or an admin) can edit', async () => {
    assert.equal((await api('PUT', '/api/items/' + lostId, { token: bob.token, body: { title: 'Mine now' } })).status, 403);
    assert.equal((await api('PUT', '/api/items/' + lostId)).status, 401);
  });
  it('the owner can edit, clear the description and cannot touch the status', async () => {
    const r = await api('PUT', '/api/items/' + lostId, { token: anna.token, body: { title: 'Blue Nike backpack', description: 'Has a red zipper' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.item.title, 'Blue Nike backpack');
    const cleared = await api('PUT', '/api/items/' + lostId, { token: anna.token, body: { description: null } });
    assert.equal(cleared.body.item.description, null);
    assert.equal((await api('PUT', '/api/items/' + lostId, { token: anna.token, body: { status: 'returned' } })).status, 400);
    assert.equal((await api('PUT', '/api/items/' + lostId, { token: anna.token, body: { title: 'Sneaky edit', status: 'returned' } })).status, 400);
    assert.equal((await api('GET', '/api/items/' + lostId)).body.item.title, 'Blue Nike backpack', 'nothing was changed by the refused request');
    assert.equal((await api('GET', '/api/items/' + lostId)).body.item.status, 'open');
    assert.equal((await api('PUT', '/api/items/' + lostId, { token: anna.token, body: {} })).status, 400);
    assert.equal((await api('PUT', '/api/items/' + lostId, { token: anna.token, body: { date_event: '2026-13-01' } })).status, 400);
  });
});

describe('claims, the admin decision and the alerts', () => {
  it('claim rules', async () => {
    const path = '/api/items/' + foundId + '/claims';
    assert.equal((await api('POST', path, { body: { message: 'It is mine, trust me' } })).status, 401);
    assert.equal((await api('POST', path, { token: bob.token, body: { message: 'my own report' } })).status, 400);       // own report
    assert.equal((await api('POST', path, { token: carl.token, body: {} })).status, 400);                                 // no message
    assert.equal((await api('POST', path, { token: carl.token, body: { message: 'hi' } })).status, 400);                  // too short
    assert.equal((await api('POST', '/api/items/' + lostId + '/claims', { token: carl.token, body: { message: 'I found it, here' } })).status, 400); // lost item
    assert.equal((await api('POST', '/api/items/99999/claims', { token: carl.token, body: { message: 'does not exist' } })).status, 404);
  });
  it('a claim is created; the same person cannot claim twice, even at the same moment', async () => {
    const path = '/api/items/' + foundId + '/claims';
    const r = await api('POST', path, { token: anna.token, body: { message: 'It has a sticker of a cat on the lid' } });
    assert.equal(r.status, 201);
    claimBob = r.body.claim.id;                        // (named after the first claim of the test)
    const results = await Promise.all([
      api('POST', path, { token: carl.token, body: { message: 'Green bottle with my initials' } }),
      api('POST', path, { token: carl.token, body: { message: 'Green bottle with my initials' } })
    ]);
    assert.deepEqual(results.map((x) => x.status).sort(), [201, 409]);
    claimCarl = results.find((x) => x.status === 201).body.claim.id;
    assert.equal((await api('POST', path, { token: anna.token, body: { message: 'asking again and again' } })).status, 409);
    const detail = await api('GET', '/api/items/' + foundId);
    assert.equal(detail.body.item.has_pending_claim, true);
  });
  it('ALERT: reporter and admin get a bell notification, Telegram admin group gets a message without names', async () => {
    const owner = await api('GET', '/api/notifications', { token: bob.token });
    assert.ok(owner.body.notifications.some((n) => n.type === 'new_claim' && n.title === 'Someone claimed your item'));
    const adm = await api('GET', '/api/notifications', { token: admin.token });
    assert.ok(adm.body.notifications.some((n) => n.type === 'new_claim' && n.claim_id === claimBob));
    assert.ok(await waitFor(() => sent(ADMIN_CHAT).some((c) => /New claim/.test(text(c)))));
    const msg = text(sent(ADMIN_CHAT).find((c) => /New claim/.test(text(c))));
    assert.match(msg, /Water bottle/);
    assert.match(msg, new RegExp(FRONTEND + '/admin-claims.html\\?status=pending'));
    assert.doesNotMatch(msg, /Anna|Carl|sticker|cat/);
    assert.equal(sent(CHANNEL).some((c) => /claim/i.test(text(c))), false, 'claims are not announced publicly');
  });
  it('only admins can read claims (they contain private details)', async () => {
    assert.equal((await api('GET', '/api/claims', { token: bob.token })).status, 403);
    assert.equal((await api('GET', '/api/items/' + foundId + '/claims', { token: bob.token })).status, 403);   // not even the reporter
    const list = await api('GET', '/api/claims?status=pending', { token: admin.token });
    assert.equal(list.status, 200);
    assert.equal(list.body.total, 2);
    assert.equal(list.body.claims[0].id, claimBob, 'the claim waiting longest is first');
    assert.equal(list.body.claims[0].claimant_email, 'anna@school.edu');
    assert.match(list.body.claims[0].message, /sticker/);
    assert.equal((await api('GET', '/api/claims?status=weird', { token: admin.token })).status, 400);
    assert.equal((await api('GET', '/api/claims/' + claimBob, { token: admin.token })).body.claim.item_title, 'Water bottle');
    assert.equal((await api('GET', '/api/claims/99999', { token: admin.token })).status, 404);
  });
  it('a person sees only their own claims', async () => {
    const mine = await api('GET', '/api/claims/mine', { token: anna.token });
    assert.equal(mine.body.claims.length, 1);
    assert.equal(mine.body.claims[0].status, 'pending');
    assert.equal(mine.body.claims[0].claimant_email, undefined);
  });
  it('normal users and the reporter CANNOT approve, reject or mark returned', async () => {
    for (const who of [anna, bob, carl]) {
      assert.equal((await api('PATCH', `/api/claims/${claimBob}/approve`, { token: who.token })).status, 403);
      assert.equal((await api('PATCH', `/api/claims/${claimBob}/reject`, { token: who.token })).status, 403);
      assert.equal((await api('PATCH', `/api/items/${foundId}/returned`, { token: who.token })).status, 403);
    }
    assert.equal((await api('PATCH', `/api/claims/${claimBob}/approve`)).status, 401);
  });
  it('the admin approves: item is claimed, the other waiting claim is rejected, everybody is told', async () => {
    assert.equal((await api('PATCH', `/api/claims/${claimBob}/approve`, { token: admin.token, body: { note: 'x'.repeat(301) } })).status, 400);
    const before = tg.calls.length;
    const r = await api('PATCH', `/api/claims/${claimBob}/approve`, { token: admin.token });
    assert.equal(r.status, 200);
    assert.equal(r.body.claim.status, 'approved');
    assert.equal(r.body.item_status, 'claimed');
    assert.equal((await api('GET', '/api/items/' + foundId)).body.item.status, 'claimed');
    assert.equal((await api('GET', '/api/claims/' + claimCarl, { token: admin.token })).body.claim.status, 'rejected');

    const annaN = (await api('GET', '/api/notifications', { token: anna.token })).body.notifications;
    assert.ok(annaN.some((n) => n.type === 'claim_approved' && /collect/.test(n.message)));
    const carlN = (await api('GET', '/api/notifications', { token: carl.token })).body.notifications;
    assert.ok(carlN.some((n) => n.type === 'claim_rejected' && /another claim/.test(n.message)));
    const bobN = (await api('GET', '/api/notifications', { token: bob.token })).body.notifications;
    assert.ok(bobN.some((n) => n.type === 'claim_approved' && n.title === 'Your item has an owner'));
    assert.ok(await waitFor(() => tg.calls.slice(before).some((c) => c.body.chat_id === ADMIN_CHAT && /Claim approved/.test(text(c)))));
  });
  it('a claim cannot be decided twice, and a claimed item cannot be claimed again', async () => {
    assert.equal((await api('PATCH', `/api/claims/${claimBob}/approve`, { token: admin.token })).status, 409);
    assert.equal((await api('PATCH', `/api/claims/${claimCarl}/reject`, { token: admin.token })).status, 409);
    assert.equal((await api('POST', `/api/items/${foundId}/claims`, { token: carl.token, body: { message: 'one more time please' } })).status, 409);
  });
  it('after a claim is approved the reporter cannot edit or delete, an admin still can', async () => {
    assert.equal((await api('PUT', '/api/items/' + foundId, { token: bob.token, body: { title: 'Changed' } })).status, 403);
    assert.equal((await api('DELETE', '/api/items/' + foundId, { token: bob.token })).status, 403);
    assert.equal((await api('PUT', '/api/items/' + foundId, { token: admin.token, body: { description: 'Checked by admin' } })).status, 200);
  });
  it('the admin marks it returned: everybody is told, the channel is updated, twice is a 409', async () => {
    const before = tg.calls.length;
    const r = await api('PATCH', `/api/items/${foundId}/returned`, { token: admin.token });
    assert.equal(r.status, 200);
    assert.equal(r.body.item.status, 'returned');
    for (const who of [bob, anna]) {
      const n = (await api('GET', '/api/notifications', { token: who.token })).body.notifications;
      assert.ok(n.some((x) => x.type === 'item_returned'), who.name);
    }
    assert.ok(await waitFor(() => tg.calls.slice(before).some((c) => c.body.chat_id === CHANNEL && /RETURNED/.test(text(c)))));
    assert.equal((await api('PATCH', `/api/items/${foundId}/returned`, { token: admin.token })).status, 409);
    assert.equal((await api('PATCH', '/api/items/99999/returned', { token: admin.token })).status, 404);
  });
  it('a rejected claim keeps the item open, shows the admin note and the person may try again', async () => {
    const f = await api('POST', '/api/items', { token: carl.token, body: foundItem({ title: 'Black umbrella' }) });
    const itemId = f.body.item.id;
    const c = await api('POST', `/api/items/${itemId}/claims`, { token: bob.token, body: { message: 'It is a long black umbrella' } });
    const rej = await api('PATCH', `/api/claims/${c.body.claim.id}/reject`, { token: admin.token, body: { note: 'Please bring your student card' } });
    assert.equal(rej.body.claim.status, 'rejected');
    assert.equal((await api('GET', '/api/items/' + itemId)).body.item.status, 'open');
    const n = (await api('GET', '/api/notifications', { token: bob.token })).body.notifications;
    assert.ok(n.some((x) => x.type === 'claim_rejected' && /student card/.test(x.message)));
    const again = await api('POST', `/api/items/${itemId}/claims`, { token: bob.token, body: { message: 'I brought proof, it has a tag' } });
    assert.equal(again.status, 201);
    const mine = await api('GET', '/api/claims/mine', { token: bob.token });
    assert.ok(mine.body.claims.some((x) => x.status === 'rejected' && x.admin_note === 'Please bring your student card'));
  });
});

describe('notifications (the bell)', () => {
  it('need a login', async () => {
    assert.equal((await api('GET', '/api/notifications')).status, 401);
    assert.equal((await api('GET', '/api/notifications/unread-count')).status, 401);
  });
  it('unread count, list, mark one, mark all', async () => {
    const count = async () => (await api('GET', '/api/notifications/unread-count', { token: admin.token })).body.unread_count;
    const start = await count();
    assert.ok(start >= 3);
    const list = await api('GET', '/api/notifications?unread=true&limit=2', { token: admin.token });
    assert.equal(list.body.notifications.length, 2);
    assert.equal(list.body.unread_count, start);
    const one = list.body.notifications[0].id;
    assert.equal((await api('PATCH', `/api/notifications/${one}/read`, { token: admin.token })).status, 200);
    assert.equal(await count(), start - 1);
    assert.equal((await api('PATCH', `/api/notifications/${one}/read`, { token: anna.token })).status, 404, "cannot touch another person's notification");
    assert.equal((await api('PATCH', '/api/notifications/abc/read', { token: admin.token })).status, 400);
    const all = await api('PATCH', '/api/notifications/read-all', { token: admin.token });
    assert.equal(all.body.updated, start - 1);
    assert.equal(await count(), 0);
  });
});

describe('admin area', () => {
  it('is closed to normal users', async () => {
    for (const url of ['/api/admin/dashboard', '/api/admin/users']) {
      assert.equal((await api('GET', url, { token: anna.token })).status, 403);
      assert.equal((await api('GET', url)).status, 401);
    }
  });
  it('dashboard: numbers match the database, and the shape matches the website code', async () => {
    const r = await api('GET', '/api/admin/dashboard', { token: admin.token });
    assert.equal(r.status, 200);
    const d = r.body;
    const sql = async (q) => (await pool.query(q)).rows[0].n;
    assert.equal(d.stats.total, await sql('SELECT COUNT(*)::int n FROM items'));
    assert.equal(d.stats.lost, await sql(`SELECT COUNT(*)::int n FROM items WHERE type='lost'`));
    assert.equal(d.stats.found, await sql(`SELECT COUNT(*)::int n FROM items WHERE type='found'`));
    assert.equal(d.stats.returned, 1);
    assert.equal(d.stats.users, await sql('SELECT COUNT(*)::int n FROM users'));
    assert.equal(d.pendingClaims, 1);                       // bob's claim on the umbrella
    assert.ok(d.newToday >= 4);
    assert.equal(d.unreadNotifications, await sql(`SELECT COUNT(*)::int n FROM notifications WHERE user_id=${admin.id} AND is_read=false`));
    assert.equal(d.telegram, 'connected');
    assert.ok(d.newestReports.length <= 5 && d.newestReports.length > 0);
    assert.deepEqual(Object.keys(d.newestReports[0]).sort(), ['created_at', 'id', 'location', 'status', 'title', 'type']);
    assert.equal(d.newestReports[0].title, 'Black umbrella');
    assert.equal(d.newestReports[0].status, 'pending', 'an open item with a waiting claim shows as "pending"');
    assert.ok(d.activity.length > 0);
    assert.deepEqual(Object.keys(d.activity[0]).sort(), ['created_at', 'detail', 'kind', 'title']);
    assert.ok(d.activity.some((a) => a.kind === 'claim'));
  });
  it('users: list, promote to admin, protect against mistakes', async () => {
    const list = await api('GET', '/api/admin/users', { token: admin.token });
    assert.ok(list.body.users.length >= 4);
    assert.equal(list.body.users[0].password_hash, undefined);
    const up = await api('PATCH', `/api/admin/users/${carl.id}/role`, { token: admin.token, body: { role: 'admin' } });
    assert.equal(up.body.user.role, 'admin');
    assert.equal((await api('PATCH', `/api/admin/users/${admin.id}/role`, { token: admin.token, body: { role: 'user' } })).status, 400);
    assert.equal((await api('PATCH', `/api/admin/users/${carl.id}/role`, { token: admin.token, body: { role: 'king' } })).status, 400);
    assert.equal((await api('PATCH', '/api/admin/users/99999/role', { token: admin.token, body: { role: 'user' } })).status, 404);
    await api('PATCH', `/api/admin/users/${carl.id}/role`, { token: admin.token, body: { role: 'user' } });
  });
});

describe('Telegram problems never break the website', () => {
  it('Telegram test button reports success, then failure', async () => {
    const ok = await api('POST', '/api/admin/telegram/test', { token: admin.token });
    assert.equal(ok.body.ok, true);
    assert.equal(ok.body.status, 'connected');
    tg.mode = 'down';
    const bad = await api('POST', '/api/admin/telegram/test', { token: admin.token });
    assert.equal(bad.body.ok, false);
    assert.equal(bad.body.status, 'error');
    assert.equal((await api('GET', '/api/admin/dashboard', { token: admin.token })).body.telegram, 'error');
  });
  it('while Telegram is down a report is still saved and the bell still works', async () => {
    const r = await api('POST', '/api/items', { token: anna.token, body: lostItem({ title: 'Offline test item' }) });
    assert.equal(r.status, 201);
    const n = (await api('GET', '/api/notifications?unread=true', { token: admin.token })).body.notifications;
    assert.ok(n.some((x) => x.message && x.message.includes('Offline test item')));
    tg.mode = 'ok';
  });
});

describe('deleting', () => {
  it('the owner deletes an open report and its photo file disappears', async () => {
    const r = await api('POST', '/api/items', { token: anna.token, form: imageForm(lostItem({ title: 'To delete' }), PNG, 'image/png', 'd.png') });
    const file = path.join(__dirname, '..', r.body.item.image_url);
    assert.ok(fs.existsSync(file));
    assert.equal((await api('DELETE', '/api/items/' + r.body.item.id, { token: bob.token })).status, 403);
    assert.equal((await api('DELETE', '/api/items/' + r.body.item.id, { token: anna.token })).status, 200);
    assert.ok(await waitFor(() => !fs.existsSync(file)), 'the photo file was deleted');
    assert.equal((await api('GET', '/api/items/' + r.body.item.id)).status, 404);
  });
  it('replacing a photo removes the old file', async () => {
    const r = await api('POST', '/api/items', { token: anna.token, form: imageForm(lostItem({ title: 'Photo swap' }), PNG, 'image/png', 'a.png') });
    const old = path.join(__dirname, '..', r.body.item.image_url);
    const swap = await api('POST', `/api/items/${r.body.item.id}/image`, { token: anna.token, form: imageForm({}, PNG, 'image/png', 'b.png') });
    assert.equal(swap.status, 200);
    createdImages.push(swap.body.item.image_url);
    assert.notEqual(swap.body.item.image_url, r.body.item.image_url);
    assert.ok(await waitFor(() => !fs.existsSync(old)), 'the old photo file was deleted');
    assert.equal((await api('POST', `/api/items/${r.body.item.id}/image`, { token: anna.token })).status, 400);
  });
});

describe('login protection', () => {
  it('too many FAILED logins from one address are blocked (429); good logins never count', async () => {
    const h = { 'X-Forwarded-For': '203.0.113.77' };
    for (let i = 0; i < 40; i++) {
      const r = await api('POST', '/api/auth/login', { body: { email: 'eve@x.com', password: 'wrong-' + i }, headers: h });
      assert.equal(r.status, 401);
    }
    const blocked = await api('POST', '/api/auth/login', { body: { email: 'eve@x.com', password: 'password123' }, headers: h });
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error, /Too many/);
    // somebody else on another address is not affected
    const other = await api('POST', '/api/auth/login', { body: { email: 'eve@x.com', password: 'password123' }, headers: { 'X-Forwarded-For': '203.0.113.78' } });
    assert.equal(other.status, 200);
  });
});

describe('setup scripts and the demo data', () => {
  it('seed:demo + seed:admin fill the database; the dashboard shows 16 / 7 / 9 / 1 / 1', async () => {
    await pool.query('TRUNCATE activity_log, notifications, claims, items, users RESTART IDENTITY CASCADE');
    const env = { ...process.env, ADMIN_NAME: 'Admin Office', ADMIN_EMAIL: 'office@school.edu', ADMIN_PASSWORD: 'AdminPass123' };
    const root = path.join(__dirname, '..');
    for (const script of ['initDb', 'seedDemo', 'seedAdmin']) {
      const run = spawnSync(process.execPath, [path.join(root, 'src', 'scripts', script + '.js')], { env, cwd: root, encoding: 'utf8' });
      assert.equal(run.status, 0, script + ': ' + run.stderr + run.stdout);
    }
    const login = await api('POST', '/api/auth/login', { body: { email: 'office@school.edu', password: 'AdminPass123' } });
    assert.equal(login.body.user.role, 'admin');
    const d = (await api('GET', '/api/admin/dashboard', { token: login.body.token })).body;
    assert.deepEqual(d.stats, { total: 16, lost: 7, found: 9, returned: 1, users: 4 });
    assert.equal(d.pendingClaims, 1);
    assert.equal(d.newToday, 2);
    assert.equal(d.newestReports[0].title, 'Black backpack');
    const demo = await api('POST', '/api/auth/login', { body: { email: 'dara@demo.campus', password: 'Demo12345' } });
    assert.equal(demo.status, 200);
    // running the demo seed again replaces the demo data instead of doubling it
    const again = spawnSync(process.execPath, [path.join(root, 'src', 'scripts', 'seedDemo.js')], { env, cwd: root, encoding: 'utf8' });
    assert.equal(again.status, 0);
    assert.equal((await api('GET', '/api/items?limit=1')).body.total, 16);
  });
});
