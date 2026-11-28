// End-to-end API test: full workflow + security. Run against a freshly seeded DB:
//   npm run db:seed && npm run start   (in another terminal)   then   npm run test:e2e
import assert from 'node:assert/strict';

const API = process.env.API_URL ?? 'http://localhost:4000/api';
const PW = 'password@123';
let passed = 0;

async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function expect(status, method, path, token, body) {
  const r = await call(method, path, token, body);
  assert.equal(r.status, status, `${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✔ ${name}`);
}
const login = async (email, password = PW) => (await expect(200, 'POST', '/auth/login', null, { email, password })).accessToken;
/** List endpoints return { items, total, page, limit }; tests that only need the rows use this. */
const list = async (path, token) => (await expect(200, 'GET', path + (path.includes('?') ? '&' : '?') + 'limit=100', token)).items;
// Strings compare like the DB collation does (case-insensitive), numbers numerically.
const cmp = (a, b) => (typeof a === 'string' ? a.localeCompare(b, 'en', { sensitivity: 'base' }) : a - b);
const sorted = (values, dir) => values.every((v, i) => i === 0 || (dir === 'asc' ? cmp(values[i - 1], v) <= 0 : cmp(values[i - 1], v) >= 0));

// Everything a run creates lives inside one throwaway enterprise ("Test Co"). Its id is recorded the
// moment it exists, and run() is wrapped in try/finally, so it is deleted even if a test fails midway.
const cleanup = { adminToken: null, enterpriseIds: [] };

async function run() {
console.log('Auth');
const admin = await login('admin@platform.com');
cleanup.adminToken = admin;
const acme = await login('owner@acme.com');
const ravi = await login('ravi@acme.com');     // Acme seller
const arjun = await login('arjun@acme.com');   // Acme buyer

await test('invalid login -> 401', () => expect(401, 'POST', '/auth/login', null, { email: 'admin@platform.com', password: 'wrong-pass' }));
await test('login validation -> 400', () => expect(400, 'POST', '/auth/login', null, { email: 'not-an-email', password: '' }));
await test('no token -> 401', () => expect(401, 'GET', '/dashboard'));
await test('garbage token -> 401', () => expect(401, 'GET', '/dashboard', 'abc.def.ghi'));
await test('/auth/me returns role', async () => assert.equal((await expect(200, 'GET', '/auth/me', ravi)).role, 'SELLER'));

console.log('Sessions: refresh rotation, reuse detection, real logout');
const authCall = (path, cookie) => fetch(`${API}/auth/${path}`, { method: 'POST', headers: cookie ? { cookie } : {} });
const cookieOf = (res) => res.headers.getSetCookie().find((c) => c.startsWith('refresh_token=')) ?? '';
const sessionLogin = async (email) => {
  const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const body = await res.json();
  return { token: body.accessToken, body, setCookie: cookieOf(res), cookie: cookieOf(res).split(';')[0] };
};
const s1 = await sessionLogin('owner@acme.com');
await test('login: refresh token only in an httpOnly/SameSite=Strict cookie, never in the body', async () => {
  assert.deepEqual(Object.keys(s1.body).sort(), ['accessToken', 'user']);
  assert.match(s1.setCookie, /HttpOnly/i);
  assert.match(s1.setCookie, /SameSite=Strict/i);
  assert.match(s1.setCookie, /Path=\/api\/auth/i);
});
let rotated;
await test('refresh: new access token + rotated cookie', async () => {
  const res = await authCall('refresh', s1.cookie);
  assert.equal(res.status, 200);
  rotated = { token: (await res.json()).accessToken, cookie: cookieOf(res).split(';')[0] };
  assert.ok(rotated.cookie && rotated.cookie !== s1.cookie);
  await expect(200, 'GET', '/dashboard', rotated.token);
});
await test('old cookie right after rotation (two tabs racing) -> 200, cookie left alone', async () => {
  const res = await authCall('refresh', s1.cookie);
  assert.equal(res.status, 200);
  assert.equal(cookieOf(res), '');
});
await test('logout: 204, access token dead immediately, refresh cookie dead', async () => {
  assert.equal((await authCall('logout', rotated.cookie)).status, 204);
  await expect(401, 'GET', '/dashboard', rotated.token);
  await expect(401, 'GET', '/dashboard', s1.token);
  assert.equal((await authCall('refresh', rotated.cookie)).status, 401);
});
await test('refresh without cookie -> 401; logout without cookie -> 204 (idempotent)', async () => {
  assert.equal((await authCall('refresh')).status, 401);
  assert.equal((await authCall('logout')).status, 204);
});
await test('replayed old refresh token after the grace window revokes the session (theft detection)', async () => {
  const s = await sessionLogin('ravi@acme.com');
  const r1 = await authCall('refresh', s.cookie);
  const fresh = { token: (await r1.json()).accessToken, cookie: cookieOf(r1).split(';')[0] };
  await new Promise((r) => setTimeout(r, 11_000)); // > REFRESH_REUSE_GRACE_MS (10s default)
  assert.equal((await authCall('refresh', s.cookie)).status, 401); // attacker replays the stolen old token
  await expect(401, 'GET', '/dashboard', fresh.token); // ...and the real user's session is gone too
  assert.equal((await authCall('refresh', fresh.cookie)).status, 401);
});

console.log('Login rate limit + security headers');
const bruteEmail = `brute-${Date.now()}@test.com`;
await test('6th failed login for one account -> 429 with Retry-After', async () => {
  const email = bruteEmail;
  for (let i = 1; i <= 5; i++) await expect(401, 'POST', '/auth/login', null, { email, password: 'wrong-pass' });
  const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'wrong-pass' }) });
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get('retry-after-login-account')) > 0);
  assert.match((await res.json()).message, /Too many login attempts/);
});
await test('a locked account does not block other accounts', async () => assert.ok(await login('owner@acme.com')));
await test('security headers set, X-Powered-By hidden', async () => {
  const h = (await fetch(`${API}/auth/me`)).headers;
  assert.equal(h.get('x-content-type-options'), 'nosniff');
  assert.ok(h.get('content-security-policy')?.includes("default-src 'self'"));
  assert.ok(h.get('strict-transport-security'));
  assert.equal(h.get('x-powered-by'), null);
});

console.log('Role permissions (403)');
await test('buyer cannot list enterprises', () => expect(403, 'GET', '/enterprises', arjun));
await test('buyer cannot list users', () => expect(403, 'GET', '/users', arjun));
await test('enterprise cannot create enterprise', () => expect(403, 'POST', '/enterprises', acme, {}));
await test('seller cannot manage sellers', () => expect(403, 'GET', '/sellers', ravi));
await test('buyer cannot create product', () => expect(403, 'POST', '/products', arjun, {}));
await test('seller cannot place order', () => expect(403, 'POST', '/orders', ravi, {}));
await test('buyer cannot view finance', () => expect(403, 'GET', '/finance/summary', arjun));
await test('seller cannot use CRM', () => expect(403, 'GET', '/crm/customers', ravi));

