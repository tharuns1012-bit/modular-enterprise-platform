import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../common/auth';
import { PageQueryDto, SortMap, pageArgs, toPage } from '../common/pagination';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { viewScope } from '../products/products.service';
import { CreateReviewDto, UpdateReviewDto } from './reviews.dto';

/** "Sneha Iyer" -> "Sneha I." (reviews are visible to other buyers). */
export const publicName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first;
};
const SORTS: SortMap<Prisma.ReviewOrderByWithRelationInput> = { createdAt: (d) => ({ createdAt: d }), rating: (d) => ({ rating: d }) };
const withProduct = { product: { select: { id: true, name: true } } } as const;

@Injectable()
export class ReviewsService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  /** Buyer reviews a line of one of their own COMPLETED orders. One review per line. */
  async create({ orderItemId, rating, comment }: CreateReviewDto, user: AuthUser) {
    const item = await this.prisma.orderItem.findFirst({
      where: { id: orderItemId, order: { buyerId: user.buyerId! } },
      include: { order: true, product: { include: { seller: true } }, review: true },
    });
    if (!item) throw new NotFoundException('Order item not found');
    if (item.order.status !== 'COMPLETED') throw new BadRequestException('You can review an item once its order is completed');
    if (item.review) throw new ConflictException('You already reviewed this item. Edit your review instead.');

    const review = await this.prisma.review.create({
      data: { orderItemId, productId: item.productId, buyerId: user.buyerId!, rating, comment: comment?.trim() || null },
      include: withProduct,
    });
    await this.notifications.notify([{
      userId: item.product.seller.userId, type: 'REVIEW_RECEIVED', link: `/products?reviews=${item.productId}`,
      title: `New ${'★'.repeat(rating)} review: ${item.product.name}`,
      body: review.comment ? `“${review.comment.length > 100 ? review.comment.slice(0, 97) + '…' : review.comment}” — ${publicName(user.name)}` : `${publicName(user.name)} rated it ${rating}/5`,
    }], user.id);
    return review;
  }

  /** Buyers can change their own review (other people's -> 404). */
  async update(id: string, dto: UpdateReviewDto, user: AuthUser) {
    const mine = await this.prisma.review.findFirst({ where: { id, buyerId: user.buyerId! } });
    if (!mine) throw new NotFoundException('Review not found');
    return this.prisma.review.update({
      where: { id },
      data: { ...(dto.rating !== undefined && { rating: dto.rating }), ...(dto.comment !== undefined && { comment: dto.comment.trim() || null }) },
      include: withProduct,
    });
  }

  /** Reviews of a product, for anyone who can see the product. Includes the average and 1-5 breakdown. */
  async forProduct(productId: string, user: AuthUser, q: PageQueryDto) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, ...viewScope(user) }, select: { id: true, name: true } });
    if (!product) throw new NotFoundException('Product not found');
    const where = { productId };
    const [rows, total, byStars] = await this.prisma.$transaction([
      this.prisma.review.findMany({ where, include: { buyer: { select: { user: { select: { name: true } } } } }, ...pageArgs(q, SORTS, 'createdAt') }),
      this.prisma.review.count({ where }),
      this.prisma.review.groupBy({ by: ['rating'], where, _count: true, orderBy: { rating: 'desc' } }),
    ]);
    const counts = Object.fromEntries([5, 4, 3, 2, 1].map((n) => [n, (byStars as any[]).find((s) => s.rating === n)?._count ?? 0]));
    const sum = Object.entries(counts).reduce((s, [n, c]) => s + Number(n) * c, 0);
    const items = rows.map(({ buyer, ...r }) => ({ ...r, author: publicName(buyer.user.name) }));
    return { product, average: total ? Math.round((sum / total) * 10) / 10 : null, counts, ...toPage([items, total], q) };
  }
}
