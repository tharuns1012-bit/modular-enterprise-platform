import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BUYER_SORTS, buyerInclude } from '../buyers/buyers.service';
import { AuthUser, tenant } from '../common/auth';
import { pageArgs, toPage } from '../common/pagination';
import { orderInclude } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { CrmQueryDto } from './crm.dto';

/** CRM is a view over Buyers + their Orders + communication notes (no duplicated customer table). */
@Injectable()
export class CrmService {
  constructor(private prisma: PrismaService) {}

  async customers(user: AuthUser, q: CrmQueryDto) {
    const where: Prisma.BuyerWhereInput = {
      ...tenant(user),
      ...(q.status && { status: q.status }),
      ...(q.search && { user: { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] } }),
    };
    const [buyers, total] = await this.prisma.$transaction([
      this.prisma.buyer.findMany({
        where,
        include: { ...buyerInclude, _count: { select: { orders: true, notes: true } } },
        ...pageArgs(q, BUYER_SORTS, 'createdAt'),
      }),
      this.prisma.buyer.count({ where }),
    ]);
    // Spend stats only for the buyers on this page.
    const stats = await this.prisma.order.groupBy({
      by: ['buyerId'],
      where: { buyerId: { in: buyers.map((b) => b.id) }, status: { notIn: ['CANCELLED', 'RETURNED'] } },
      _sum: { totalAmount: true },
      _max: { createdAt: true },
    });
    const byBuyer = new Map(stats.map((s) => [s.buyerId, s]));
    const items = buyers.map((b) => ({
      ...b,
      totalSpent: byBuyer.get(b.id)?._sum.totalAmount ?? 0,
      lastOrderAt: byBuyer.get(b.id)?._max.createdAt ?? null,
    }));
    return toPage([items, total], q);
  }

  async customer(id: string, user: AuthUser) {
    const buyer = await this.prisma.buyer.findFirst({
      where: { id, ...tenant(user) },
      include: {
        ...buyerInclude,
        orders: { include: orderInclude, orderBy: { createdAt: 'desc' } },
        notes: { include: { author: { select: { name: true, role: true } } }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!buyer) throw new NotFoundException('Customer not found');
    return buyer;
  }

  async addNote(id: string, note: string, user: AuthUser) {
    const buyer = await this.customer(id, user);
    return this.prisma.customerNote.create({
      data: { buyerId: buyer.id, enterpriseId: buyer.enterpriseId, authorId: user.id, note },
      include: { author: { select: { name: true, role: true } }, buyer: { select: { user: { select: { name: true } } } } },
    });
  }
}