console.log('Pagination + sorting');
await test('page shape: { items, total, page, limit }', async () => {
  const p = await expect(200, 'GET', '/products?limit=2&page=1', acme);
  assert.deepEqual([Object.keys(p).sort(), p.page, p.limit], [['items', 'limit', 'page', 'total'], 1, 2]);
  assert.ok(p.items.length <= 2 && p.total >= p.items.length);
});
await test('walking all pages returns every row exactly once', async () => {
  const first = await expect(200, 'GET', '/products?limit=2&page=1', acme);
  const ids = [];
  for (let page = 1; page <= Math.ceil(first.total / 2); page++) {
    ids.push(...(await expect(200, 'GET', `/products?limit=2&page=${page}&sort=name&order=asc`, acme)).items.map((x) => x.id));
  }
  assert.equal(ids.length, first.total);
  assert.equal(new Set(ids).size, first.total);
});
await test('sort by price asc / order total desc / seller name (nested)', async () => {
  assert.ok(sorted((await list('/products?sort=price&order=asc', acme)).map((x) => Number(x.price)), 'asc'));
  assert.ok(sorted((await list('/orders?sort=totalAmount&order=desc', acme)).map((x) => Number(x.totalAmount)), 'desc'));
  assert.ok(sorted((await list('/sellers?sort=name&order=asc', admin)).map((x) => x.user.name), 'asc'));
});
await test('filters still combine with paging (users by role)', async () => {
  assert.ok((await list('/users?role=BUYER', admin)).every((u) => u.role === 'BUYER'));
});
await test('bad paging/sort input -> 400', async () => {
  await expect(400, 'GET', '/products?sort=passwordHash', acme);
  await expect(400, 'GET', '/products?limit=500', acme);
  await expect(400, 'GET', '/products?page=0', acme);
  await expect(400, 'GET', '/orders?order=sideways', acme);
});
await test('page past the end is empty, total unchanged', async () => {
  const p = await expect(200, 'GET', '/products?page=999', acme);
  assert.equal(p.items.length, 0);
  assert.ok(p.total > 0);
});

console.log('Workflow: Super Admin -> Enterprise -> Seller -> Product -> Buyer -> Order -> Payment -> Revenue');
const stamp = Date.now();
const ent = await expect(201, 'POST', '/enterprises', admin, {
  name: 'Test Co', email: `test${stamp}@co.com`, phone: '123', address: 'Somewhere',
  adminName: 'Test Owner', adminEmail: `owner${stamp}@co.com`, adminPassword: PW,
});
cleanup.enterpriseIds.push(ent.id);
await test('super admin created enterprise + its admin login', async () => assert.ok(ent.id));
await test('duplicate enterprise email -> 409', () => expect(409, 'POST', '/enterprises', admin, {
  name: 'Dup', email: `test${stamp}@co.com`, adminName: 'X Y', adminEmail: `x${stamp}@co.com`, adminPassword: PW,
}));
const owner = await login(`owner${stamp}@co.com`);
const seller = await expect(201, 'POST', '/sellers', owner, { name: 'New Seller', email: `seller${stamp}@co.com`, password: PW });
const buyer = await expect(201, 'POST', '/buyers', owner, { name: 'New Buyer', email: `buyer${stamp}@co.com`, password: PW });
await test('enterprise created seller + buyer in its own tenant', async () => {
  assert.equal(seller.enterpriseId, ent.id);
  assert.equal(buyer.enterpriseId, ent.id);
});
const sellerTok = await login(`seller${stamp}@co.com`);
const buyerTok = await login(`buyer${stamp}@co.com`);

const product = await expect(201, 'POST', '/products', sellerTok, { name: 'Widget', category: 'Tools', price: 250.5, stock: 10 });
await test('seller created product (enterprise inherited)', async () => assert.equal(product.enterpriseId, ent.id));
await test('product validation -> 400', () => expect(400, 'POST', '/products', sellerTok, { name: 'X', category: 'T', price: -1, stock: 1.5 }));
await test('product edit', async () => assert.equal((await expect(200, 'PATCH', `/products/${product.id}`, sellerTok, { price: 300 })).price, '300'));
await test('product search + filter', async () => {
  const found = await list('/products?search=widg&category=Tools', buyerTok);
  assert.equal(found.length, 1);
  assert.equal((await list('/products?search=nomatch', buyerTok)).length, 0);
});

const order = await expect(201, 'POST', '/orders', buyerTok, { productId: product.id, quantity: 3 });
await test('buyer placed order: total = price x qty, payment pending', async () => {
  assert.equal(Number(order.totalAmount), 900);
  assert.equal(order.status, 'PENDING');
  assert.equal(order.payment.status, 'PENDING');
  assert.equal(order.sellerId, seller.id);
});
await test('stock decremented', async () => assert.equal((await expect(200, 'GET', `/products/${product.id}`, sellerTok)).stock, 7));
await test('cannot order more than stock -> 400', () => expect(400, 'POST', '/orders', buyerTok, { productId: product.id, quantity: 99 }));
await test('seller receives order', async () => assert.equal((await list('/orders', sellerTok)).length, 1));
await test('invalid status jump -> 400', () => expect(400, 'PATCH', `/orders/${order.id}/status`, sellerTok, { status: 'COMPLETED' }));
await test('buyer cannot confirm own order -> 403', () => expect(403, 'PATCH', `/orders/${order.id}/status`, buyerTok, { status: 'CONFIRMED' }));
await test('seller moves order CONFIRMED -> PROCESSING -> SHIPPED', async () => {
  for (const status of ['CONFIRMED', 'PROCESSING', 'SHIPPED']) await expect(200, 'PATCH', `/orders/${order.id}/status`, sellerTok, { status });
});
await test('buyer tracks order status', async () => assert.equal((await expect(200, 'GET', `/orders/${order.id}`, buyerTok)).status, 'SHIPPED'));

const pay = await expect(200, 'POST', `/payments/${order.id}/initiate`, buyerTok);
await test('payment initiate (simulator mode without PayU keys)', async () => assert.equal(pay.mode, 'simulator'));
await test('failed payment keeps revenue at 0', async () => {
  await expect(200, 'POST', '/payments/simulate', buyerTok, { txnid: pay.txnid, success: false });
  assert.equal((await expect(200, 'GET', '/finance/summary', owner)).revenue, 0);
});
const pay2 = await expect(200, 'POST', `/payments/${order.id}/initiate`, buyerTok);
await test('successful payment -> PAID', async () => assert.equal((await expect(200, 'POST', '/payments/simulate', buyerTok, { txnid: pay2.txnid, success: true })).status, 'PAID'));
await test('cannot pay twice -> 400', () => expect(400, 'POST', `/payments/${order.id}/initiate`, buyerTok));
await test('PayU callback with forged hash -> 401', () => expect(401, 'POST', '/payments/payu/callback', null, { txnid: pay2.txnid, status: 'success', hash: 'forged' }));
await expect(200, 'PATCH', `/orders/${order.id}/status`, sellerTok, { status: 'COMPLETED' });

