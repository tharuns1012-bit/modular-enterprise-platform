import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../common/auth';
import { PageQueryDto, SortMap, pageArgs, toPage } from '../common/pagination';
import { orderInclude, orderScope } from '../orders/orders.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const sha512 = (s: string) => createHash('sha512').update(s).digest('hex');

/**
 * INV-<year>-<6 digits> from a Postgres sequence: unique and safe when payments land at the same moment.
 * ponytail: sequences can leave gaps if a transaction rolls back; if strictly gapless numbering is
 * required (some tax regimes), switch to a locked counter row per year.
 */
async function nextInvoiceNumber(tx: Prisma.TransactionClient) {
  const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('invoice_number_seq') AS n`;
  return formatInvoiceNumber(n, new Date().getFullYear());
}

export const formatInvoiceNumber = (n: bigint | number, year: number) => `INV-${year}-${String(n).padStart(6, '0')}`;

type PayuFields = { txnid: string; amount: string; productinfo: string; firstname: string; email: string; udf1: string };

/** PayU request hash: sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2..udf10 (empty)|salt). */
export const payuRequestHash = (key: string, salt: string, f: PayuFields) =>
  sha512(`${key}|${f.txnid}|${f.amount}|${f.productinfo}|${f.firstname}|${f.email}|${f.udf1}||||||||||${salt}`);

/** PayU reverse hash on the callback: sha512(salt|status|udf10..udf2 (empty)|udf1|email|firstname|productinfo|amount|txnid|key). */
export const payuResponseHash = (key: string, salt: string, b: PayuFields & { status: string }) =>
  sha512(`${salt}|${b.status}||||||||||${b.udf1}|${b.email}|${b.firstname}|${b.productinfo}|${b.amount}|${b.txnid}|${key}`);

/** Constant-time compare, so response timing can't reveal how much of a forged hash was right. */
export function hashesMatch(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const PAYMENT_SORTS: SortMap<Prisma.PaymentOrderByWithRelationInput> = {
  amount: (d) => ({ amount: d }),
  status: (d) => ({ status: d }),
  paidAt: (d) => ({ paidAt: { sort: d, nulls: 'last' } }),
  updatedAt: (d) => ({ updatedAt: d }),
};

/** Order -> Payment -> Revenue. Revenue only counts captured (PAID) payments. */
@Injectable()
export class FinanceService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  async summary(user: AuthUser) {
    const scope = orderScope(user);
    // Cancelled and returned orders are not sales.
    const live = { ...scope, status: { notIn: ['CANCELLED' as const, 'RETURNED' as const] } };
    const [sales, paid, pending, refunded] = await Promise.all([
      this.prisma.order.aggregate({ where: live, _sum: { totalAmount: true }, _count: true }),
      this.prisma.payment.aggregate({ where: { status: 'PAID', order: scope }, _sum: { amount: true }, _count: true }),
      this.prisma.payment.aggregate({ where: { status: { in: ['PENDING', 'FAILED'] }, order: live }, _sum: { amount: true }, _count: true }),
      this.prisma.payment.aggregate({ where: { status: 'REFUNDED', order: scope }, _sum: { amount: true }, _count: true }),
    ]);
    return {
      totalSales: Number(sales._sum.totalAmount ?? 0),
      totalOrders: sales._count,
      revenue: Number(paid._sum.amount ?? 0),
      paidOrders: paid._count,
      pendingPayments: Number(pending._sum.amount ?? 0),
      pendingOrders: pending._count,
      refunded: Number(refunded._sum.amount ?? 0),
    };
  }

  async payments(user: AuthUser, q: PageQueryDto) {
    const where: Prisma.PaymentWhereInput = { order: orderScope(user) };
    return toPage(await this.prisma.$transaction([
      this.prisma.payment.findMany({ where, include: { order: { include: orderInclude } }, ...pageArgs(q, PAYMENT_SORTS, 'updatedAt') }),
      this.prisma.payment.count({ where }),
    ]), q);
  }

  /**
   * Buyer starts paying an order. Returns the form the browser must POST:
   * real PayU when PAYU_KEY/PAYU_SALT are set, otherwise the built-in simulator page.
   */
  async initiate(orderId: string, user: AuthUser) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, buyerId: user.buyerId! }, include: orderInclude });
    if (!order || !order.payment) throw new NotFoundException('Order not found');
    if (order.status === 'CANCELLED') throw new BadRequestException('Order is cancelled');
    if (order.payment.status === 'PAID') throw new BadRequestException('Order is already paid');

    const txnid = `TXN${Date.now()}${randomUUID().slice(0, 6)}`;
    await this.prisma.payment.update({ where: { orderId }, data: { transactionId: txnid, status: 'PENDING' } });

    const amount = order.totalAmount.toFixed(2);
    const { PAYU_KEY: key, PAYU_SALT: salt } = process.env;
    if (!key || !salt) {
      return { mode: 'simulator', txnid, amount, orderId };
    }
    const backend = process.env.BACKEND_URL ?? 'http://localhost:4000';
    const fields = {
      key, txnid, amount,
      productinfo: order.items.map((i) => i.product.name).join(', ').slice(0, 100),
      firstname: order.buyer.user.name,
      email: order.buyer.user.email,
      phone: order.buyer.phone ?? '9999999999',
      udf1: order.id,
      surl: `${backend}/api/payments/payu/callback`,
      furl: `${backend}/api/payments/payu/callback`,
    };
    const hash = payuRequestHash(key, salt, fields);
    return { mode: 'payu', action: process.env.PAYU_BASE_URL ?? 'https://test.payu.in/_payment', fields: { ...fields, hash } };
  }

  /** PayU posts the result here (browser redirect). Verify the reverse hash before trusting it. */
  async payuCallback(body: Record<string, string>) {
    const { PAYU_KEY: key = '', PAYU_SALT: salt = '' } = process.env;
    const { status = '', txnid = '', amount = '', productinfo = '', firstname = '', email = '', udf1 = '', mihpayid = '', hash = '' } = body;
    const expected = payuResponseHash(key, salt, { status, txnid, amount, productinfo, firstname, email, udf1 });
    if (!key || !hashesMatch(hash, expected)) throw new UnauthorizedException('Invalid PayU hash');
    const ok = await this.settle(txnid, status === 'success', Number(amount), 'PAYU', mihpayid, null);
    return `${process.env.FRONTEND_URL ?? 'http://localhost:5173'}/orders?payment=${ok ? 'success' : 'failed'}`;
  }

  /** Simulator result (only available when PayU keys are not configured). */
  async simulate(txnid: string, success: boolean, user: AuthUser) {
    if (process.env.PAYU_KEY) throw new BadRequestException('Simulator disabled: real PayU is configured');
    const payment = await this.prisma.payment.findFirst({ where: { transactionId: txnid, order: { buyerId: user.buyerId! } } });
    if (!payment) throw new NotFoundException('Transaction not found');
    await this.settle(txnid, success, Number(payment.amount), 'MOCK', `SIM-${Date.now()}`, user.id);
    return this.prisma.payment.findUnique({ where: { id: payment.id } });
  }

  /** Record the gateway result. actorId is null for PayU's server callback (no logged-in user). */
  private async settle(txnid: string, success: boolean, amount: number, method: 'PAYU' | 'MOCK', gatewayRef: string, actorId: string | null) {
    const payment = await this.prisma.payment.findUnique({ where: { transactionId: txnid } });
    if (!payment) throw new NotFoundException('Transaction not found');
    if (payment.status === 'PAID') return true; // idempotent: callbacks can repeat
    const ok = success && Math.abs(Number(payment.amount) - amount) < 0.01;
    await this.prisma.$transaction(async (tx) => {
      // The invoice number is taken in the same transaction that marks the payment PAID.
      const invoiceNumber = ok ? await nextInvoiceNumber(tx) : undefined;
      await tx.payment.update({
        where: { id: payment.id },
        data: ok ? { status: 'PAID', method, gatewayRef, paidAt: new Date(), invoiceNumber } : { status: 'FAILED', method, gatewayRef },
      });
      await tx.orderEvent.create({
        data: { orderId: payment.orderId, type: ok ? 'PAYMENT_PAID' : 'PAYMENT_FAILED', actorId, note: `${method} · ref ${gatewayRef}${invoiceNumber ? ` · ${invoiceNumber}` : ''}` },
      });
    });
    if (ok) {
      const order = await this.prisma.order.findUnique({ where: { id: payment.orderId }, include: { seller: true, buyer: { include: { user: true } } } });
      if (order) {
        await this.notifications.notify([{
          userId: order.seller.userId, type: 'PAYMENT_RECEIVED', link: `/orders?open=${order.id}`,
          title: `Payment received ${'#' + order.id.slice(0, 8).toUpperCase()}`,
          body: `${order.buyer.user.name} paid ₹${Number(payment.amount).toLocaleString('en-IN')} via ${method}`,
        }], actorId ?? undefined);
      }
    }
    return ok;
  }
}
