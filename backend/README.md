# Campus Lost & Found – Backend API

Node.js + Express REST API with PostgreSQL. Users post lost or found items, search them, and claim items. Item owners (or admins) approve or reject claims.

## Requirements
- Node.js 20 or newer
- PostgreSQL 15 or newer

## Setup

1. **Install dependencies**
   ```bash
   cd backend
   npm install
   ```

2. **Create the database** (pgAdmin or psql)
   ```sql
   CREATE DATABASE campus_lost_found;
   ```

3. **Create the tables** – run `database/schema.sql` in the new database
   (pgAdmin: Query Tool → paste the file → Run).

4. **Create your `.env`** – copy `.env.example` to `.env` and fill in the values:

   | Variable | Description |
   |---|---|
   | `PORT` | Server port (default `3000`) |
   | `DB_HOST` | Database host (`localhost`) |
   | `DB_PORT` | Database port (`5432`) |
   | `DB_USER` | Database user (`postgres`) |
   | `DB_PASSWORD` | Your PostgreSQL password |
   | `DB_NAME` | `campus_lost_found` |
   | `JWT_SECRET` | Long random string, **never share or commit it** |
   | `JWT_EXPIRES_IN` | Token lifetime, e.g. `1d` |
   | `ADMIN_NAME` | Name of the seeded admin |
   | `ADMIN_EMAIL` | Email of the seeded admin |
   | `ADMIN_PASSWORD` | Password of the seeded admin (min 8 characters) |

   Generate a secret:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

5. **Create the admin account**
   ```bash
   npm run seed:admin
   ```
   If the email already exists, that user is promoted to admin and the password is not changed.

6. **Start the server**
   ```bash
   npm run dev      # auto-restart with nodemon
   npm start        # plain node
   ```
   Check it works: open `http://localhost:3000/health` – it should show `"database":"connected"`.

## Scripts
| Script | What it does |
|---|---|
| `npm run dev` | Start with nodemon |
| `npm start` | Start with node |
| `npm run seed:admin` | Create or promote the admin from `.env` |

## API overview
Protected routes need the header `Authorization: Bearer <token>` (get the token from login).

| Method | Endpoint | Auth |
|---|---|---|
| GET | `/health` | No |
| POST | `/api/auth/register` | No |
| POST | `/api/auth/login` | No |
| GET | `/api/auth/me` | Yes |
| GET | `/api/items` | No |
| GET | `/api/items/:id` | No |
| POST | `/api/items` | Yes |
| PUT, DELETE | `/api/items/:id` | Owner or admin |
| POST | `/api/items/:id/image` | Owner or admin |
| POST | `/api/items/:id/claims` | Yes |
| GET | `/api/items/:id/claims` | Owner or admin |
| GET | `/api/claims/mine` | Yes |
| PUT | `/api/claims/:id/approve`, `/api/claims/:id/reject` | Owner or admin |
| GET | `/api/admin/users` | Admin |
| GET | `/uploads/<file>` | No (images) |

`GET /api/items` filters: `q`, `type` (`lost`/`found`), `status` (`open`/`claimed`/`returned`), `category`, `location`, `from`, `to` (YYYY-MM-DD), `page`, `limit`.

Images: send `multipart/form-data` with the file in the field named `image` (JPEG, PNG or WebP, max 5 MB).

## Project structure
```
backend/
├── database/schema.sql        # tables
├── src/
│   ├── index.js               # app entry
│   ├── db.js                  # PostgreSQL pool
│   ├── controllers/           # request handlers
│   ├── routes/                # route definitions
│   ├── middleware/            # auth, admin, upload, error handler
│   └── scripts/seedAdmin.js   # npm run seed:admin
└── uploads/                   # uploaded images (git-ignored)
```

## Troubleshooting
| Problem | Fix |
|---|---|
| `database ... does not exist` | Create `campus_lost_found` (step 2) |
| `password authentication failed` | Check `DB_PASSWORD` in `.env` |
| Login returns 500 | `JWT_SECRET` is empty – set it and restart |
| Port already in use | Stop the old server (Ctrl + C) or change `PORT` |
| `.env` changes not applied | Restart the server |