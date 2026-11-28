import { OrderStatus, Prisma, Role } from '@prisma/client';
import { AuthUser } from '../common/auth';
import { NEXT, completedAt, orderScope, returnWindowEnd, splitBySeller, statusChangeProblem } from './orders.service';

const D = (v: string | number) => new Prisma.Decimal(v);
const user = (role: Role, extra: Partial<AuthUser> = {}): AuthUser =>
  ({ id: 'u', name: 'U', email: 'u@x.com', role, enterpriseId: 'ent-1', sellerId: null, buyerId: null, ...extra });

describe('order status workflow', () => {
  it('only allows the forward steps of the workflow', () => {
    expect(NEXT.PENDING).toEqual(['CONFIRMED', 'CANCELLED']);
    expect(NEXT.SHIPPED).toEqual(['COMPLETED']); // shipped orders can no longer be cancelled
    for (const end of ['COMPLETED', 'CANCELLED', 'RETURNED'] as OrderStatus[]) expect(NEXT[end]).toEqual([]);
  });

  it('lets a seller move an order one step forward', () => {
    expect(statusChangeProblem('PENDING', 'CONFIRMED', Role.SELLER)).toBeNull();
    expect(statusChangeProblem('PROCESSING', 'SHIPPED', Role.ENTERPRISE)).toBeNull();
  });

  it('rejects skipping steps or going backwards (400, not 403)', () => {
    expect(statusChangeProblem('PENDING', 'COMPLETED', Role.SELLER)).toEqual({ forbidden: false, message: 'Cannot move order from PENDING to COMPLETED' });
    expect(statusChangeProblem('SHIPPED', 'PENDING', Role.SUPER_ADMIN)?.forbidden).toBe(false);
    expect(statusChangeProblem('COMPLETED', 'RETURNED', Role.SELLER)?.forbidden).toBe(false); // returns use their own flow
  });

  it('lets a buyer only cancel a pending order (403 otherwise)', () => {
    expect(statusChangeProblem('PENDING', 'CANCELLED', Role.BUYER)).toBeNull();
    expect(statusChangeProblem('PENDING', 'CONFIRMED', Role.BUYER)).toEqual({ forbidden: true, message: 'Buyers can only cancel pending orders' });
    expect(statusChangeProblem('CONFIRMED', 'CANCELLED', Role.BUYER)?.forbidden).toBe(true);
  });
});

describe('checkout split (one order per seller)', () => {
  const products = new Map([
    ['p1', { sellerId: 's1', price: D('0.10') }],
    ['p2', { sellerId: 's2', price: D('1299.00') }],
    ['p3', { sellerId: 's1', price: D('0.20') }],
  ]);

  it('groups lines by seller and keeps the cart order', () => {
    const groups = splitBySeller([{ productId: 'p1', quantity: 3 }, { productId: 'p2', quantity: 2 }, { productId: 'p3', quantity: 1 }], products);
    expect(groups.map((g) => [g.sellerId, g.lines.map((l) => l.productId)])).toEqual([['s1', ['p1', 'p3']], ['s2', ['p2']]]);
  });

  it('prices exactly with Decimal (no 0.30000000000000004)', () => {
    const [s1, s2] = splitBySeller([{ productId: 'p1', quantity: 3 }, { productId: 'p3', quantity: 1 }, { productId: 'p2', quantity: 2 }], products);
    expect(s1.lines[0].subtotal.toString()).toBe('0.3');
    expect(s1.total.toString()).toBe('0.5');
    expect(s2.total.toString()).toBe('2598');
    expect(0.1 * 3).not.toBe(0.3); // the float bug Decimal avoids
  });

  it('copies the unit price onto each line (the order keeps the price paid)', () => {
    const [g] = splitBySeller([{ productId: 'p2', quantity: 1 }], products);
    expect(g.lines[0]).toMatchObject({ productId: 'p2', quantity: 1 });
    expect(g.lines[0].unitPrice.toString()).toBe('1299');
  });
});

describe('return window', () => {
  const at = (iso: string) => new Date(iso);
  const order = {
    updatedAt: at('2026-12-01T00:00:00Z'),
    events: [
      { type: 'STATUS_CHANGED', toStatus: 'SHIPPED', createdAt: at('2026-11-20T10:00:00Z') },
      { type: 'STATUS_CHANGED', toStatus: 'COMPLETED', createdAt: at('2026-11-21T10:00:00Z') },
      { type: 'RETURN_REQUESTED', toStatus: null, createdAt: at('2026-11-22T10:00:00Z') },
    ],
  };

  it('counts from when the order was completed, not its last update', () => {
    expect(completedAt(order).toISOString()).toBe('2026-11-21T10:00:00.000Z');
    expect(returnWindowEnd(order, 7).toISOString()).toBe('2026-11-28T10:00:00.000Z');
  });

  it('falls back to updatedAt when there is no history (older orders)', () => {
    expect(completedAt({ updatedAt: at('2026-11-01T00:00:00Z') }).toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });
});

describe('who sees which orders', () => {
  it('scopes each role to its own data', () => {
    expect(orderScope(user(Role.BUYER, { buyerId: 'b1' }))).toEqual({ buyerId: 'b1' });
    expect(orderScope(user(Role.SELLER, { sellerId: 's1' }))).toEqual({ sellerId: 's1' });
    expect(orderScope(user(Role.ENTERPRISE))).toEqual({ enterpriseId: 'ent-1' });
    expect(orderScope(user(Role.SUPER_ADMIN, { enterpriseId: null }))).toEqual({});
  });
});
