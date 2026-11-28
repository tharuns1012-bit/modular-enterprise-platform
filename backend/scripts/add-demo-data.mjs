// Adds a realistic batch of demo data THROUGH THE API (business rules, order history, notifications
// and the activity log all apply). Additive only: it never updates or deletes existing records.
// Safe to re-run: it stops if the data was already added.
//
//   npm run start:dev   (API running)      then      npm run db:demo
//
// Everyone it creates uses the password: password@123
const API = process.env.API_URL ?? 'http://127.0.0.1:4000/api';
const PW = 'password@123';

async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const login = async (email) => (await call('POST', '/auth/login', null, { email, password: PW })).accessToken;
const step = (msg) => console.log(`- ${msg}`);

// ---------------------------------------------------------------------------- the data
const SUPER_ADMINS = [
  ['Anita Verma', 'anita@platform.com'], ['Rahul Gupta', 'rahul@platform.com'], ['Divya Menon', 'divya@platform.com'],
  ['Sameer Khan', 'sameer@platform.com'], ['Neha Joshi', 'neha@platform.com'],
];
const NEW_ENTERPRISES = [
  { name: 'Globex Foods', email: 'contact@globex.com', phone: '+91 98450 22222', address: 'Andheri East, Mumbai', admin: ['Kiran Rao', 'kiran@globex.com'] },
  { name: 'Initech Services', email: 'contact@initech.com', phone: '+91 98450 33333', address: 'Hinjewadi, Pune', admin: ['Rohan Desai', 'rohan@initech.com'] },
];
// Extra enterprise admins (2 + the 2 new enterprise owners above + 1 = 5 enterprise people)
const EXTRA_ADMINS = [['Meera Nair', 'meera@acme.com', 'Acme Retail'], ['Farhan Ali', 'farhan@acme.com', 'Acme Retail'], ['Lakshmi Iyer', 'lakshmi@globex.com', 'Globex Foods']];
const SELLERS = [
  ['Priya Sharma', 'priya@acme.com', 'Acme Retail', '+91 90000 11111'],
  ['Vikram Singh', 'vikram@acme.com', 'Acme Retail', '+91 90000 22222'],
  ['Sunita Reddy', 'sunita@acme.com', 'Acme Retail', '+91 90000 33333'],
  ['Arvind Pillai', 'arvind@globex.com', 'Globex Foods', '+91 90000 44444'],
  ['Kavya Shetty', 'kavya@initech.com', 'Initech Services', '+91 90000 55555'],
];
const BUYERS = [
  ['Sneha Iyer', 'sneha@acme.com', 'Acme Retail', 'Koramangala, Bengaluru', 'ACTIVE'],
  ['Rajesh Kumar', 'rajesh@acme.com', 'Acme Retail', 'Whitefield, Bengaluru', 'ACTIVE'],
  ['Pooja Patel', 'pooja@acme.com', 'Acme Retail', 'Indiranagar, Bengaluru', 'LEAD'],
  ['Amit Shah', 'amit@globex.com', 'Globex Foods', 'Bandra West, Mumbai', 'ACTIVE'],
  ['Nisha Bansal', 'nisha@initech.com', 'Initech Services', 'Baner, Pune', 'ACTIVE'],
];
// [seller email, name, category, price, stock, description]
const PRODUCTS = [
  ['priya@acme.com', 'Ergonomic Desk', 'Furniture', 12999, 8, 'Height-adjustable standing desk'],
  ['priya@acme.com', 'Bookshelf', 'Furniture', 5499, 12, '5-tier engineered wood bookshelf'],
  ['priya@acme.com', 'Desk Lamp', 'Furniture', 1299, 30, 'LED lamp with 3 brightness levels'],
  ['vikram@acme.com', 'USB-C Hub', 'Electronics', 1899, 40, '7-in-1 hub with HDMI and card reader'],
  ['vikram@acme.com', 'Noise-cancelling Headphones', 'Electronics', 7999, 15, 'Over-ear, 30-hour battery'],
  ['vikram@acme.com', 'HD Webcam', 'Electronics', 2999, 25, '1080p webcam with dual microphones'],
  ['sunita@acme.com', 'Notebook Pack', 'Stationery', 349, 200, 'Pack of 5 ruled A5 notebooks'],
  ['sunita@acme.com', 'Gel Pens (10)', 'Stationery', 199, 300, 'Assorted colours, 0.5 mm'],
  ['sunita@acme.com', 'Whiteboard', 'Stationery', 2499, 10, '3 x 2 ft magnetic whiteboard'],
  ['ravi@acme.com', 'Laptop Stand', 'Electronics', 1499, 35, 'Aluminium, adjustable height'],
  ['arvind@globex.com', 'Organic Coffee 1kg', 'Groceries', 1200, 50, 'Single-origin Arabica beans'],
  ['arvind@globex.com', 'Green Tea (100 bags)', 'Groceries', 450, 80, 'Darjeeling green tea'],
  ['arvind@globex.com', 'Festive Gift Hamper', 'Gifts', 2500, 20, 'Dry fruits, chocolates and tea'],
  ['kavya@initech.com', 'Website Audit', 'Services', 15000, 20, 'Performance, SEO and security review'],
  ['kavya@initech.com', 'Cloud Setup', 'Services', 25000, 10, 'AWS account and CI/CD setup'],
  ['kavya@initech.com', 'Monthly Support', 'Services', 8000, 50, 'Up to 20 hours of support per month'],
];
// Carts: buyer -> [product, qty]. Each cart becomes one order per seller.
const CARTS = [
  ['sneha@acme.com', [['Ergonomic Desk', 1], ['USB-C Hub', 2], ['Notebook Pack', 5]]],
  ['rajesh@acme.com', [['Noise-cancelling Headphones', 1], ['Laptop Stand', 1]]],
  ['pooja@acme.com', [['Desk Lamp', 2], ['Gel Pens (10)', 3]]],
  ['arjun@acme.com', [['HD Webcam', 1], ['Whiteboard', 1]]],
  ['amit@globex.com', [['Organic Coffee 1kg', 2], ['Festive Gift Hamper', 1]]],
  ['nisha@initech.com', [['Website Audit', 1]]],
  ['nisha@initech.com', [['Monthly Support', 2]]],
];
// What happens next to each buyer's order from a given seller: [buyer, seller, pay?, statuses..., ('FAIL' = one failed payment first)]
const FLOWS = [
  ['sneha@acme.com', 'priya@acme.com', true, ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED']],
  ['sneha@acme.com', 'vikram@acme.com', true, ['CONFIRMED', 'PROCESSING']],
  ['rajesh@acme.com', 'vikram@acme.com', true, ['CONFIRMED', 'PROCESSING', 'SHIPPED']],
  ['rajesh@acme.com', 'ravi@acme.com', 'FAIL', ['CONFIRMED']],
  ['pooja@acme.com', 'priya@acme.com', true, ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED']],
  ['amit@globex.com', 'arvind@globex.com', true, ['CONFIRMED', 'PROCESSING', 'SHIPPED']],
  ['nisha@initech.com', 'kavya@initech.com', true, ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED']],
];
const NOTES = [
  ['owner@acme.com', 'sneha@acme.com', 'Interested in kitting out a 10-seat office. Send a bulk quote for desks and lamps.'],
  ['meera@acme.com', 'rajesh@acme.com', 'Called about the headphones warranty: 1 year, explained the claim process.'],
  ['owner@acme.com', 'pooja@acme.com', 'New lead from the website. Cancelled pens order; follow up next week.'],
  ['kiran@globex.com', 'amit@globex.com', 'Corporate gifting enquiry for Diwali, around 50 hampers.'],
  ['rohan@initech.com', 'nisha@initech.com', 'Audit delivered. Proposed monthly support retainer.'],
];

// ---------------------------------------------------------------------------- run
const admin = await login('admin@platform.com');
const already = await call('GET', '/users?search=anita@platform.com', admin);
if (already.total > 0) {
  console.log('Demo data was already added (anita@platform.com exists). Nothing to do.');
  process.exit(0);
}

// Pre-flight: refuse to start if any email we'd create is taken, so we never stop halfway.
const wanted = [
  ...SUPER_ADMINS.map(([, e]) => e), ...NEW_ENTERPRISES.map((e) => e.admin[1]), ...EXTRA_ADMINS.map(([, e]) => e),
  ...SELLERS.map(([, e]) => e), ...BUYERS.map(([, e]) => e),
];
const taken = [];
for (const email of wanted) if ((await call('GET', `/users?search=${encodeURIComponent(email)}`, admin)).items.some((u) => u.email === email)) taken.push(email);
const entTaken = (await call('GET', '/enterprises?limit=100', admin)).items.filter((e) => NEW_ENTERPRISES.some((n) => n.email === e.email || n.name === e.name));
if (taken.length || entTaken.length) {
  console.error(`Stopped before changing anything: already exists -> ${[...taken, ...entTaken.map((e) => e.name)].join(', ')}`);
  process.exit(1);
}

console.log('People');
for (const [name, email] of SUPER_ADMINS) await call('POST', '/users', admin, { name, email, password: PW, role: 'SUPER_ADMIN' });
step(`${SUPER_ADMINS.length} super admins`);

const enterprises = Object.fromEntries((await call('GET', '/enterprises?limit=100', admin)).items.map((e) => [e.name, e.id]));
for (const e of NEW_ENTERPRISES) {
  const created = await call('POST', '/enterprises', admin, {
    name: e.name, email: e.email, phone: e.phone, address: e.address, adminName: e.admin[0], adminEmail: e.admin[1], adminPassword: PW,
  });
  enterprises[e.name] = created.id;
}
for (const [name, email, ent] of EXTRA_ADMINS) await call('POST', '/users', admin, { name, email, password: PW, role: 'ENTERPRISE', enterpriseId: enterprises[ent] });
step(`${NEW_ENTERPRISES.length} enterprises, ${NEW_ENTERPRISES.length + EXTRA_ADMINS.length} enterprise admins`);

for (const [name, email, ent, phone] of SELLERS) await call('POST', '/sellers', admin, { name, email, password: PW, phone, enterpriseId: enterprises[ent] });
for (const [name, email, ent, address, status] of BUYERS) await call('POST', '/buyers', admin, { name, email, password: PW, address, status, phone: '+91 91111 22222', enterpriseId: enterprises[ent] });
step(`${SELLERS.length} sellers, ${BUYERS.length} buyers`);

console.log('Products');
const sellerIds = Object.fromEntries((await call('GET', '/sellers?limit=100', admin)).items.map((s) => [s.user.email, s.id]));
const productIds = {};
for (const [sellerEmail, name, category, price, stock, description] of PRODUCTS) {
  productIds[name] = (await call('POST', '/products', admin, { name, category, price, stock, description, sellerId: sellerIds[sellerEmail] })).id;
}
step(`${PRODUCTS.length} products`);

console.log('Orders (one per seller per cart)');
const tokens = {};
const tokenOf = async (email) => (tokens[email] ??= await login(email));
const orders = []; // { buyer, seller, id }
for (const [buyer, items] of CARTS) {
  const res = await call('POST', '/orders/checkout', await tokenOf(buyer), { items: items.map(([p, quantity]) => ({ productId: productIds[p], quantity })) });
  for (const o of res.orders) orders.push({ buyer, sellerName: o.seller.user.name, id: o.id });
}
step(`${CARTS.length} carts -> ${orders.length} orders`);

const sellerName = Object.fromEntries([...SELLERS.map(([n, e]) => [e, n]), ['ravi@acme.com', 'Ravi Kumar']]);
for (const [buyer, seller, pay, statuses] of FLOWS) {
  const order = orders.find((o) => o.buyer === buyer && o.sellerName === sellerName[seller]);
  const bt = await tokenOf(buyer);
  if (pay === 'FAIL') {
    const t = await call('POST', `/payments/${order.id}/initiate`, bt);
    await call('POST', '/payments/simulate', bt, { txnid: t.txnid, success: false });
  }
  if (pay) {
    const t = await call('POST', `/payments/${order.id}/initiate`, bt);
    await call('POST', '/payments/simulate', bt, { txnid: t.txnid, success: true });
  }
  const st = await tokenOf(seller);
  for (const status of statuses) await call('PATCH', `/orders/${order.id}/status`, st, { status });
}
// Pooja changes her mind about the pens (buyer cancels a pending order; stock goes back)
const pens = orders.find((o) => o.buyer === 'pooja@acme.com' && o.sellerName === 'Sunita Reddy');
await call('PATCH', `/orders/${pens.id}/status`, await tokenOf('pooja@acme.com'), { status: 'CANCELLED' });
step('payments (one failed then retried), status changes, one cancellation; 4 orders left pending to pay');

console.log('CRM notes');
const buyerIds = Object.fromEntries((await call('GET', '/buyers?limit=100', admin)).items.map((b) => [b.user.email, b.id]));
for (const [author, buyer, note] of NOTES) await call('POST', `/crm/customers/${buyerIds[buyer]}/notes`, await tokenOf(author), { note });
step(`${NOTES.length} notes`);

console.log(`\nDone. Every new account uses the password: ${PW}`);
