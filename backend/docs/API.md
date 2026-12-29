# API guide (for the frontend and the backend team)

Base address: `http://localhost:3000` while developing (the website keeps it in `API_BASE`).
Everything is JSON, except photo uploads (multipart form).

## Basics

**Login.** Call `POST /api/auth/login`, keep the `token`, and send it with every request that needs a login:

```
Authorization: Bearer <token>
```

**Roles.** There are only two: `user` (every student and staff member who registers) and `admin`. A person who is not logged in is just a visitor. Nobody can choose the role when registering.

**Errors** always look the same:

```json
{ "error": "date_event must be a real date written as YYYY-MM-DD" }
```

| Status | Meaning |
|---|---|
| 400 | The data sent is not valid (the message says why) |
| 401 | Not logged in, or the login expired |
| 403 | Logged in, but not allowed (for example a normal user calling an admin endpoint) |
| 404 | Does not exist |
| 409 | Conflict (email already used, claim already decided, second claim...) |
| 413 | File or body too large (photo limit: 5 MB) |
| 429 | Too many failed logins, wait 15 minutes |

**Dates and times.** `date_event` is a plain date `"2026-12-25"` (never moves with time zones). `created_at` is an ISO time in UTC (`"2026-12-26T11:20:18.876Z"`): in JavaScript use `new Date(created_at)`.

**Paging.** List endpoints accept `?page=1&limit=20` and answer with `page`, `limit`, `total`.

**Photos.** `image_url` is a path like `/uploads/ab12....jpg`. Show it with `API_BASE + item.image_url`.

## All endpoints

Who: **public** = anyone, **user** = logged in, **admin** = admins only.

| Method | URL | Who | What it does |
|---|---|---|---|
| GET | `/health` | public | Is the server and database alive |
| GET | `/api/meta` | public | Lists for the dropdowns (categories, places, types, statuses) |
| POST | `/api/auth/register` | public | Create an account `{name, email, password}` |
| POST | `/api/auth/login` | public | Log in `{email, password}` -> `{token, user}` |
| GET | `/api/auth/me` | user | Who am I |
| GET | `/api/items` | public | Search and list reports (filters below) |
| GET | `/api/items/:id` | public | One report |
| POST | `/api/items` | user | New report (JSON, or form with a photo) -> **triggers the alerts** |
| PUT | `/api/items/:id` | owner or admin | Edit a report |
| DELETE | `/api/items/:id` | owner or admin | Delete a report |
| POST | `/api/items/:id/image` | owner or admin | Add or replace the photo |
| POST | `/api/items/:id/claims` | user | "This is mine" `{message}` -> **triggers the alerts** |
| PATCH | `/api/items/:id/returned` | admin | The item was given back -> **triggers the alerts** |
| GET | `/api/items/:id/claims` | admin | Claims of one item |
| GET | `/api/claims/mine` | user | My own claims |
| GET | `/api/claims` | admin | All claims `?status=pending|approved|rejected` |
| GET | `/api/claims/:id` | admin | One claim |
| PATCH | `/api/claims/:id/approve` | admin | Approve `{note?}` -> **triggers the alerts** |
| PATCH | `/api/claims/:id/reject` | admin | Reject `{note?}` -> **triggers the alerts** |
| GET | `/api/notifications` | user | My bell list `?unread=true` |
| GET | `/api/notifications/unread-count` | user | The number on the bell |
| PATCH | `/api/notifications/read-all` | user | Mark all as read |
| PATCH | `/api/notifications/:id/read` | user | Mark one as read |
| GET | `/api/admin/dashboard` | admin | Everything for the admin dashboard page |
| GET | `/api/admin/users` | admin | All users |
| PATCH | `/api/admin/users/:id/role` | admin | Make someone `admin` or `user` `{role}` |
| POST | `/api/admin/telegram/test` | admin | Send a test message to the admin group |

## Reports (items)

### Create: `POST /api/items`

Required: `type` (`lost` or `found`), `title` (1-150 characters), `location` (1-150), `date_event` (`YYYY-MM-DD`, not in the future).
Optional: `description` (up to 2000), `category` (one of `GET /api/meta` -> `categories`).

**JSON** (no photo):
```json
{ "type": "lost", "title": "Red notebook", "category": "Books", "location": "Library", "date_event": "2026-12-25" }
```
**With a photo, in ONE request:** send a form (`FormData`) with the same fields plus a file field named `image` (JPEG, PNG or WebP, up to 5 MB):
```js
const form = new FormData();
form.append('type', 'found'); form.append('title', 'Water bottle');
form.append('location', 'Cafeteria'); form.append('date_event', '2026-12-26');
form.append('image', fileInput.files[0]);
fetch(API_BASE + '/api/items', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
// do NOT set Content-Type yourself: the browser adds it
```
Answer `201`:
```json
{ "item": {
    "id": 17, "type": "lost", "title": "Red notebook", "description": null, "category": "Books",
    "location": "Library", "date_event": "2026-12-25", "image_url": null, "status": "open",
    "created_at": "2026-12-26T11:20:18.876Z", "has_pending_claim": false,
    "posted_by": "Sok", "is_owner": true } }
```

