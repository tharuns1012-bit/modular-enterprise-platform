# Interview Guide — EnterpriseHub

A short, simple guide to explain and demo this project in an interview.

---

## 1. What is this project? (say this first, ~30 seconds)

> "EnterpriseHub is a small business platform where many companies (enterprises) can run their business.
> Each company has sellers who list products, and buyers who order them and pay online.
> There are four user roles, and each role only sees what it is allowed to see.
> The backend is NestJS with PostgreSQL and Prisma, and the frontend is React with Tailwind."

**The main idea in one line:**
Super Admin → Enterprise → Seller → Product → Buyer → Order → Payment → Revenue

---

## 2. The four roles (who does what)

| Role | What they do | Login |
|---|---|---|
| **Super Admin** | Owns the whole platform. Creates enterprises, sees everything, manages all users. | admin@platform.com |
| **Enterprise** | A company using the platform. Manages its own sellers, buyers, products, orders, CRM and finance. | owner@acme.com |
| **Seller** | Adds products, receives orders, updates order status, sees own sales. | ravi@acme.com |
| **Buyer** | Browses products, places orders, pays, tracks orders. | arjun@acme.com |

Password for all: `password@123` — or just **click the account on the login page**.

---

## 3. The modules (what each page does)

| Page | What it does |
|---|---|
| **Dashboard** | Numbers for your role (orders, sales, revenue…). All counted live from the database. |
| **Enterprises** | Super Admin creates/edits/deactivates companies. Creating one also creates its admin login. |
| **Users** | Super Admin sees every login, can disable or delete users. |
| **Sellers** | Enterprise adds and manages its sellers. |
| **Buyers** | Enterprise adds and manages its customers. Sellers see only buyers who ordered from them. |
| **Products** | Create, edit, delete, search and filter products. Buyers see it as a "Shop". |
| **Orders** | Buyers place and track orders. Sellers move them through the status steps. |
| **CRM** | Customer list with total spent, orders, notes and status (Lead / Active / Inactive). |
| **Finance** | Total sales, revenue (paid only), pending payments, and a list of all payments. |

Order status steps: **PENDING → CONFIRMED → PROCESSING → SHIPPED → COMPLETED** (or CANCELLED before shipping).

---

## 4. Live demo script (about 8–10 minutes)

Before the interview: start the database, backend and frontend (see README), open http://localhost:5173.

### Step 1 — Super Admin (1 min)
1. Click **Super Admin** on the login page.
2. Show the **Dashboard**: total enterprises, sellers, buyers, orders, sales.
3. Open **Enterprises**. Show the counts per company.
4. Click **New enterprise** → fill name, email and the admin login → Save.
   *Say:* "Creating an enterprise also creates its admin account in one step."
5. Open **Users** to show all logins and their roles.

### Step 2 — Enterprise (1–2 min)
1. Logout → click **Enterprise**.
2. Point out the sidebar is smaller — no Enterprises or Users page.
   *Say:* "The menu is based on the role, and the backend blocks it too, not just the UI."
3. Open **Sellers** and **Buyers** — show you can add one.

### Step 3 — Seller adds a product (1 min)
1. Logout → click **Seller**.
2. **Products → New product** → e.g. "USB Hub", Electronics, ₹1299, stock 20 → Save.
3. Use the **search** box and **category filter**.

### Step 4 — Buyer orders and pays (2 min)
1. Logout → click **Buyer**.
2. **Shop** → click **Order** on "USB Hub" → quantity 2 → Confirm.
   *Say:* "The total is calculated on the server and the stock goes down in the same database transaction."
3. In **My Orders**, click **Pay now** → PayU page → **Pay successfully**.
4. Payment now shows **PAID**.

### Step 5 — Seller processes the order (1 min)
1. Logout → **Seller** → **Orders** → **Manage** on the new order.
2. Click **Mark confirmed → processing → shipped → completed**.
3. (Optional) Login as Buyer → **Track** → show the progress tracker.

### Step 6 — Money and customers (1 min)
1. Login as **Enterprise**.
2. **Finance**: revenue went up by the paid amount.
   *Say:* "Revenue only counts paid payments. Pending ones show separately."
3. **CRM** → open Arjun → show orders, total spent, add a **note**, change status.
4. **Dashboard**: numbers updated.

**That's the full flow, connected through the database.**

---

## 5. Security points to mention (very important)

- **Login uses JWT.** Passwords are stored as **bcrypt hashes**, never plain text.
- **Every API checks the role on the server.** Hiding a menu is not enough.
  - No login → **401 Unauthorized**
  - Wrong role (e.g. Buyer calls an admin API) → **403 Forbidden**
- **Data isolation:** one enterprise can never see another enterprise's data.
  If they try with another company's ID, they get **404** (we don't even reveal it exists).
- A seller sees only **their own** products and orders. A buyer sees only **their own** orders.
- If an admin **disables** a user or enterprise, access stops **immediately** (checked on every request).
- **Input validation** on every API (DTOs with class-validator) → bad input returns **400**.
- **PayU callback** is accepted only if the security hash matches, so a fake "payment success" is rejected.

---

## 6. Technical points (if they ask "how did you build it?")

**Backend (NestJS):**
- One folder per module: `auth, users, enterprises, sellers, buyers, products, orders, crm, finance, dashboard`.
- Each has a **controller** (routes), **service** (logic) and **DTO** (validation).
- One **global guard** does login check + role check for every route.

**Database (PostgreSQL + Prisma):**
- Tables: Enterprise, User, Seller, Buyer, Product, Order, OrderItem, Payment, CustomerNote.
- Foreign keys connect them: Order → Buyer, Seller, Enterprise; OrderItem → Product; Payment → Order.
- **Buyer is also the CRM customer** — no duplicate customer table.

**Smart details worth mentioning:**
- **No overselling:** stock is reduced with a condition "only if enough stock", inside a transaction.
- **Cancel = undo:** cancelling an order puts the stock back and refunds a paid payment.
- **Status rules on the server:** you can't jump from PENDING straight to COMPLETED.
- **Can't delete a product that has orders** (keeps history safe) — you deactivate it instead.

**Frontend (React + Tailwind):**
- Sidebar and routes come from one list based on role.
- Tables, modals, search, filters, status badges, loading/empty/error states, toast messages.

---

## 7. Testing (proof it works)

- `backend/test/e2e.mjs` runs **54 automated API tests**:
  login, 401/403 checks, full order-to-revenue flow, stock, payments, CRM, and data isolation between enterprises, sellers and buyers.
- Run it: `cd backend; npm run test:e2e` (backend running, fresh seed).
- *Say:* "The tests found a real data-isolation bug during development, and I fixed it."

---

## 8. Honest limits (if they ask "what would you improve?")

- PayU runs in **simulator mode** until real merchant keys are added (the real PayU code is ready).
- Logout removes the token on the browser; the token itself expires after 8 hours.
- One product per order for now (the database already supports more).
- No self sign-up; enterprises create buyers.
- Next steps: pagination, refresh tokens, audit log, Docker setup, unit tests.

---

## 9. Quick answers to common questions

- **Why NestJS?** Clear module structure, built-in guards, validation and dependency injection.
- **Why Prisma?** Type-safe database queries and easy migrations.
- **How do you stop Enterprise A seeing Enterprise B's data?** Every query adds the user's enterprise ID as a filter on the server.
- **Where are roles checked?** In a global NestJS guard, using the `@Roles()` decorator on each route.
- **Is the dashboard real?** Yes — every number is a live database query, nothing is hardcoded.
