# EnterpriseHub — Modular Enterprise Business Platform

NestJS + Prisma + PostgreSQL REST API, React + TypeScript + Tailwind frontend.
Roles: **Super Admin → Enterprise → Seller → Buyer**, with JWT auth, role guards and per-enterprise data isolation.

## Run it with Docker (one command)

```powershell
docker compose up --build
```

Open **http://localhost:8080** (API docs: http://localhost:8080/api/docs). Three containers: `db` (PostgreSQL 16),
`api` (NestJS; applies migrations on start and, **only when the database is empty**, seeds the demo accounts and then
adds the larger demo batch below, so every login in this README works; restarts never wipe data), `web` (nginx serving the React build and forwarding `/api`, with buffering off for live notifications).
Optional overrides: copy `.env.example` to `.env` (JWT secret, port, PayU keys; set `COOKIE_SECURE=true` behind HTTPS).
`docker compose down` stops it; add `-v` to also delete the database volume.

## Run it locally (without Docker)

```powershell
# 1. Backend
cd backend
npm install
copy .env.example .env          # then set DATABASE_URL to your PostgreSQL (create DB "enterprise_platform")
npx prisma migrate deploy
npm run db:seed
npm run build; npm start          # API on http://localhost:4000/api  (or: npm run start:dev)

# 2. Frontend (new terminal)
cd frontend
npm install
npm run dev                        # http://localhost:5173

# 3. API tests (backend running, freshly seeded DB)
cd backend; npm run test:e2e
```

## API docs

Interactive Swagger docs at **http://localhost:4000/api/docs** (raw OpenAPI JSON: `/api/docs-json`).
Log in with `POST /api/auth/login`, copy `accessToken`, click **Authorize**, then try any endpoint.

## Tests

```powershell
cd backend
npm test            # 33 unit tests: order workflow, checkout split + Decimal money, return window, PayU hashes,
                    # invoice numbers, the auth guard's 401/403 paths, tenant isolation, paging, stock alerts
npm run test:e2e    # 128 end-to-end API tests against the running API (cleans up after itself, even on failure)
```

## Test accounts — one per role (password `password@123`)

| Role | Email |
|---|---|
| Super Admin | admin@platform.com |
| Enterprise (Acme) | owner@acme.com |
| Seller | ravi@acme.com |
| Buyer | arjun@acme.com |

### More demo data

With Docker this is added automatically (give it ~30 s after start-up). Running locally, `npm run db:demo` (in `backend/`, with the API running) adds a realistic batch through the API, without touching existing data:
2 more enterprises (Globex Foods, Initech Services), 5 super admins, 5 enterprise admins, 5 sellers, 5 buyers, 16 products,
7 carts (12 orders, one per seller) with payments, status changes and a cancellation, plus CRM notes. It refuses to run twice.
All accounts use `password@123`, for example:

| Role | Emails |
|---|---|
| Super Admin | anita@platform.com, rahul@platform.com, divya@platform.com, sameer@platform.com, neha@platform.com |
| Enterprise | meera@acme.com, farhan@acme.com, kiran@globex.com, lakshmi@globex.com, rohan@initech.com |
| Seller | priya@acme.com, vikram@acme.com, sunita@acme.com, arvind@globex.com, kavya@initech.com |
| Buyer | sneha@acme.com, rajesh@acme.com, pooja@acme.com, amit@globex.com, nisha@initech.com |

## Demo script (the cross-module workflow)

1. **Super Admin** → Enterprises → *New enterprise* (also creates its admin login).
2. **Enterprise** → Sellers / Buyers → create a seller and a buyer.
3. **Seller** → Products → *New product*.
4. **Buyer** → Shop → *Order* → My Orders → *Pay now* (PayU).
5. **Seller** → Orders → *Manage* → Confirm → Processing → Shipped → Completed. Buyer sees the tracker update.
6. **Enterprise** → Finance (revenue = paid payments), CRM (customer spend + notes), Dashboard.

## PayU

Without keys the backend runs a **PayU simulator** (success / failure page) and settles payments the same way.
For real PayU test mode put `PAYU_KEY` / `PAYU_SALT` in `backend/.env`: the backend signs the request hash
(sha512), the browser posts to PayU, and PayU's callback (`POST /api/payments/payu/callback`) is accepted only
if the reverse hash verifies.

