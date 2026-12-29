# Campus Lost & Found: Backend API

REST API for the school Lost & Found website. Built with **Node.js + Express + PostgreSQL**.

What it does:

- Students and staff **report** lost or found items (with an optional photo), **search** them and **claim** a found item.
- An **admin** checks every claim, approves or rejects it, and marks the item as returned.
- Every important event is announced automatically in **3 places**: the website bell, the admin dashboard and **Telegram**.

```
someone reports an item
        |
        v
  saved in the database
        |
        +--> website bell for every admin       (notifications table)
        +--> admin dashboard "Recent activity"  (activity_log table)
        +--> Telegram admin group + school channel
```

More details: [`docs/API.md`](docs/API.md) (every endpoint) and [`docs/CHANGES.md`](docs/CHANGES.md) (what changed).

## Folder map

```
backend/
├── database/schema.sql        all tables (safe to run again, also upgrades an old database)
├── docs/                      API.md, CHANGES.md, Postman collection
├── src/
│   ├── index.js               starts the server
│   ├── app.js                 builds the Express app (middleware + routes)
│   ├── config.js              reads .env and checks it
│   ├── db.js                  PostgreSQL connection
│   ├── routes/                URL -> function
│   ├── controllers/           the real work for each endpoint
│   ├── middleware/            login check, admin check, upload, rate limit, errors
│   ├── services/              telegram.js and alerts.js (the alert flow)
│   ├── utils/                 validation helpers and lists
│   └── scripts/               initDb, seedAdmin, seedDemo
└── tests/api.test.js          53 automatic tests
```

## Run it on your computer

You need **Node.js 20 or newer** and **PostgreSQL**.

1. Install the packages
   ```bash
   cd backend
   npm install
   ```
2. Create an empty database (name it as you like)
   ```bash
   createdb campus_lost_found
   ```
3. Copy `.env.example` to `.env` and fill in at least these lines
   ```
   DB_PASSWORD=your-postgres-password
   JWT_SECRET=paste-a-long-random-text-here
   ```
   Make a good `JWT_SECRET` with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
4. Create the tables
   ```bash
   npm run db:init
   ```
5. Create the first admin: put `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`, then
   ```bash
   npm run seed:admin
   ```
6. Start the server
   ```bash
   npm start          # or: npm run dev   (restarts when you save a file)
   ```
   Open <http://localhost:3000/health>. You should see `"database":"connected"`.

**Optional: sample data for the demo** (3 fake users, 16 reports, 2 claims; the password is `Demo12345`)
```bash
npm run seed:demo
```

## Telegram alerts (set up once, about 10 minutes)

If you leave the three `TELEGRAM_` lines empty, everything works but Telegram stays silent.

1. In Telegram open **@BotFather**, send `/newbot`, choose a name and a username that ends with `bot`. Copy the **token** (it is a password: never put it on GitHub).
2. Create a **group** for the admins (for example "Lost & Found Admins") and add your bot to it.
3. (Optional) Create a **channel** for all students (for example "Campus Lost & Found") and add the bot as an **administrator** who may post messages.
4. Send any message in the group and in the channel, then open this address in your browser (put your token in):
   ```
   https://api.telegram.org/bot<TOKEN>/getUpdates
   ```
   Find `"chat":{"id":-100...}`. That number is the **chat id**. The group and the channel each have their own.
5. Put them in `.env` and restart the server
   ```
   TELEGRAM_BOT_TOKEN=123456:ABC...
   TELEGRAM_ADMIN_CHAT_ID=-100...
   TELEGRAM_CHANNEL_ID=-100...
   FRONTEND_URL=https://your-website-address
   ```
6. Test it: log in as admin and call `POST /api/admin/telegram/test`. A message must arrive in the admin group. The admin dashboard also shows "Telegram: connected".

Who gets which Telegram message:

| Event | Admin group | School channel |
|---|---|---|
| New report | yes | yes |
| New claim | yes | no |
| Claim approved or rejected | yes | no |
| Item returned | yes | yes |

Telegram messages show **only** the item name, place, date and a link. They never show names, emails or what a claimant wrote. If Telegram is down, the website keeps working (the message is only skipped).
If your token ever leaks, open @BotFather, send `/revoke` and put the new token in `.env`.

## Put it online (Neon + Render)

1. **Neon** (free PostgreSQL): create a project and copy the connection string.
2. **Render** (free Node hosting): New > Web Service > choose the GitHub repository.
   - **Root Directory:** `backend` (if the code is inside a `backend` folder)
   - **Build Command:** `npm install`   **Start Command:** `npm start`
   - **Environment variables:**
     ```
     NODE_ENV=production
     JWT_SECRET=<long random text>
     DATABASE_URL=<the Neon connection string>
     FRONTEND_URL=<address of the website, for example https://campus-lost-found-team.github.io/campus-lost-found-frontend>
     PUBLIC_API_URL=<address Render gives you, https://....onrender.com>
     TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_CHAT_ID, TELEGRAM_CHANNEL_ID
     ```
3. Create the tables and the admin once, from your own computer, with the **same `DATABASE_URL`** in your `.env`:
   ```bash
   npm run db:init
   npm run seed:admin
   ```
4. In the website code set `API_BASE` to the Render address.

Good to know:

- Render's free disk is **erased at every restart or deploy**, so uploaded photos can disappear (the database stays). For the final demo upload the photos again, or move photos to a cloud service later.
- The free Render server **sleeps** after a while. The first request can take about 30 seconds. Open the site once before you present.
- `PUBLIC_API_URL` must start with `https://`. It lets Telegram show the photo of the item. Without it Telegram shows text only.

## Tests

The tests use a **real PostgreSQL database** and a fake Telegram. **They delete all data in that database**, so the database name must end with `_test`.

```bash
createdb campus_lost_found_test
TEST_DB_PASSWORD=your-postgres-password npm test
```
(Windows PowerShell: `$env:TEST_DB_PASSWORD="your-password"; npm test`)

They check: accounts, reports (with bad data), photos, search, claims, the admin-only rules, every alert (bell, dashboard, Telegram), privacy, login protection, the demo data and the dashboard numbers.

**Postman:** import `docs/lost-and-found.postman_collection.json`, set the variables `baseUrl`, `adminEmail`, `adminPassword`, and run the folders from top to bottom (66 requests, 96 checks). To test a photo upload by hand: `POST /api/items`, Body > form-data, text fields plus a **File** field named `image`.

## Problems and answers

| Problem | Answer |
|---|---|
| Server stops with "Configuration problem" | `.env` has no `JWT_SECRET` (or it is shorter than 16 characters) |
| `/health` says database unreachable | Wrong `DB_*` values, PostgreSQL is not running, or the database does not exist |
| Hosted database error about SSL | Use `DATABASE_URL`. For a local URL without SSL add `DB_SSL=false` |
| Website says "blocked by CORS" | `FRONTEND_URL` (or `CORS_ORIGINS`) must be the website address, for example `http://127.0.0.1:5500` |
| `429 Too many failed attempts` | Too many wrong passwords from one network. Wait 15 minutes |
| No Telegram message | Call `POST /api/admin/telegram/test`. Check the token, the chat id (negative number) and that the bot is in the group (admin in the channel) |
| Photos disappeared on Render | Free disk is erased on restart. Upload them again |
| `npm test` refuses to start | The test database name must end with `_test` |

## Security in short

Passwords are hashed with bcrypt. Logins use JWT tokens. All SQL uses parameters (no SQL injection). Only an admin can approve claims or mark items returned. Public lists never show emails, user ids or last names. Photos are checked by their real content, not only by the file name. Failed logins are limited per address. The server refuses to start without a strong `JWT_SECRET`.
