import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuthUser, tenant } from '../common/auth';
import { SortMap, pageArgs, toPage } from '../common/pagination';
import { NewNotification, NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto, ProductQueryDto, UpdateProductDto } from './products.dto';

/**
 * Alert for a stock change, or null. Fires once when stock CROSSES the product's level (not on every
 * sale while it stays low), and separately when it sells out. Used by orders/checkout and edits.
 */
export function stockAlert(
  p: { id: string; name: string; lowStockThreshold: number; seller: { userId: string } },
  before: number,
  after: number,
  beforeThreshold = p.lowStockThreshold, // differs only when an edit changed the level itself
): NewNotification | null {
  const base = { userId: p.seller.userId, type: 'LOW_STOCK' as const, link: '/products?lowStock=true' };
  const wasLow = before <= beforeThreshold;
  const isLow = after <= p.lowStockThreshold;
  if (after <= 0 && before > 0) return { ...base, title: `Out of stock: ${p.name}`, body: `${p.name} just sold out. Restock it to keep selling.` };
  if (isLow && !wasLow) {
    return { ...base, title: `Low stock: ${p.name}`, body: `Only ${after} left (your alert level is ${p.lowStockThreshold}).` };
  }
  return null;
}

const include = {
  seller: { select: { id: true, userId: true, user: { select: { name: true } } } },
  enterprise: { select: { id: true, name: true } },
} satisfies Prisma.ProductInclude;

const SORTS: SortMap<Prisma.ProductOrderByWithRelationInput> = {
  name: (d) => ({ name: d }),
  category: (d) => ({ category: d }),
  price: (d) => ({ price: d }),
  stock: (d) => ({ stock: d }),
  status: (d) => ({ status: d }),
  createdAt: (d) => ({ createdAt: d }),
};

/** Products a user may see: buyers see their enterprise's active catalogue, sellers their own items. */
export function viewScope(u: AuthUser): Prisma.ProductWhereInput {
  if (u.role === Role.BUYER) return { enterpriseId: u.enterpriseId!, status: 'ACTIVE' };
  if (u.role === Role.SELLER) return { sellerId: u.sellerId! };
  return tenant(u);
}

@Injectable()
export class ProductsService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  async findAll(user: AuthUser, q: ProductQueryDto) {
    const where: Prisma.ProductWhereInput = {
      AND: [
        viewScope(user),
        q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }] } : {},
        q.category ? { category: q.category } : {},
        q.status ? { status: q.status } : {},
        q.sellerId ? { sellerId: q.sellerId } : {},
        // Column-to-column comparison (Prisma field reference): stock <= this product's own level.
        q.lowStock ? { stock: { lte: this.prisma.product.fields.lowStockThreshold } } : {},
      ],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ where, include, ...pageArgs(q, SORTS, 'createdAt') }),
      this.prisma.product.count({ where }),
    ]);
    return toPage([await this.withRatings(items), total], q);
  }

  /** Adds ratingAvg / ratingCount, aggregated in one query for just these products. */
  private async withRatings<T extends { id: string }>(products: T[]) {
    const stats = await this.prisma.review.groupBy({
      by: ['productId'], where: { productId: { in: products.map((p) => p.id) } }, _avg: { rating: true }, _count: true,
    });
    const byId = new Map(stats.map((s) => [s.productId, s]));
    return products.map((p) => ({
      ...p,
      ratingAvg: byId.get(p.id)?._avg.rating ? Math.round(byId.get(p.id)!._avg.rating! * 10) / 10 : null,
      ratingCount: byId.get(p.id)?._count ?? 0,
    }));
  }

  async categories(user: AuthUser) {
    const rows = await this.prisma.product.findMany({ where: viewScope(user), distinct: ['category'], select: { category: true }, orderBy: { category: 'asc' } });
    return rows.map((r) => r.category);
  }

  async findOne(id: string, user: AuthUser) {
    const product = await this.prisma.product.findFirst({ where: { id, ...viewScope(user) }, include });
    if (!product) throw new NotFoundException('Product not found');
    return (await this.withRatings([product]))[0];
  }

  async create({ sellerId, ...dto }: CreateProductDto, user: AuthUser) {
    const ownerSellerId = user.role === Role.SELLER ? user.sellerId! : sellerId;
    if (!ownerSellerId) throw new BadRequestException('sellerId is required');
    // The seller must belong to the caller's enterprise; the product inherits the seller's enterprise.
    const seller = await this.prisma.seller.findFirst({ where: { id: ownerSellerId, ...tenant(user) } });
    if (!seller) throw new BadRequestException('Seller not found in your enterprise');
    return this.prisma.product.create({ data: { ...dto, sellerId: seller.id, enterpriseId: seller.enterpriseId }, include });
  }

  async update(id: string, dto: UpdateProductDto, user: AuthUser) {
    const before = await this.findOne(id, user); // buyers never reach here (role guard); scope check for the rest
    const after = await this.prisma.product.update({ where: { id }, data: dto, include });
    // An edit (lower stock, or a higher alert level) can push it into "low": tell the seller (not if they did it).
    const alert = stockAlert(after, before.stock, after.stock, before.lowStockThreshold);
    if (alert) await this.notifications.notify([alert], user.id);
    return after;
  }

  /** Add stock atomically (increment), so two restocks at the same time can't overwrite each other. */
  async restock(id: string, add: number, user: AuthUser) {
    await this.findOne(id, user);
    return this.prisma.product.update({ where: { id }, data: { stock: { increment: add } }, include });
  }

  async remove(id: string, user: AuthUser) {
    const product = await this.findOne(id, user);
    await this.prisma.product.delete({ where: { id } }); // 409 if ordered before: deactivate instead
    return product;
  }
}
