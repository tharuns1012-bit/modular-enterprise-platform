import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, tenant } from '../common/auth';
import { FinanceService } from '../finance/finance.service';
import { orderInclude, orderScope } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';

/** All numbers are computed live from PostgreSQL for the caller's scope. */
@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService, private finance: FinanceService) {}

  async stats(user: AuthUser) {
    const scope = orderScope(user);
    const [recentOrders, byStatus] = await Promise.all([
      this.prisma.order.findMany({ where: scope, include: orderInclude, orderBy: { createdAt: 'desc' }, take: 5 }),
      this.prisma.order.groupBy({ by: ['status'], where: scope, _count: true }),
    ]);
    const ordersByStatus = Object.fromEntries(byStatus.map((s) => [s.status, s._count]));
    const cards: { label: string; value: number; money?: boolean; alert?: boolean }[] = await this.cards(user, ordersByStatus);
    const lowStock = await this.lowStock(user);
    if (lowStock) cards.push({ label: 'Low stock', value: lowStock.count, alert: lowStock.count > 0 });
    if (user.role === Role.SUPER_ADMIN) {
      const pending = await this.prisma.enterprise.count({ where: { status: 'PENDING' } });
      cards.push({ label: 'Sign-ups to approve', value: pending, alert: pending > 0 });
    }
    if (user.role === Role.SELLER || user.role === Role.ENTERPRISE) {
      // Return requests waiting for this seller's / enterprise's decision.
      const toReview = await this.prisma.order.count({ where: { ...scope, returnRequest: { status: 'REQUESTED' } } });
      cards.push({ label: 'Returns to review', value: toReview, alert: toReview > 0 });
    }
    return { cards, ordersByStatus, recentOrders, lowStock: lowStock?.items ?? [] };
  }

  /** Sellers see their own items, enterprises all of theirs: active products at or below their alert level. */
  private async lowStock(user: AuthUser) {
    const scope = user.role === Role.SELLER ? { sellerId: user.sellerId! } : user.role === Role.ENTERPRISE ? tenant(user) : null;
    if (!scope) return null;
    const where = { ...scope, status: 'ACTIVE' as const, stock: { lte: this.prisma.product.fields.lowStockThreshold } };
    const [items, count] = await Promise.all([
      this.prisma.product.findMany({
        where, orderBy: [{ stock: 'asc' }, { name: 'asc' }], take: 6,
        select: { id: true, name: true, stock: true, lowStockThreshold: true, seller: { select: { user: { select: { name: true } } } } },
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items, count };
  }

  private async cards(user: AuthUser, byStatus: Record<string, number>) {
    const t = tenant(user);
    const totalOrders = Object.values(byStatus).reduce((a, b) => a + b, 0);
    const money = user.role === Role.BUYER ? null : await this.finance.summary(user);

    switch (user.role) {
      case Role.SUPER_ADMIN:
        return [
          { label: 'Total Enterprises', value: await this.prisma.enterprise.count({ where: { status: { in: ['ACTIVE', 'INACTIVE'] } } }) },
          { label: 'Total Sellers', value: await this.prisma.seller.count() },
          { label: 'Total Buyers', value: await this.prisma.buyer.count() },
          { label: 'Total Orders', value: totalOrders },
          { label: 'Total Sales', value: money!.totalSales, money: true },
          { label: 'Revenue (Paid)', value: money!.revenue, money: true },
        ];
      case Role.ENTERPRISE:
        return [
          { label: 'Products', value: await this.prisma.product.count({ where: t }) },
          { label: 'Sellers', value: await this.prisma.seller.count({ where: t }) },
          { label: 'Buyers', value: await this.prisma.buyer.count({ where: t }) },
          { label: 'Orders', value: totalOrders },
          { label: 'Total Sales', value: money!.totalSales, money: true },
          { label: 'Revenue (Paid)', value: money!.revenue, money: true },
        ];
      case Role.SELLER:
        return [
          { label: 'My Products', value: await this.prisma.product.count({ where: { sellerId: user.sellerId! } }) },
          { label: 'My Orders', value: totalOrders },
          { label: 'Sales', value: money!.totalSales, money: true },
          { label: 'Revenue (Paid)', value: money!.revenue, money: true },
        ];
      default: {
        const done = (byStatus.COMPLETED ?? 0) + (byStatus.CANCELLED ?? 0) + (byStatus.RETURNED ?? 0);
        return [
          { label: 'Available Products', value: await this.prisma.product.count({ where: { enterpriseId: user.enterpriseId!, status: 'ACTIVE', stock: { gt: 0 } } }) },
          { label: 'My Orders', value: totalOrders },
          { label: 'Pending Orders', value: totalOrders - done },
          { label: 'Completed Orders', value: byStatus.COMPLETED ?? 0 },
        ];
      }
    }
  }
}