await test('finance: enterprise revenue/sales', async () => {
  const f = await expect(200, 'GET', '/finance/summary', owner);
  assert.deepEqual([f.totalSales, f.revenue, f.paidOrders, f.pendingPayments], [900, 900, 1, 0]);
});
await test('finance: seller revenue', async () => assert.equal((await expect(200, 'GET', '/finance/summary', sellerTok)).revenue, 900));
await test('dashboard reflects DB (enterprise)', async () => {
  const d = await expect(200, 'GET', '/dashboard', owner);
  const card = (l) => d.cards.find((c) => c.label === l).value;
  assert.deepEqual([card('Products'), card('Sellers'), card('Buyers'), card('Orders'), card('Revenue (Paid)')], [1, 1, 1, 1, 900]);
});
await test('dashboard (buyer) completed orders', async () => {
  const d = await expect(200, 'GET', '/dashboard', buyerTok);
  assert.equal(d.cards.find((c) => c.label === 'Completed Orders').value, 1);
});

console.log('Cancellation restores stock');
const o2 = await expect(201, 'POST', '/orders', buyerTok, { productId: product.id, quantity: 2 });
await test('buyer cancels pending order, stock back to 7', async () => {
  await expect(200, 'PATCH', `/orders/${o2.id}/status`, buyerTok, { status: 'CANCELLED' });
  assert.equal((await expect(200, 'GET', `/products/${product.id}`, sellerTok)).stock, 7);
});

console.log('Order history timeline');
const step = (e) => [e.type, e.fromStatus ?? '', e.toStatus ?? '', e.actor?.role ?? 'SYSTEM'].join(':');
await test('full workflow is recorded in order, with who did each step', async () => {
  const d = await expect(200, 'GET', `/orders/${order.id}`, buyerTok);
  assert.deepEqual(d.events.map(step), [
    'CREATED::PENDING:BUYER',
    'STATUS_CHANGED:PENDING:CONFIRMED:SELLER',
    'STATUS_CHANGED:CONFIRMED:PROCESSING:SELLER',
    'STATUS_CHANGED:PROCESSING:SHIPPED:SELLER',
    'PAYMENT_FAILED:::BUYER',
    'PAYMENT_PAID:::BUYER',
    'STATUS_CHANGED:SHIPPED:COMPLETED:SELLER',
  ]);
  assert.ok(d.events.every((e, i) => i === 0 || e.createdAt >= d.events[i - 1].createdAt), 'events are in time order');
  assert.match(d.events.find((e) => e.type === 'PAYMENT_PAID').note, /^MOCK · ref /);
});
await test('cancellation is recorded with the buyer as actor', async () => {
  const d = await expect(200, 'GET', `/orders/${o2.id}`, sellerTok);
  assert.deepEqual(d.events.map(step), ['CREATED::PENDING:BUYER', 'STATUS_CHANGED:PENDING:CANCELLED:BUYER']);
});
await test('status update response already contains the new event', async () => {
  const o3 = await expect(201, 'POST', '/orders', buyerTok, { productId: product.id, quantity: 1 });
  const updated = await expect(200, 'PATCH', `/orders/${o3.id}/status`, sellerTok, { status: 'CONFIRMED' });
  assert.equal(updated.events.at(-1).toStatus, 'CONFIRMED');
  await expect(200, 'PATCH', `/orders/${o3.id}/status`, sellerTok, { status: 'CANCELLED' }); // put stock back
});
await test('list endpoint stays light (no events)', async () => {
  assert.ok((await list('/orders', buyerTok)).every((o) => o.events === undefined));
});

console.log('CRM');
await test('CRM shows buyer with spend + notes', async () => {
  const customers = await list('/crm/customers', owner);
  assert.equal(Number(customers[0].totalSpent), 900);
  await expect(201, 'POST', `/crm/customers/${buyer.id}/notes`, owner, { note: 'Followed up by phone' });
  const c = await expect(200, 'GET', `/crm/customers/${buyer.id}`, owner);
  assert.equal(c.notes.length, 1);
  assert.equal(c.orders.length, 3); // completed + two cancelled (spend above excludes cancelled)
});
await test('CRM customer status via buyers API', async () => assert.equal((await expect(200, 'PATCH', `/buyers/${buyer.id}`, owner, { status: 'LEAD' })).status, 'LEAD'));

console.log('Live notifications (SSE)');
/** Opens the SSE stream like the browser does (fetch + Bearer) and lets a test wait for an event type. */
async function openStream(token) {
  const ctrl = new AbortController();
  const res = await fetch(`${API}/notifications/stream`, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: ctrl.signal });
  if (res.status !== 200) return { status: res.status, close: () => ctrl.abort() };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  const queue = [];
  const next = async (type, ms = 5000) => {
    const deadline = Date.now() + ms;
    for (;;) {
      const i = queue.findIndex((e) => e.type === type);
      if (i >= 0) return queue.splice(i, 1)[0];
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`no "${type}" event within ${ms}ms`);
      const r = await Promise.race([reader.read(), new Promise((ok) => setTimeout(() => ok({ timeout: true }), left))]);
      if (r.timeout) continue;
      if (r.done) throw new Error('stream closed');
      buf += r.value;
      let cut;
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        const frame = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        const ev = { type: 'message', data: null };
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) ev.type = line.slice(6).trim();
          if (line.startsWith('data:')) ev.data = JSON.parse(line.slice(5));
        }
        queue.push(ev);
      }
    }
  };
  return { status: 200, next, close: () => ctrl.abort() };
}
const inbox = async (token, q = '') => expect(200, 'GET', `/notifications?limit=100${q}`, token);

await test('stream requires a token -> 401', async () => assert.equal((await openStream()).status, 401));
let liveOrder;
await test('seller gets "new order" pushed live the moment the buyer orders', async () => {
  const s = await openStream(sellerTok);
  await s.next('ready');
  liveOrder = await expect(201, 'POST', '/orders', buyerTok, { productId: product.id, quantity: 1 });
  const { data } = await s.next('notification');
  s.close();
  assert.equal(data.type, 'ORDER_PLACED');
  assert.equal(data.title, `New order #${liveOrder.id.slice(0, 8).toUpperCase()}`);
  assert.equal(data.link, `/orders?open=${liveOrder.id}`);
  assert.match(data.body, /^New Buyer ordered 1 × Widget/);
});
await test('buyer gets status updates live; the seller is not notified of their own action', async () => {
  const b = await openStream(buyerTok);
  await b.next('ready');
  await expect(200, 'PATCH', `/orders/${liveOrder.id}/status`, sellerTok, { status: 'CONFIRMED' });
  const { data } = await b.next('notification');
  b.close();
  assert.deepEqual([data.type, data.title], ['ORDER_STATUS', `Order #${liveOrder.id.slice(0, 8).toUpperCase()} is confirmed`]);
  const sellerSide = (await inbox(sellerTok)).items.filter((n) => n.link === `/orders?open=${liveOrder.id}`);
  assert.deepEqual(sellerSide.map((n) => n.type), ['ORDER_PLACED']);
});
await test('seller hears about payments and buyer cancellations', async () => {
  const pending = await expect(201, 'POST', '/orders', buyerTok, { productId: product.id, quantity: 1 });
  const pay = await expect(200, 'POST', `/payments/${pending.id}/initiate`, buyerTok);
  await expect(200, 'POST', '/payments/simulate', buyerTok, { txnid: pay.txnid, success: true });
  await expect(200, 'PATCH', `/orders/${pending.id}/status`, buyerTok, { status: 'CANCELLED' });
  const types = (await inbox(sellerTok)).items.filter((n) => n.link === `/orders?open=${pending.id}`).map((n) => n.type);
  assert.deepEqual(types.sort(), ['ORDER_CANCELLED', 'ORDER_PLACED', 'PAYMENT_RECEIVED']);
  const buyerSide = (await inbox(buyerTok)).items.filter((n) => n.link === `/orders?open=${pending.id}`);
  assert.equal(buyerSide.length, 0, 'buyer did all of it, so the buyer gets nothing');
});
await test('unread count, mark one read, mark all read', async () => {
  const before = await inbox(sellerTok);
  assert.ok(before.unread >= 4);
  const first = before.items[0];
  assert.ok((await expect(200, 'PATCH', `/notifications/${first.id}/read`, sellerTok)).readAt);
  assert.equal((await inbox(sellerTok)).unread, before.unread - 1);
  assert.equal((await expect(200, 'POST', '/notifications/read-all', sellerTok)).marked, before.unread - 1);
  const after = await inbox(sellerTok, '&unread=true');
  assert.deepEqual([after.unread, after.items.length], [0, 0]);
});
await test("can't read or mark someone else's notification -> 404", async () => {
  const theirs = (await inbox(sellerTok)).items[0];
  await expect(404, 'PATCH', `/notifications/${theirs.id}/read`, buyerTok);
  assert.ok((await inbox(buyerTok)).items.every((n) => n.id !== theirs.id));
});
await test('reading notifications is kept out of the activity log', async () => {
  const rows = (await expect(200, 'GET', '/activity?limit=100', admin)).items;
  assert.ok(rows.every((r) => !r.action.startsWith('notifications.')));
});

