# What changed compared with the first version

The structure of Kimhour's code (routes, controllers, middleware, Postman, README) was kept. These are the changes.

## New: what the teacher asked for
- **Alerts** when something happens: website bell (`notifications` table), admin dashboard activity (`activity_log` table) and **Telegram** (admin group + school channel). See `src/services/alerts.js` and `src/services/telegram.js`.
- Telegram uses plain HTTP (`fetch`), no new library. A Telegram problem never breaks the website.
- Notification endpoints for the bell, and `GET /api/admin/dashboard` for the admin page.

## New endpoints
`GET /api/meta`, `GET /api/claims` (admin list), `GET /api/claims/:id`, `PATCH /api/items/:id/returned`, `GET /api/notifications` (+ `/unread-count`, `/read-all`, `/:id/read`), `GET /api/admin/dashboard`, `PATCH /api/admin/users/:id/role`, `POST /api/admin/telegram/test`, `GET /api/items?mine=true`.
`POST /api/items` now also accepts a photo in the same request (the separate `POST /api/items/:id/image` still exists).

## Rules changed (to match the proposal)
- **Only an admin** approves or rejects claims and marks items returned (before: the reporter could).
- The `status` of an item cannot be edited with `PUT` any more.
- The reporter can edit or delete a report only while it is `open`.
- Claims only for **found** items, and a claim needs a `message`.
- Claim details are visible to admins only.
- Public lists show the **first name** only and no `user_id` (new fields `is_owner`, `has_pending_claim`).
- `location` and `date_event` are required; the date must be real and not in the future; `category` must be in the list.

## Fixed
- `cors` was missing: the website could not call the API. Added (`FRONTEND_URL`).
- Wrong data types or lengths caused a **500**; now a clear **400** (`src/utils/validate.js`).
- A `DATE` column was returned as a JavaScript date that could shift by a day. Now a plain `"YYYY-MM-DD"`.
- Times had no time zone and could be wrong by hours (7 hours between Cambodia and a UTC database). Now `timestamptz`.
- Two people claiming at the same moment: the database now allows only one waiting claim per person and item.
- `DATABASE_URL` with SSL (Neon/Render) is supported. The server refuses to start without a strong `JWT_SECRET`.
- Photos are checked by their real content (not only the name sent by the browser).
- Rate limit on failed logins, security headers (`helmet`), `trust proxy` in production, clean stop on SIGTERM.

## Database
`database/schema.sql` is repeatable and also upgrades an old database. New: `notifications`, `activity_log`, columns `claims.admin_note / decided_by / decided_at`, indexes. Run `npm run db:init`.

## New packages (approved by the team leader)
`cors`, `helmet`, `express-rate-limit`.

## Not done on purpose (ideas for later)
- Photos are stored on the server disk. A free hosting disk is erased at every restart, so use a cloud image service if the photos must last.
- An admin "reopen" action when a claimed item is never collected.
- Email notifications.