## Architecture notes

- Auth: 15-min JWT access token (kept in memory in the browser) + 7-day refresh token in an httpOnly, SameSite=Strict cookie (stored server-side only as a SHA-256 hash in `Session`). Every refresh rotates the token; replaying an old one after a 10s grace window revokes the session (theft detection). Logout revokes the session, so its access tokens die immediately.
- `AuthGuard` (global): verifies JWT → 401, loads its session + user (logged-out sessions and disabled users/enterprises lose access at once), checks `@Roles()` → 403.
- Activity log (Super Admin → Activity): a global interceptor records every successful create/update/delete by a logged-in user; logins, failed logins, logouts and revoked sessions are recorded by the auth service. Entries keep name snapshots and have no foreign keys, so they survive deletes. Request bodies are never stored.
- Order history: every order change writes an `OrderEvent` in the same transaction (who, from/to status, payment results).
- Live notifications: order placed / status change / cancellation / payment create a `Notification` (after the change commits) and push it over Server-Sent Events (`GET /api/notifications/stream`). The browser reads the stream with `fetch` so the normal Bearer token is used (no token in URLs); it reconnects with back-off and the server closes streams of logged-out sessions on the next heartbeat.
- Cart checkout (`POST /api/orders/checkout`): items are grouped by seller and each group becomes its own order with its own pending payment (paid separately). One transaction: if any item is unavailable or short on stock, nothing is reserved. `POST /api/orders` is the same code path with a one-item cart.
- Low-stock alerts: each product has its own alert level (`lowStockThreshold`, default 5). The seller is notified once when stock crosses it and again when it sells out; `?lowStock=true` filters products with a column-to-column comparison (Prisma field reference); `PATCH /api/products/:id/restock` adds stock with an atomic increment. Dashboards show a Low stock card and a Running low list.
- Invoices: a successful payment gets `INV-YYYY-NNNNNN` from a Postgres sequence (`invoice_number_seq`) in the same transaction that marks it PAID. `GET /api/orders/:id/invoice` (409 until paid, same visibility as the order) feeds the printable page `/invoice/:id`; refunded orders keep their invoice, stamped REFUNDED. "Save as PDF" is the browser's print dialog.
- Returns: the buyer can request a return of a completed order within `RETURN_WINDOW_DAYS` (default 7). The seller/enterprise approves (order → RETURNED, stock restored, payment REFUNDED, invoice stamped refunded) or rejects with a reason; both sides are notified and every step is in the order history. The decision is a conditional update, so it can only happen once. Returned orders don't count as sales.
- Reviews: a buyer rates each line of a completed order once (1-5, enforced by a DB CHECK constraint as well as validation) and can edit it. Product lists carry `ratingAvg`/`ratingCount` (one grouped query per page); `GET /api/products/:id/reviews` returns the average, a 5-to-1 breakdown and reviews signed with a short public name. The seller is notified.
- Enterprise self sign-up: `/register` (public, `POST /api/auth/register-enterprise`, rate limited per IP via `SIGNUP_LIMIT_PER_HOUR`) creates the enterprise and its admin as PENDING. Super Admins are notified and see a "Sign-ups to approve" card and queue; `POST /api/enterprises/:id/approve|reject` (reject needs a reason) is a conditional update. A pending/rejected admin with the right password gets a 403 explaining why (wrong passwords still get the generic 401).
- Analytics (`/analytics`, `GET /api/analytics?tz=`): 12-month sales vs revenue, orders per day (30 days) and top products, grouped in SQL with zero-filled `generate_series` buckets cut in the viewer's time zone and scoped by role. It uses Finance's definitions, and a test checks the totals match Finance exactly. Charts are hand-drawn SVG (no chart library) with hover tooltips, a table view, and motion.
- Login is rate limited (5/min per account, 50/min per IP → 429 with `Retry-After`); helmet sets security headers.
- Tenant scoping in every service (`tenant()`, `orderScope()`…): other enterprises' records return **404** (no existence leak).
- Buyer = CRM customer (no duplicate table); `CustomerNote` holds communication history.
- Order placement runs in a transaction with a conditional stock decrement (no overselling); cancellation restores stock and refunds a captured payment.
- Status workflow: `PENDING → CONFIRMED → PROCESSING → SHIPPED → COMPLETED`, cancel allowed before shipping.