console.log('Cart checkout (one order per seller, paid separately)');
const sellerB = await expect(201, 'POST', '/sellers', owner, { name: 'Cart Seller', email: `cartseller${stamp}@co.com`, password: PW });
const gadget = await expect(201, 'POST', '/products', owner, { name: 'Gadget', category: 'Tools', price: 100, stock: 5, sellerId: sellerB.id });
const stockOf = async (id) => (await expect(200, 'GET', `/products/${id}`, owner)).stock;
let cart;
await test('cart with 2 sellers -> 2 orders, each with its own items, total and pending payment', async () => {
  const widgetStock = await stockOf(product.id);
  const res = await expect(201, 'POST', '/orders/checkout', buyerTok, { items: [{ productId: product.id, quantity: 2 }, { productId: gadget.id, quantity: 3 }] });
  cart = res.orders;
  assert.equal(cart.length, 2);
  const w = cart.find((o) => o.sellerId === seller.id);
  const g = cart.find((o) => o.sellerId === sellerB.id);
  assert.deepEqual([Number(w.totalAmount), w.items.length, w.items[0].quantity, w.payment.status], [600, 1, 2, 'PENDING']);
  assert.deepEqual([Number(g.totalAmount), g.items[0].product.name, Number(g.items[0].subtotal), g.payment.status], [300, 'Gadget', 300, 'PENDING']);
  assert.notEqual(w.payment.id, g.payment.id);
  assert.deepEqual([await stockOf(product.id), await stockOf(gadget.id)], [widgetStock - 2, 2]);
});
await test('one item short on stock -> 400 naming it, and NOTHING is reserved (all-or-nothing)', async () => {
  const widgetStock = await stockOf(product.id);
  const r = await call('POST', '/orders/checkout', buyerTok, { items: [{ productId: product.id, quantity: 1 }, { productId: gadget.id, quantity: 99 }] });
  assert.equal(r.status, 400);
  assert.match(r.body.message, /Only 2 of "Gadget" in stock/);
  assert.deepEqual([await stockOf(product.id), await stockOf(gadget.id)], [widgetStock, 2]);
});
await test('cart validation: empty, duplicate product, foreign product, wrong role', async () => {
  await expect(400, 'POST', '/orders/checkout', buyerTok, { items: [] });
  await expect(400, 'POST', '/orders/checkout', buyerTok, { items: [{ productId: gadget.id, quantity: 1 }, { productId: gadget.id, quantity: 1 }] });
  await expect(404, 'POST', '/orders/checkout', arjun, { items: [{ productId: gadget.id, quantity: 1 }] });
  await expect(403, 'POST', '/orders/checkout', sellerTok, { items: [{ productId: gadget.id, quantity: 1 }] });
});
await test('pay per seller: paying one order leaves the other pending', async () => {
  const [first, second] = cart;
  const pay = await expect(200, 'POST', `/payments/${first.id}/initiate`, buyerTok);
  await expect(200, 'POST', '/payments/simulate', buyerTok, { txnid: pay.txnid, success: true });
  assert.equal((await expect(200, 'GET', `/orders/${first.id}`, buyerTok)).payment.status, 'PAID');
  assert.equal((await expect(200, 'GET', `/orders/${second.id}`, buyerTok)).payment.status, 'PENDING');
});
await test('each seller is notified about their own order only', async () => {
  const mine = (await inbox(sellerTok)).items.filter((n) => cart.some((o) => n.link === `/orders?open=${o.id}`) && n.type === 'ORDER_PLACED');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].link, `/orders?open=${cart.find((o) => o.sellerId === seller.id).id}`);
});
await test('checkout shows up in the activity log as one entry', async () => {
  const rows = (await expect(200, 'GET', `/activity?limit=100&area=orders&enterpriseId=${ent.id}`, admin)).items;
  assert.ok(rows.some((r) => r.action === 'orders.checkout' && r.summary.startsWith('Checked out a cart: 2 orders')));
});
await test('cleanup: cancel the cart orders (stock and payment restored)', async () => {
  for (const o of cart) await expect(200, 'PATCH', `/orders/${o.id}/status`, owner, { status: 'CANCELLED' }); // enterprise can manage both sellers' orders
  assert.equal(await stockOf(gadget.id), 5);
});