### List: `GET /api/items`

Filters (all optional, can be combined): `q` (words in title or description), `type`, `status` (`open|claimed|returned`), `category`, `location` (part of the name), `from` and `to` (`YYYY-MM-DD`), `mine=true` (only my reports, needs a login), `page`, `limit`.
Newest first. Answer:
```json
{ "items": [ { "id": 1, "type": "lost", "title": "Black backpack", "description": "...", "category": "Bags",
               "location": "Library", "date_event": "2026-12-26", "image_url": null, "status": "open",
               "created_at": "2026-12-26T11:10:15.488Z", "has_pending_claim": false,
               "posted_by": "Sok", "is_owner": false } ],
  "page": 1, "limit": 20, "total": 16 }
```

What the website may rely on:

- `posted_by` is only the **first name** (admins see the full name).
- `user_id` is **not** sent to normal users. Use `is_owner` (true when the logged-in person made the report).
- `has_pending_claim` is true while a claim waits for the admin (show a "Claim sent" badge).
- `status`: `open` -> `claimed` (admin approved a claim) -> `returned` (admin marked it).
- The owner can edit or delete only while the status is `open`. The `status` can never be edited with `PUT` (the API answers 400).

## Claims

Only **found** items can be claimed. A claim needs a `message` (5-1000 characters) in which the person describes something only the owner knows. Nobody can claim their own report, and one person can have only one waiting claim per item.

`POST /api/items/12/claims` with `{ "message": "It has a sticker of a cat on the lid" }` -> `201 { "claim": { "id": 4, "item_id": 12, "status": "pending", "created_at": "..." } }`

The **claim text and the claimant are private**: only admins can read them. The reporter is only told that "someone claimed your item".

Admin list `GET /api/claims?status=pending` (the one waiting longest comes first):
```json
{ "claims": [ { "id": 1, "item_id": 3, "message": "It has my photo and my student number 12345 on the back.",
                "status": "pending", "admin_note": null, "created_at": "...", "decided_at": null,
                "item_title": "Student ID card", "item_type": "found", "item_location": "Main gate",
                "item_status": "open", "item_image_url": null,
                "claimant_id": 3, "claimant_name": "Vann Piseth", "claimant_email": "piseth@demo.campus" } ],
  "page": 1, "limit": 20, "total": 1 }
```
Approve: `PATCH /api/claims/1/approve` (optional `{ "note": "..." }`, up to 300 characters) -> item becomes `claimed`, other waiting claims on the same item are rejected automatically.
Reject: `PATCH /api/claims/1/reject` with `{ "note": "Please bring your student card" }` (the person sees the note in their bell and in `GET /api/claims/mine`). The item stays `open`.
Return: `PATCH /api/items/3/returned` -> status `returned`.

## Notifications (the bell)

`GET /api/notifications/unread-count` -> `{ "unread_count": 3 }` (ask every 30 seconds).
`GET /api/notifications?unread=true&limit=10`:
```json
{ "notifications": [ { "id": 1, "type": "new_item", "title": "New lost report", "message": "Red notebook · Library",
                       "item_id": 17, "claim_id": null, "is_read": false, "created_at": "..." } ],
  "unread_count": 1, "total": 1, "page": 1, "limit": 10 }
```
`type` is one of `new_item`, `new_claim`, `claim_approved`, `claim_rejected`, `item_returned`. Open `item.html?id=<item_id>` when the person clicks one.

## The alert flow (what happens automatically)

| Event | Bell | Dashboard activity | Telegram |
|---|---|---|---|
| New report | every admin (not the reporter) | "New report" | admin group **and** school channel |
| New claim | the reporter + every admin | "Claim sent" | admin group |
| Claim approved | the claimant + the reporter | admin name + "approved the claim..." | admin group |
| Claim rejected | the claimant (with the admin note) | same | admin group |
| Other waiting claims after an approval | each of them: "another claim was approved" | | |
| Item returned | the reporter + the person whose claim was approved | admin name + "marked ... as returned" | school channel and admin group |

A "Telegram alert sent" line appears in the dashboard activity each time Telegram accepted a message.
Telegram text: item name, place, date and a link. Never names, emails or claim text.

## Admin dashboard: `GET /api/admin/dashboard`

```json
{ "stats": { "total": 16, "lost": 7, "found": 9, "returned": 1, "users": 4 },
  "pendingClaims": 1,
  "newToday": 2,
  "unreadNotifications": 3,
  "telegram": "connected",
  "newestReports": [ { "id": 3, "type": "found", "title": "Student ID card", "location": "Main gate",
                       "created_at": "...", "status": "pending" } ],
  "activity": [ { "kind": "claim", "title": "Claim sent", "detail": "for Student ID card", "created_at": "..." } ] }
```

- `newToday` = reports created in the last 24 hours.
- `telegram` is `connected`, `error` or `off`.
- In `newestReports` an `open` item with a waiting claim has the status `pending` ("Claim sent" on the dashboard).
- `activity[].kind` is `report`, `claim`, `telegram` or `returned`.
- This is exactly the shape that `admin.js` (the dashboard page) expects. Set `useMock: false` there.
