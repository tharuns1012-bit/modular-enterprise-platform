import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus, Prisma, Role } from '@prisma/client';
import { AuthUser, tenant } from '../common/auth';
import { SortMap, pageArgs, toPage } from '../common/pagination';
import { NotificationsService } from '../notifications/notifications.service';
import { stockAlert } from '../products/products.service';
import { PrismaService } from '../prisma/prisma.service';
import { CheckoutDto, CreateOrderDto, OrderQueryDto } from './orders.dto';

export const orderInclude = {
  buyer: { select: { id: true, userId: true, phone: true, address: true, user: { select: { name: true, email: true } } } },
  seller: { select: { id: true, userId: true, user: { select: { name: true } } } },
  enterprise: { select: { id: true, name: true } },
  items: { include: { product: { select: { id: true, name: true, category: true } } } },
  payment: true,
  returnRequest: { select: { status: true, reason: true, resolutionNote: true, createdAt: true, resolvedAt: true } },
} satisfies Prisma.OrderInclude;

/** Single-order view adds the history timeline (lists skip it to stay light). */
export const orderDetailInclude = {
  ...orderInclude,
  items: {
    include: {
      product: { select: { id: true, name: true, category: true } },
      review: { select: { id: true, rating: true, comment: true, createdAt: true, updatedAt: true } },
    },
  },
  events: { include: { actor: { select: { name: true, role: true } } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.OrderInclude;

const SORTS: SortMap<Prisma.OrderOrderByWithRelationInput> = {
  totalAmount: (d) => ({ totalAmount: d }),
  status: (d) => ({ status: d }),
  createdAt: (d) => ({ createdAt: d }),
};

/** Last day a return can be requested: completion time + the window. */
export const returnWindowEnd = (o: Parameters<typeof completedAt>[0], days = returnWindowDays()) =>
  new Date(completedAt(o).getTime() + days * DAY);

/**
 * Who may move an order where. Returns null when allowed, otherwise why not
 * (forbidden = wrong person, else an impossible step in the workflow).
 */
export function statusChangeProblem(from: OrderStatus, to: OrderStatus, role: Role): { forbidden: boolean; message: string } | null {
  if (role === Role.BUYER && !(to === 'CANCELLED' && from === 'PENDING')) return { forbidden: true, message: 'Buyers can only cancel pending orders' };
  if (!NEXT[from].includes(to)) return { forbidden: false, message: `Cannot move order from ${from} to ${to}` };
  return null;
}

/** Cart -> one group per seller, with priced lines and an exact (Decimal) total. */
export function splitBySeller<P extends { sellerId: string; price: Prisma.Decimal }>(items: { productId: string; quantity: number }[], products: Map<string, P>) {
  const groups = new Map<string, { sellerId: string; lines: { productId: string; quantity: number; unitPrice: Prisma.Decimal; subtotal: Prisma.Decimal }[]; total: Prisma.Decimal }>();
  for (const { productId, quantity } of items) {
    const p = products.get(productId)!;
    const g = groups.get(p.sellerId) ?? { sellerId: p.sellerId, lines: [], total: new Prisma.Decimal(0) };
    const subtotal = p.price.mul(quantity);
    g.lines.push({ productId, quantity, unitPrice: p.price, subtotal });
    g.total = g.total.add(subtotal);
    groups.set(p.sellerId, g);
  }
  return [...groups.values()];
}

/** Orders a user may see/manage. */
export function orderScope(u: AuthUser): Prisma.OrderWhereInput {
  if (u.role === Role.BUYER) return { buyerId: u.buyerId! };
  if (u.role === Role.SELLER) return { sellerId: u.sellerId! };
  return tenant(u);
}

/** Allowed status workflow. */
export const NEXT: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['COMPLETED'],
  COMPLETED: [], // returns go through the return request flow, not this endpoint
  CANCELLED: [],
  RETURNED: [],
};

const DAY = 24 * 60 * 60 * 1000;
const returnWindowDays = () => Number(process.env.RETURN_WINDOW_DAYS || 7);
/** When the order was completed (from its history), so the return window can be measured. */
export const completedAt = (o: { updatedAt: Date; events?: { type: string; toStatus: string | null; createdAt: Date }[] }) =>
  [...(o.events ?? [])].reverse().find((e) => e.type === 'STATUS_CHANGED' && e.toStatus === 'COMPLETED')?.createdAt ?? o.updatedAt;

const ref = (id: string) => `#${id.slice(0, 8).toUpperCase()}`;
const inr = (v: Prisma.Decimal | number) => `₹${Number(v).toLocaleString('en-IN')}`;
const orderLink = (id: string) => `/orders?open=${id}`;
/** "2 × Mouse" or "2 × Mouse + 2 more items" */
const describeItems = (items: { quantity: number; product: { name: string } }[]) =>
  `${items[0].quantity} × ${items[0].product.name}${items.length > 1 ? ` + ${items.length - 1} more item${items.length > 2 ? 's' : ''}` : ''}`;

@Injectable()
export class OrdersService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  async findAll(user: AuthUser, q: OrderQueryDto) {
    const where: Prisma.OrderWhereInput = {
      ...orderScope(user),
      ...(q.status && { status: q.status }),
      ...(q.returns && { returnRequest: { status: q.returns } }),
      ...(q.search && {
        OR: [
          { id: { startsWith: q.search.toLowerCase().replace(/^#/, '') } },
          { buyer: { user: { name: { contains: q.search, mode: 'insensitive' } } } },
          { items: { some: { product: { name: { contains: q.search, mode: 'insensitive' } } } } },
        ],
      }),
    };
    return toPage(await this.prisma.$transaction([
      this.prisma.order.findMany({ where, include: orderInclude, ...pageArgs(q, SORTS, 'createdAt') }),
      this.prisma.order.count({ where }),
    ]), q);
  }

  async findOne(id: string, user: AuthUser) {
    const order = await this.prisma.order.findFirst({ where: { id, ...orderScope(user) }, include: orderDetailInclude });
    if (!order) throw new NotFoundException('Order not found');
    // Tells the buyer's screen until when "Request return" is offered.
    const returnWindowEndsAt = order.status === 'COMPLETED' ? returnWindowEnd(order) : null;
    return { ...order, returnWindowEndsAt };
  }

  /** Buyer asks to return a completed order, within the return window. One request per order. */
  async requestReturn(id: string, reason: string, user: AuthUser) {
    const order = await this.findOne(id, user); // buyer scope: only their own orders
    if (order.status !== 'COMPLETED') throw new BadRequestException('Only completed orders can be returned');
    if (order.returnRequest) throw new ConflictException(`A return was already requested for this order (${order.returnRequest.status.toLowerCase()})`);
    if (order.returnWindowEndsAt! < new Date()) throw new BadRequestException(`The ${returnWindowDays()}-day return window has closed`);

    await this.prisma.$transaction([
      this.prisma.returnRequest.create({ data: { orderId: id, reason, requestedById: user.id } }), // unique orderId: a racing duplicate gets 409
      this.prisma.orderEvent.create({ data: { orderId: id, type: 'RETURN_REQUESTED', actorId: user.id, note: reason } }),
    ]);
    await this.notifications.notify([{
      userId: order.seller.userId, type: 'RETURN_REQUESTED', link: orderLink(id),
      title: `Return requested ${ref(id)}`, body: `${order.buyer.user.name}: "${reason.length > 90 ? reason.slice(0, 87) + '…' : reason}"`,
    }], user.id);
    return this.findOne(id, user);
  }

  /**
   * Seller / enterprise / Super Admin decides. Approve: order -> RETURNED, stock back, payment refunded.
   * Reject: order stays completed, the buyer sees the reason.
   */
  async decideReturn(id: string, decision: 'APPROVE' | 'REJECT', note: string | undefined, user: AuthUser) {
    const order = await this.findOne(id, user);
    if (!order.returnRequest) throw new NotFoundException('No return was requested for this order');
    if (decision === 'REJECT' && !note?.trim()) throw new BadRequestException('Tell the buyer why the return is rejected');
    const approve = decision === 'APPROVE';
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      // Conditional update: only one decision can ever win, so stock/refund can't happen twice.
      const won = await tx.returnRequest.updateMany({
        where: { orderId: id, status: 'REQUESTED' },
        data: { status: approve ? 'APPROVED' : 'REJECTED', resolutionNote: note?.trim() || null, resolvedById: user.id, resolvedAt: now },
      });
      if (won.count === 0) throw new ConflictException(`This return was already ${order.returnRequest!.status.toLowerCase()}`);
      await tx.orderEvent.create({ data: { orderId: id, type: approve ? 'RETURN_APPROVED' : 'RETURN_REJECTED', actorId: user.id, note: note?.trim() || null } });
      if (!approve) return;

      for (const item of order.items) {
        await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
      }
      if (order.payment?.status === 'PAID') {
        await tx.payment.update({ where: { orderId: id }, data: { status: 'REFUNDED' } });
        await tx.orderEvent.create({ data: { orderId: id, type: 'PAYMENT_REFUNDED', actorId: user.id, note: 'Refunded on return' } });
      }
      await tx.orderEvent.create({ data: { orderId: id, type: 'STATUS_CHANGED', fromStatus: 'COMPLETED', toStatus: 'RETURNED', actorId: user.id } });
      await tx.order.update({ where: { id }, data: { status: 'RETURNED' } });
    });

    const refunded = approve && order.payment?.status === 'PAID';
    await this.notifications.notify([{
      userId: order.buyer.userId, type: 'RETURN_RESOLVED', link: orderLink(id),
      title: approve ? `Return approved ${ref(id)}` : `Return rejected ${ref(id)}`,
      body: approve
        ? `${refunded ? `Your refund of ${inr(order.totalAmount)} has been issued.` : 'Your return was accepted.'}${note?.trim() ? ` Note: ${note.trim()}` : ''}`
        : `Reason: ${note!.trim()}`,
    }], user.id);
    return this.findOne(id, user);
  }

  /** Buyer places an order: stock is reserved atomically and a pending payment is created. */
  /**
   * Invoice data for a paid order (anyone who can see the order: its buyer, its seller, the enterprise,
   * Super Admin). Refunded orders keep their invoice, marked as refunded.
   */
  async invoice(id: string, user: AuthUser) {
    const order = await this.prisma.order.findFirst({
      where: { id, ...orderScope(user) },
      include: { ...orderInclude, enterprise: { select: { id: true, name: true, email: true, phone: true, address: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!order.payment?.invoiceNumber) throw new ConflictException('An invoice is available once the order is paid');
    const p = order.payment;
    return {
      invoiceNumber: p.invoiceNumber,
      issuedAt: p.paidAt,
      status: p.status, // PAID or REFUNDED
      payment: { method: p.method, reference: p.gatewayRef, transactionId: p.transactionId },
      seller: { name: order.seller.user.name },
      buyer: { name: order.buyer.user.name, email: order.buyer.user.email, phone: order.buyer.phone, address: order.buyer.address },
      enterprise: order.enterprise,
      order: { id: order.id, createdAt: order.createdAt, status: order.status },
      lines: order.items.map((i) => ({ product: i.product.name, category: i.product.category, quantity: i.quantity, unitPrice: i.unitPrice, amount: i.subtotal })),
      total: order.totalAmount,
    };
  }

  /** Single product = a one-item cart (same rules, same code path). */
  async create(item: CreateOrderDto, user: AuthUser) {
    return (await this.checkout({ items: [item] }, user))[0];
  }

  /**
   * Buyer checks out a cart. Items are grouped by seller and each group becomes its own order
   * (own total, own pending payment, paid separately). All-or-nothing: if any item is unavailable
   * or short on stock, nothing is reserved and no order is created.
   */
  async checkout({ items }: CheckoutDto, user: AuthUser) {
    const result = await this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: { id: { in: items.map((i) => i.productId) }, enterpriseId: user.enterpriseId!, status: 'ACTIVE' },
        include: { seller: { select: { userId: true } } },
      });
      const byId = new Map(products.map((p) => [p.id, p]));
      const missing = items.find((i) => !byId.has(i.productId));
      if (missing) throw new NotFoundException(items.length === 1 ? 'Product not available' : `A product in your cart is no longer available`);

      // Conditional decrement = no overselling even with concurrent orders. Any failure rolls back all of them.
      for (const { productId, quantity } of items) {
        const p = byId.get(productId)!;
        const reserved = await tx.product.updateMany({ where: { id: productId, stock: { gte: quantity } }, data: { stock: { decrement: quantity } } });
        if (reserved.count === 0) throw new BadRequestException(items.length === 1 ? `Only ${p.stock} in stock` : `Only ${p.stock} of "${p.name}" in stock`);
      }

      const created = [];
      for (const { sellerId, lines, total } of splitBySeller(items, byId)) {
        created.push(await tx.order.create({
          data: {
            buyerId: user.buyerId!,
            sellerId,
            enterpriseId: user.enterpriseId!,
            totalAmount: total,
            items: { create: lines },
            payment: { create: { amount: total } },
            events: { create: { type: 'CREATED', toStatus: 'PENDING', actorId: user.id } },
          },
          include: orderInclude,
        }));
      }
      const alerts = items.map(({ productId, quantity }) => {
        const p = byId.get(productId)!;
        return stockAlert(p, p.stock, p.stock - quantity);
      });
      return { created, alerts: alerts.filter((a) => a !== null) };
    });
    const { created: orders, alerts } = result;

    // After commit: each seller hears about their own order only.
    await this.notifications.notify(orders.map((o) => ({
      userId: o.seller.userId, type: 'ORDER_PLACED' as const, title: `New order ${ref(o.id)}`, link: orderLink(o.id),
      body: `${o.buyer.user.name} ordered ${describeItems(o.items)} (${inr(o.totalAmount)})`,
    })), user.id);
    await this.notifications.notify(alerts, user.id);
    return orders;
  }

  async updateStatus(id: string, status: OrderStatus, user: AuthUser) {
    const order = await this.findOne(id, user);
    const problem = statusChangeProblem(order.status, status, user.role);
    if (problem) throw problem.forbidden ? new ForbiddenException(problem.message) : new BadRequestException(problem.message);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (status === 'CANCELLED') {
        // Give the stock back and refund a captured payment.
        for (const item of order.items) {
          await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
        }
        if (order.payment?.status === 'PAID') {
          await tx.payment.update({ where: { orderId: id }, data: { status: 'REFUNDED' } });
          await tx.orderEvent.create({ data: { orderId: id, type: 'PAYMENT_REFUNDED', actorId: user.id, note: 'Refunded on cancellation' } });
        }
      }
      await tx.orderEvent.create({ data: { orderId: id, type: 'STATUS_CHANGED', fromStatus: order.status, toStatus: status, actorId: user.id } });
      return tx.order.update({ where: { id }, data: { status }, include: orderDetailInclude });
    });

    // Buyer hears about progress; the seller hears when someone else (buyer, enterprise, admin) changed their order.
    const cancelled = status === 'CANCELLED';
    await this.notifications.notify([
      {
        userId: updated.buyer.userId, type: cancelled ? 'ORDER_CANCELLED' : 'ORDER_STATUS', link: orderLink(id),
        title: cancelled ? `Order ${ref(id)} cancelled` : `Order ${ref(id)} is ${status.toLowerCase()}`,
        body: cancelled ? `Your order for ${describeItems(updated.items)} was cancelled${order.payment?.status === 'PAID' ? ' and refunded' : ''}.` : `${describeItems(updated.items)}: ${order.status.toLowerCase()} → ${status.toLowerCase()}`,
      },
      {
        userId: updated.seller.userId, type: cancelled ? 'ORDER_CANCELLED' : 'ORDER_STATUS', link: orderLink(id),
        title: cancelled ? `Order ${ref(id)} cancelled` : `Order ${ref(id)} updated`,
        body: `${user.name} changed ${describeItems(updated.items)} from ${order.status.toLowerCase()} to ${status.toLowerCase()}`,
      },
    ], user.id);
    return updated;
  }
}