console.log('Low-stock alerts + restock');
const lamp = await expect(201, 'POST', '/products', sellerTok, { name: 'Lamp', category: 'Tools', price: 10, stock: 7, lowStockThreshold: 5 });
const lampAlerts = async () => (await inbox(sellerTok)).items.filter((n) => n.type === 'LOW_STOCK' && n.title.endsWith('Lamp'));
await test('threshold is saved and validated', async () => {
  assert.equal(lamp.lowStockThreshold, 5);
  await expect(400, 'POST', '/products', sellerTok, { name: 'Bad', category: 'Tools', price: 1, stock: 1, lowStockThreshold: -1 });
});
await test('crossing the level alerts the seller once (not on every sale while low)', async () => {
  await expect(201, 'POST', '/orders', buyerTok, { productId: lamp.id, quantity: 1 }); // 7 -> 6: above level
  assert.equal((await lampAlerts()).length, 0);
  await expect(201, 'POST', '/orders', buyerTok, { productId: lamp.id, quantity: 1 }); // 6 -> 5: crosses
  const [low] = await lampAlerts();
  assert.deepEqual([low.title, low.body, low.link], ['Low stock: Lamp', 'Only 5 left (your alert level is 5).', '/products?lowStock=true']);
  await expect(201, 'POST', '/orders', buyerTok, { productId: lamp.id, quantity: 1 }); // 5 -> 4: still low, no repeat
  assert.equal((await lampAlerts()).length, 1);
});
await test('selling out sends a separate "Out of stock" alert', async () => {
  await expect(201, 'POST', '/orders/checkout', buyerTok, { items: [{ productId: lamp.id, quantity: 4 }] }); // 4 -> 0
  const titles = (await lampAlerts()).map((n) => n.title);
  assert.deepEqual(titles, ['Out of stock: Lamp', 'Low stock: Lamp']);
});
await test('?lowStock=true lists only products at or below their own level', async () => {
  const low = await list('/products?lowStock=true', sellerTok);
  assert.ok(low.some((p) => p.id === lamp.id));
  assert.ok(low.every((p) => p.stock <= p.lowStockThreshold));
});
await test('dashboard shows a Low stock card and the items', async () => {
  const d = await expect(200, 'GET', '/dashboard', sellerTok);
  const card = d.cards.find((c) => c.label === 'Low stock');
  assert.ok(card.value >= 1 && card.alert === true);
  assert.equal(d.lowStock[0].name, 'Lamp');
  assert.equal(d.lowStock[0].stock, 0);
});
await test('restock adds atomically and is audited; wrong role/tenant/amount rejected', async () => {
  const r = await expect(200, 'PATCH', `/products/${lamp.id}/restock`, sellerTok, { add: 12 });
  assert.equal(r.stock, 12);
  await expect(403, 'PATCH', `/products/${lamp.id}/restock`, buyerTok, { add: 1 });
  await expect(404, 'PATCH', `/products/${lamp.id}/restock`, acme, { add: 1 });
  await expect(400, 'PATCH', `/products/${lamp.id}/restock`, sellerTok, { add: 0 });
  const rows = (await expect(200, 'GET', `/activity?limit=100&area=products&enterpriseId=${ent.id}`, admin)).items;
  assert.ok(rows.some((x) => x.summary === 'Restocked product “Lamp” (+12, now 12)'));
});
await test('an enterprise lowering stock below the level alerts the seller', async () => {
  await expect(200, 'PATCH', `/products/${lamp.id}`, owner, { stock: 3 });
  const [latest] = await lampAlerts();
  assert.equal(latest.body, 'Only 3 left (your alert level is 5).');
});

console.log('Invoices');
const INV = /^INV-\d{4}-\d{6}$/;
await test('a paid order gets an invoice number; unpaid / failed-only orders do not', async () => {
  const paid = await expect(200, 'GET', `/orders/${order.id}`, buyerTok);
  assert.match(paid.payment.invoiceNumber, INV);
  assert.equal((await expect(200, 'GET', `/orders/${liveOrder.id}`, buyerTok)).payment.invoiceNumber, null);
  assert.ok(paid.events.some((e) => e.type === 'PAYMENT_PAID' && e.note.endsWith(paid.payment.invoiceNumber)));
});
await test('invoice: buyer and seller can open it; it carries lines, totals, parties', async () => {
  const inv = await expect(200, 'GET', `/orders/${order.id}/invoice`, buyerTok);
  assert.match(inv.invoiceNumber, INV);
  assert.deepEqual([inv.status, inv.buyer.name, inv.seller.name, inv.enterprise.name, Number(inv.total)], ['PAID', 'New Buyer', 'New Seller', 'Test Co', 900]);
  assert.deepEqual(inv.lines.map((l) => [l.product, l.quantity, Number(l.unitPrice), Number(l.amount)]), [['Widget', 3, 300, 900]]);
  assert.ok(inv.issuedAt);
  assert.equal((await expect(200, 'GET', `/orders/${order.id}/invoice`, sellerTok)).invoiceNumber, inv.invoiceNumber);
  assert.equal((await expect(200, 'GET', `/orders/${order.id}/invoice`, owner)).invoiceNumber, inv.invoiceNumber);
});
await test('unpaid order -> 409; outsiders -> 404', async () => {
  await expect(409, 'GET', `/orders/${liveOrder.id}/invoice`, buyerTok);
  await expect(404, 'GET', `/orders/${order.id}/invoice`, acme);
  await expect(404, 'GET', `/orders/${order.id}/invoice`, arjun);
});
await test('numbers are unique and increase; a refunded order keeps its invoice, marked REFUNDED', async () => {
  const a = await expect(201, 'POST', '/orders', buyerTok, { productId: gadget.id, quantity: 1 });
  const b = await expect(201, 'POST', '/orders', buyerTok, { productId: gadget.id, quantity: 1 });
  for (const o of [a, b]) {
    const t = await expect(200, 'POST', `/payments/${o.id}/initiate`, buyerTok);
    await expect(200, 'POST', '/payments/simulate', buyerTok, { txnid: t.txnid, success: true });
  }
  const na = (await expect(200, 'GET', `/orders/${a.id}/invoice`, buyerTok)).invoiceNumber;
  const nb = (await expect(200, 'GET', `/orders/${b.id}/invoice`, buyerTok)).invoiceNumber;
  assert.ok(nb > na, `${nb} should come after ${na}`);
  await expect(200, 'PATCH', `/orders/${a.id}/status`, owner, { status: 'CANCELLED' });
  const refunded = await expect(200, 'GET', `/orders/${a.id}/invoice`, buyerTok);
  assert.deepEqual([refunded.invoiceNumber, refunded.status], [na, 'REFUNDED']);
  await expect(200, 'PATCH', `/orders/${b.id}/status`, owner, { status: 'CANCELLED' }); // tidy up stock
});

