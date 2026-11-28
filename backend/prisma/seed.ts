/**
 * Test data: exactly ONE user per role (Super Admin, Enterprise, Seller, Buyer),
 * plus a few products and orders so dashboards/finance aren't empty.
 * All test accounts use the password: password@123
 */
import { OrderStatus, PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

try { process.loadEnvFile(); } catch { /* env already set */ }
const prisma = new PrismaClient();
const PASSWORD = 'password@123';

const FLOW: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED'];

/** Realistic timeline for a seeded order: placed by the buyer, moved along by the seller, minutes apart. */
function history(status: OrderStatus, paid: boolean, buyerUserId: string, sellerUserId: string) {
  const steps = FLOW.indexOf(status);
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);
  return [
    { type: 'CREATED' as const, toStatus: 'PENDING' as const, actorId: buyerUserId, createdAt: at(60) },
    ...(paid ? [{ type: 'PAYMENT_PAID' as const, actorId: buyerUserId, note: 'MOCK · seed data', createdAt: at(55) }] : []),
    ...FLOW.slice(1, steps + 1).map((to, i) => ({
      type: 'STATUS_CHANGED' as const, fromStatus: FLOW[i], toStatus: to, actorId: sellerUserId, createdAt: at(50 - i * 10),
    })),
  ];
}

/** Paid seed orders get real invoice numbers from the same sequence the app uses. */
async function nextInvoiceNumber() {
  const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('invoice_number_seq') AS n`;
  return `INV-${new Date().getFullYear()}-${String(n).padStart(6, '0')}`;
}

async function main() {
  // Wipe in FK-safe order so the seed can be re-run.
  await prisma.orderEvent.deleteMany();
  await prisma.customerNote.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.product.deleteMany();
  await prisma.seller.deleteMany();
  await prisma.buyer.deleteMany();
  await prisma.user.deleteMany();
  await prisma.enterprise.deleteMany();

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  await prisma.user.create({ data: { name: 'Super Admin', email: 'admin@platform.com', role: Role.SUPER_ADMIN, passwordHash } });

  const enterprise = await prisma.enterprise.create({
    data: {
      name: 'Acme Retail', email: 'contact@acme.com', phone: '+91 98450 11111', address: 'MG Road, Bengaluru',
      users: { create: { name: 'Acme Retail Admin', email: 'owner@acme.com', role: Role.ENTERPRISE, passwordHash } },
    },
    include: { users: true },
  });
  const enterpriseId = enterprise.id;
  const owner = enterprise.users[0];

  const seller = await prisma.seller.create({
    data: {
      phone: '+91 90000 00000', enterprise: { connect: { id: enterpriseId } },
      user: { create: { name: 'Ravi Kumar', email: 'ravi@acme.com', role: Role.SELLER, enterpriseId, passwordHash } },
    },
  });
  const buyer = await prisma.buyer.create({
    data: {
      phone: '+91 91111 11111', address: 'MG Road, Bengaluru', enterprise: { connect: { id: enterpriseId } },
      user: { create: { name: 'Arjun Mehta', email: 'arjun@acme.com', role: Role.BUYER, enterpriseId, passwordHash } },
    },
  });

  const catalogue = [
    ['Wireless Mouse', 'Electronics', 799, 50], ['Mechanical Keyboard', 'Electronics', 3499, 20],
    ['Office Chair', 'Furniture', 6999, 10], ['IT Support (1 hr)', 'Services', 1500, 100],
  ] as const;
  const products = [];
  for (const [name, category, price, stock] of catalogue) {
    products.push(await prisma.product.create({
      data: { name, category, price, stock, description: `${name} from Acme Retail`, sellerId: seller.id, enterpriseId },
    }));
  }

  // A few orders in different states; paid ones have a captured payment.
  const plan: [number, number, OrderStatus, boolean][] = [
    [0, 2, 'COMPLETED', true],
    [1, 1, 'SHIPPED', true],
    [2, 1, 'PENDING', false],
    [3, 3, 'CONFIRMED', false],
  ];
  for (const [p, qty, status, paid] of plan) {
    const product = products[p];
    const total = product.price.mul(qty);
    await prisma.product.update({ where: { id: product.id }, data: { stock: { decrement: qty } } });
    await prisma.order.create({
      data: {
        buyerId: buyer.id, sellerId: seller.id, enterpriseId, totalAmount: total, status,
        items: { create: { productId: product.id, quantity: qty, unitPrice: product.price, subtotal: total } },
        payment: { create: paid
          ? { amount: total, status: 'PAID', method: 'MOCK', transactionId: `SEED-${product.id.slice(0, 8)}`, paidAt: new Date(), invoiceNumber: await nextInvoiceNumber() }
          : { amount: total } },
        events: { create: history(status, paid, buyer.userId, seller.userId) },
      },
    });
  }
  await prisma.customerNote.create({ data: { buyerId: buyer.id, enterpriseId, authorId: owner.id, note: 'Called to confirm delivery address. Interested in bulk pricing.' } });

  console.log(`Seeded. Login with admin@platform.com / owner@acme.com / ravi@acme.com / arjun@acme.com (password: ${PASSWORD})`);
}

// Exported so the Docker start-up script can await it (and fail loudly if seeding fails).
export const done = main().finally(() => prisma.$disconnect());