console.log('Returns and refunds');
await test('only completed orders, only their buyer, with a real reason', async () => {
  await expect(400, 'POST', `/orders/${liveOrder.id}/return`, buyerTok, { reason: 'Changed my mind about it' }); // still CONFIRMED
  await expect(400, 'POST', `/orders/${order.id}/return`, buyerTok, { reason: 'short' });
  await expect(403, 'POST', `/orders/${order.id}/return`, sellerTok, { reason: 'Sellers cannot ask for this' });
  await expect(404, 'POST', `/orders/${order.id}/return`, arjun, { reason: 'Not my order but trying anyway' });
});
let widgetBefore, salesBefore;
await test('buyer requests a return: window shown, seller notified and sees it in the queue; duplicate -> 409', async () => {
  const d = await expect(200, 'GET', `/orders/${order.id}`, buyerTok);
  assert.ok(new Date(d.returnWindowEndsAt) > new Date());
  widgetBefore = await stockOf(product.id);
  salesBefore = (await expect(200, 'GET', '/finance/summary', owner)).totalSales;
  const r = await expect(201, 'POST', `/orders/${order.id}/return`, buyerTok, { reason: 'Arrived scratched on one side' });
  assert.deepEqual([r.returnRequest.status, r.returnRequest.reason], ['REQUESTED', 'Arrived scratched on one side']);
  await expect(409, 'POST', `/orders/${order.id}/return`, buyerTok, { reason: 'Asking a second time here' });
  const n = (await inbox(sellerTok)).items.find((x) => x.type === 'RETURN_REQUESTED' && x.link === `/orders?open=${order.id}`);
  assert.match(n.body, /Arrived scratched/);
  assert.ok((await list('/orders?returns=REQUESTED', sellerTok)).some((o) => o.id === order.id));
  assert.ok((await expect(200, 'GET', '/dashboard', sellerTok)).cards.find((c) => c.label === 'Returns to review').value >= 1);
});
await test('buyer cannot decide; rejecting needs a reason', async () => {
  await expect(403, 'PATCH', `/orders/${order.id}/return`, buyerTok, { decision: 'APPROVE' });
  await expect(400, 'PATCH', `/orders/${order.id}/return`, sellerTok, { decision: 'REJECT' });
  await expect(400, 'PATCH', `/orders/${order.id}/return`, sellerTok, { decision: 'MAYBE' });
});
await test('approve: order RETURNED, payment REFUNDED, stock back, full history, buyer told; 2nd decision -> 409', async () => {
  const r = await expect(200, 'PATCH', `/orders/${order.id}/return`, sellerTok, { decision: 'APPROVE', note: 'Sorry about that' });
  assert.deepEqual([r.status, r.payment.status, r.returnRequest.status], ['RETURNED', 'REFUNDED', 'APPROVED']);
  assert.equal(await stockOf(product.id), widgetBefore + 3);
  assert.deepEqual(r.events.slice(-4).map(step), [
    'RETURN_REQUESTED:::BUYER', 'RETURN_APPROVED:::SELLER', 'PAYMENT_REFUNDED:::SELLER', 'STATUS_CHANGED:COMPLETED:RETURNED:SELLER',
  ]);
  const told = (await inbox(buyerTok)).items.find((x) => x.type === 'RETURN_RESOLVED' && x.link === `/orders?open=${order.id}`);
  assert.equal(told.title, `Return approved #${order.id.slice(0, 8).toUpperCase()}`);
  assert.match(told.body, /refund of ₹900 has been issued\. Note: Sorry about that/);
  await expect(409, 'PATCH', `/orders/${order.id}/return`, owner, { decision: 'APPROVE' });
  assert.equal((await expect(200, 'GET', `/orders/${order.id}/invoice`, buyerTok)).status, 'REFUNDED');
});
await test('a returned order no longer counts as a sale', async () => {
  assert.equal((await expect(200, 'GET', '/finance/summary', owner)).totalSales, salesBefore - 900);
});
await test('reject: order stays completed and paid, buyer sees the reason, cannot ask again', async () => {
  const g = await expect(201, 'POST', '/orders', buyerTok, { productId: gadget.id, quantity: 1 });
  const t = await expect(200, 'POST', `/payments/${g.id}/initiate`, buyerTok);
  await expect(200, 'POST', '/payments/simulate', buyerTok, { txnid: t.txnid, success: true });
  for (const status of ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED']) await expect(200, 'PATCH', `/orders/${g.id}/status`, owner, { status });
  await expect(201, 'POST', `/orders/${g.id}/return`, buyerTok, { reason: 'Does not fit my needs at all' });
  const r = await expect(200, 'PATCH', `/orders/${g.id}/return`, owner, { decision: 'REJECT', note: 'Opened and used; outside our policy' });
  assert.deepEqual([r.status, r.payment.status, r.returnRequest.status, r.returnRequest.resolutionNote], ['COMPLETED', 'PAID', 'REJECTED', 'Opened and used; outside our policy']);
  const told = (await inbox(buyerTok)).items.find((x) => x.type === 'RETURN_RESOLVED' && x.link === `/orders?open=${g.id}`);
  assert.equal(told.body, 'Reason: Opened and used; outside our policy');
  await expect(409, 'POST', `/orders/${g.id}/return`, buyerTok, { reason: 'Trying again after rejection' });
});
await test('return decisions are in the activity log', async () => {
  const rows = (await expect(200, 'GET', `/activity?limit=100&area=orders&enterpriseId=${ent.id}`, admin)).items;
  assert.ok(rows.some((x) => x.action === 'orders.requestReturn'));
  assert.ok(rows.some((x) => x.summary.startsWith('Approved the return of order #')));
  assert.ok(rows.some((x) => x.summary.startsWith('Rejected the return of order #')));
});

console.log('Product reviews');
const reviewed = await expect(201, 'POST', '/orders', buyerTok, { productId: gadget.id, quantity: 1 });
for (const status of ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED']) await expect(200, 'PATCH', `/orders/${reviewed.id}/status`, owner, { status });
const itemOf = async (o) => (await expect(200, 'GET', `/orders/${o.id}`, buyerTok)).items[0];
let review;
await test('only items of completed orders can be reviewed (not pending, not returned)', async () => {
  await expect(400, 'POST', '/reviews', buyerTok, { orderItemId: (await itemOf(liveOrder)).id, rating: 5 });
  await expect(400, 'POST', '/reviews', buyerTok, { orderItemId: (await itemOf(order)).id, rating: 5 }); // returned in the previous section
});
await test('buyer reviews a completed item; seller is notified; duplicate -> 409', async () => {
  const item = await itemOf(reviewed);
  assert.equal(item.review, null);
  review = await expect(201, 'POST', '/reviews', buyerTok, { orderItemId: item.id, rating: 4, comment: '  Solid and well packed.  ' });
  assert.deepEqual([review.rating, review.comment, review.product.name], [4, 'Solid and well packed.', 'Gadget']);
  assert.equal((await itemOf(reviewed)).review.rating, 4);
  await expect(409, 'POST', '/reviews', buyerTok, { orderItemId: item.id, rating: 5 });
  // Gadget belongs to the Cart Seller, so that seller (not the enterprise owner) is notified.
  const sellerBTok = await login(`cartseller${stamp}@co.com`);
  const n = (await inbox(sellerBTok)).items.find((x) => x.type === 'REVIEW_RECEIVED');
  assert.deepEqual([n.title, n.body, n.link], ['New ★★★★ review: Gadget', '“Solid and well packed.” — New B.', `/products?reviews=${gadget.id}`]);
});
await test('rating must be 1-5; only buyers; not someone else\'s item', async () => {
  const item = await itemOf(liveOrder);
  for (const rating of [0, 6, 2.5]) await expect(400, 'POST', '/reviews', buyerTok, { orderItemId: item.id, rating });
  await expect(403, 'POST', '/reviews', sellerTok, { orderItemId: item.id, rating: 5 });
  await expect(404, 'POST', '/reviews', arjun, { orderItemId: item.id, rating: 5 });
});
await test('product shows its average and count; reviews list has a short public name and breakdown', async () => {
  const p = (await list('/products?search=Gadget', buyerTok)).find((x) => x.id === gadget.id);
  assert.deepEqual([p.ratingAvg, p.ratingCount], [4, 1]);
  const r = await expect(200, 'GET', `/products/${gadget.id}/reviews`, buyerTok);
  assert.deepEqual([r.average, r.total, r.counts[4], r.counts[5], r.items[0].author, r.items[0].comment], [4, 1, 1, 0, 'New B.', 'Solid and well packed.']);
  await expect(404, 'GET', `/products/${gadget.id}/reviews`, arjun); // other enterprise can't see the product
});
await test('buyer can edit their own review; others cannot (404)', async () => {
  assert.equal((await expect(200, 'PATCH', `/reviews/${review.id}`, buyerTok, { rating: 5 })).rating, 5);
  assert.equal((await expect(200, 'GET', `/products/${gadget.id}`, owner)).ratingAvg, 5);
  await expect(404, 'PATCH', `/reviews/${review.id}`, arjun, { rating: 1 });
  await expect(400, 'PATCH', `/reviews/${review.id}`, buyerTok, { rating: 9 });
});
await test('reviews are in the activity log', async () => {
  const rows = (await expect(200, 'GET', `/activity?limit=100&area=reviews&enterpriseId=${ent.id}`, admin)).items;
  assert.ok(rows.some((x) => x.summary === 'Reviewed product “Gadget” (4★)'));
  assert.ok(rows.some((x) => x.summary === 'Updated the review of product “Gadget” (5★)'));
});

console.log('Enterprise self sign-up + approval');
const signup = (n) => ({
  name: `Signup Co ${n}`, email: `signup${n}${stamp}@co.com`, phone: '999', address: 'Somewhere',
  adminName: `Signup Owner ${n}`, adminEmail: `signupowner${n}${stamp}@co.com`, adminPassword: PW,
});
let pendingCo;
await test('public sign-up (no token) creates a PENDING enterprise', async () => {
  pendingCo = await expect(201, 'POST', '/auth/register-enterprise', null, signup(1));
  cleanup.enterpriseIds.push(pendingCo.id);
  assert.deepEqual([pendingCo.name, pendingCo.status], [`Signup Co 1`, 'PENDING']);
  await expect(409, 'POST', '/auth/register-enterprise', null, signup(1)); // same emails
  await expect(400, 'POST', '/auth/register-enterprise', null, { ...signup(9), adminPassword: '123' });
  await expect(400, 'POST', '/auth/register-enterprise', null, { ...signup(9), status: 'ACTIVE' }); // can't self-approve
});
await test('Super Admins see it in the queue, get a notification, and it is in the activity log', async () => {
  const queue = (await expect(200, 'GET', '/enterprises?status=PENDING&limit=100', admin)).items;
  assert.ok(queue.some((e) => e.id === pendingCo.id));
  const n = (await inbox(admin)).items.find((x) => x.type === 'ENTERPRISE_SIGNUP' && x.title === 'New sign-up: Signup Co 1');
  assert.equal(n.link, '/enterprises?status=PENDING');
  const rows = (await expect(200, 'GET', `/activity?limit=20&area=enterprises&enterpriseId=${pendingCo.id}`, admin)).items;
  assert.ok(rows.some((r) => r.action === 'enterprises.register'));
  assert.ok((await expect(200, 'GET', '/dashboard', admin)).cards.find((c) => c.label === 'Sign-ups to approve').value >= 1);
});
await test('the applicant cannot sign in while pending (403 with a clear message)', async () => {
  const r = await call('POST', '/auth/login', null, { email: `signupowner1${stamp}@co.com`, password: PW });
  assert.equal(r.status, 403);
  assert.match(r.body.message, /Signup Co 1 is waiting for approval/);
  // wrong password still says nothing about the enterprise
  const wrong = await call('POST', '/auth/login', null, { email: `signupowner1${stamp}@co.com`, password: 'wrong-pass' });
  assert.deepEqual([wrong.status, wrong.body.message], [401, 'Invalid email or password']);
});
await test('only Super Admin approves; status cannot be forced via edit; approve -> ACTIVE and login works; twice -> 409', async () => {
  await expect(403, 'POST', `/enterprises/${pendingCo.id}/approve`, owner);
  await expect(400, 'PATCH', `/enterprises/${pendingCo.id}`, admin, { status: 'ACTIVE' });
  assert.equal((await expect(200, 'POST', `/enterprises/${pendingCo.id}/approve`, admin)).status, 'ACTIVE');
  assert.ok(await login(`signupowner1${stamp}@co.com`));
  await expect(409, 'POST', `/enterprises/${pendingCo.id}/approve`, admin);
});
await test('reject needs a reason; the applicant then sees it at sign-in', async () => {
  const other = await expect(201, 'POST', '/auth/register-enterprise', null, signup(2));
  cleanup.enterpriseIds.push(other.id);
  await expect(400, 'POST', `/enterprises/${other.id}/reject`, admin, {});
  const r = await expect(200, 'POST', `/enterprises/${other.id}/reject`, admin, { reason: 'Could not verify the business email' });
  assert.deepEqual([r.status, r.rejectionReason], ['REJECTED', 'Could not verify the business email']);
  const l = await call('POST', '/auth/login', null, { email: `signupowner2${stamp}@co.com`, password: PW });
  assert.equal(l.status, 403);
  assert.match(l.body.message, /registration was not approved: Could not verify the business email/);
  const rows = (await expect(200, 'GET', `/activity?limit=20&area=enterprises&enterpriseId=${other.id}`, admin)).items;
  assert.ok(rows.some((x) => x.summary === 'Rejected enterprise “Signup Co 2”'));
});
await test('cleanup: remove the sign-up test enterprises', async () => {
  for (const id of [pendingCo.id, cleanup.enterpriseIds.at(-1)]) await expect(200, 'DELETE', `/enterprises/${id}`, admin);
});

console.log('Analytics');
await test('enterprise charts add up to exactly the Finance totals', async () => {
  const a = await expect(200, 'GET', '/analytics?tz=Asia/Kolkata', owner);
  const f = await expect(200, 'GET', '/finance/summary', owner);
  assert.equal(a.monthly.length, 12);
  assert.equal(a.daily.length, 30);
  assert.deepEqual([a.totals.sales, a.totals.revenue, a.totals.orders], [f.totalSales, f.revenue, f.totalOrders]);
  const allOrders = (await expect(200, 'GET', '/orders?limit=1', owner)).total;
  assert.equal(a.totals.ordersLast30Days, allOrders); // every test order was placed today
});
await test('top products are ranked by sales and limited to 5', async () => {
  const { topProducts } = await expect(200, 'GET', '/analytics', owner);
  assert.ok(topProducts.length >= 1 && topProducts.length <= 5);
  assert.ok(sorted(topProducts.map((p) => p.sales), 'desc'));
});
await test('a seller only sees their own numbers (matches their Finance)', async () => {
  const a = await expect(200, 'GET', '/analytics', sellerTok);
  const f = await expect(200, 'GET', '/finance/summary', sellerTok);
  assert.deepEqual([a.totals.sales, a.totals.revenue], [f.totalSales, f.revenue]);
  assert.ok(a.topProducts.every((p) => p.name !== 'Gadget')); // Gadget belongs to another seller
});
await test('buyers cannot see analytics; unknown time zones are rejected', async () => {
  await expect(403, 'GET', '/analytics', buyerTok);
  await expect(400, 'GET', '/analytics?tz=Mars/Olympus', owner);
  await expect(400, 'GET', '/analytics?tz=UTC%27;DROP%20TABLE', owner);
});

console.log('Data isolation');
await test('other enterprise cannot read product/order/buyer/seller -> 404', async () => {
  await expect(404, 'GET', `/products/${product.id}`, acme);
  await expect(404, 'GET', `/orders/${order.id}`, acme);
  await expect(404, 'GET', `/buyers/${buyer.id}`, acme);
  await expect(404, 'GET', `/sellers/${seller.id}`, acme);
  await expect(404, 'GET', `/crm/customers/${buyer.id}`, acme);
  await expect(404, 'GET', `/enterprises/${ent.id}`, acme);
});
await test('other enterprise cannot edit/delete product -> 404', async () => {
  await expect(404, 'PATCH', `/products/${product.id}`, acme, { price: 1 });
  await expect(404, 'DELETE', `/products/${product.id}`, acme);
});
await test('enterprise lists only its own data', async () => {
  const prods = await list('/products', acme);
  assert.ok(prods.every((p) => p.enterpriseId === prods[0].enterpriseId && p.enterpriseId !== ent.id));
  assert.ok((await list('/orders', acme)).every((o) => o.enterprise.name === 'Acme Retail'));
});
await test('enterprise cannot create product for a foreign seller -> 400', () =>
  expect(400, 'POST', '/products', acme, { name: 'Hack', category: 'X', price: 1, stock: 1, sellerId: seller.id }));
// Same-enterprise isolation: a second seller/buyer created by the test (seed has only one per role).
await expect(201, 'POST', '/sellers', owner, { name: 'Second Seller', email: `seller2${stamp}@co.com`, password: PW });
await expect(201, 'POST', '/buyers', owner, { name: 'Second Buyer', email: `buyer2${stamp}@co.com`, password: PW });
const seller2 = await login(`seller2${stamp}@co.com`);
const buyer2 = await login(`buyer2${stamp}@co.com`);
await test("seller cannot edit another seller's product -> 404", () => expect(404, 'PATCH', `/products/${product.id}`, seller2, { price: 1 }));
await test("seller cannot see another seller's orders", async () => {
  assert.equal((await list('/orders', seller2)).length, 0);
  await expect(404, 'GET', `/orders/${order.id}`, seller2);
});
await test("buyer cannot see another buyer's order -> 404", async () => {
  await expect(404, 'GET', `/orders/${order.id}`, buyer2);
  await expect(404, 'POST', `/payments/${o2.id}/initiate`, buyer2);
});
await test('seed seller/buyer cannot reach another tenant', async () => {
  await expect(404, 'PATCH', `/products/${product.id}`, ravi, { price: 1 });
  await expect(404, 'GET', `/orders/${order.id}`, arjun);
});
await test("buyer cannot order another enterprise's product -> 404", () => expect(404, 'POST', '/orders', arjun, { productId: product.id, quantity: 1 }));
await test('seller sees only relevant buyers', async () => {
  const buyers = await list('/buyers', sellerTok);
  assert.deepEqual(buyers.map((b) => b.id), [buyer.id]);
});

console.log('Activity log (Super Admin)');
const activity = async (query = '') => (await expect(200, 'GET', `/activity?limit=100${query}`, admin)).items;
await test('only Super Admin can read it', async () => {
  await expect(403, 'GET', '/activity', owner);
  await expect(403, 'GET', '/activity', buyerTok);
  await expect(401, 'GET', '/activity');
});
await test("this run's workflow was recorded, with actor + enterprise", async () => {
  const rows = await activity(`&enterpriseId=${ent.id}`);
  const actions = new Set(rows.map((r) => r.action));
  for (const a of ['enterprises.create', 'sellers.create', 'buyers.create', 'products.create', 'orders.create', 'orders.updateStatus', 'finance.simulate', 'crm.addNote']) {
    assert.ok(actions.has(a), `missing ${a}`);
  }
  const created = rows.find((r) => r.action === 'products.create' && r.summary.includes('Widget'));
  assert.deepEqual([created.actorRole, created.summary, created.enterpriseName], ['SELLER', 'Created product “Widget”', 'Test Co']);
  assert.ok(rows.some((r) => r.summary.match(/^Changed order #[0-9A-F]{8} status to SHIPPED$/)));
  assert.ok(rows.some((r) => r.summary === 'Added a note to customer “New Buyer”'));
  assert.ok(rows.some((r) => r.summary.match(/^Payment failed for order/)) && rows.some((r) => r.summary.match(/^Payment succeeded for order/)));
});
await test('logins, failed logins and logouts are recorded', async () => {
  const failed = await activity(`&area=auth&search=${encodeURIComponent(bruteEmail)}`);
  assert.ok(failed.length >= 5 && failed.every((r) => r.action === 'auth.login_failed' && r.actorId === null));
  const owners = await activity(`&area=auth&search=owner@acme.com`);
  assert.ok(owners.some((r) => r.action === 'auth.login'));
  assert.ok(owners.some((r) => r.action === 'auth.logout'));
});
await test('replayed refresh token shows up as a revoked session', async () => {
  assert.ok((await activity('&area=auth&search=possible token theft')).length >= 1);
});
await test('never stores passwords or request bodies', async () => {
  assert.ok(!JSON.stringify(await activity()).includes(PW));
});
await test('filters: area, date range, bad input', async () => {
  assert.ok((await activity('&area=orders')).every((r) => r.action.startsWith('orders.')));
  assert.equal((await activity(`&from=${new Date(Date.now() + 86_400_000).toISOString()}`)).length, 0);
  await expect(400, 'GET', '/activity?area=nope', admin);
  await expect(400, 'GET', '/activity?from=yesterday', admin);
});

console.log('Delete rules + account status');
await test('product with orders cannot be deleted -> 409', () => expect(409, 'DELETE', `/products/${product.id}`, sellerTok));
await test('product without orders can be deleted', async () => {
  const p = await expect(201, 'POST', '/products', owner, { name: 'Temp', category: 'Tools', price: 1, stock: 1, sellerId: seller.id });
  await expect(200, 'DELETE', `/products/${p.id}`, owner);
});
await test('deactivated enterprise loses access immediately -> 401', async () => {
  await expect(200, 'PATCH', `/enterprises/${ent.id}`, admin, { status: 'INACTIVE' });
  await expect(401, 'GET', '/dashboard', owner);
  await expect(401, 'POST', '/auth/login', null, { email: `buyer${stamp}@co.com`, password: PW });
});
await test('super admin deletes enterprise (cascade)', async () => {
  await expect(200, 'DELETE', `/enterprises/${ent.id}`, admin);
  await expect(404, 'GET', `/enterprises/${ent.id}`, admin);
});
await test('activity survives the enterprise being deleted (names kept as snapshot)', async () => {
  const rows = await activity(`&enterpriseId=${ent.id}`);
  assert.ok(rows.some((r) => r.action === 'enterprises.remove' && r.summary === 'Deleted enterprise “Test Co”'));
  assert.ok(rows.length > 10 && rows.every((r) => r.enterpriseName === 'Test Co'));
});

console.log(`\nAll ${passed} tests passed.`);
}

try {
  await run();
} finally {
  // On success the suite already deleted it (this gets a harmless 404); after a failure it is still there.
  for (const id of cleanup.adminToken ? cleanup.enterpriseIds : []) {
    const r = await call('DELETE', `/enterprises/${id}`, cleanup.adminToken);
    if (r.status === 200) console.log(`Cleanup: removed test enterprise ${id} left by a failed run.`);
    else if (r.status !== 404) console.log(`Cleanup could not remove test enterprise ${id} (HTTP ${r.status}).`);
  }
}
