import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuthUser, ownerEnterprise, tenant } from '../common/auth';
import { SearchQueryDto, SortMap, pageArgs, toPage } from '../common/pagination';
import { hashPassword } from '../common/password';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBuyerDto, UpdateBuyerDto } from './buyers.dto';

export const buyerInclude = {
  user: { select: { id: true, name: true, email: true, isActive: true } },
  enterprise: { select: { id: true, name: true } },
  _count: { select: { orders: true } },
} satisfies Prisma.BuyerInclude;

/** Shared with CRM, which lists the same buyers. */
export const BUYER_SORTS: SortMap<Prisma.BuyerOrderByWithRelationInput> = {
  name: (d) => ({ user: { name: d } }),
  status: (d) => ({ status: d }),
  createdAt: (d) => ({ createdAt: d }),
};

/** Who may see which buyers: tenant scope, and sellers only see buyers who ordered from them. */
export const buyerScope = (u: AuthUser): Prisma.BuyerWhereInput =>
  u.role === Role.SELLER ? { ...tenant(u), orders: { some: { sellerId: u.sellerId! } } } : tenant(u);

@Injectable()
export class BuyersService {
  constructor(private prisma: PrismaService) {}

  async findAll(user: AuthUser, q: SearchQueryDto) {
    const where: Prisma.BuyerWhereInput = {
      ...buyerScope(user),
      ...(q.search && { user: { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] } }),
    };
    return toPage(await this.prisma.$transaction([
      this.prisma.buyer.findMany({ where, include: buyerInclude, ...pageArgs(q, BUYER_SORTS, 'createdAt') }),
      this.prisma.buyer.count({ where }),
    ]), q);
  }

  async findOne(id: string, user: AuthUser) {
    const buyer = await this.prisma.buyer.findFirst({ where: { id, ...buyerScope(user) }, include: buyerInclude });
    if (!buyer) throw new NotFoundException('Buyer not found');
    return buyer;
  }

  async create(dto: CreateBuyerDto, user: AuthUser) {
    const enterpriseId = ownerEnterprise(user, dto.enterpriseId);
    return this.prisma.buyer.create({
      data: {
        phone: dto.phone,
        address: dto.address,
        status: dto.status,
        enterprise: { connect: { id: enterpriseId } },
        user: { create: { name: dto.name, email: dto.email.toLowerCase(), role: Role.BUYER, enterpriseId, passwordHash: await hashPassword(dto.password) } },
      },
      include: buyerInclude,
    });
  }

  async update(id: string, { name, isActive, ...dto }: UpdateBuyerDto, user: AuthUser) {
    await this.findOne(id, user);
    return this.prisma.buyer.update({
      where: { id },
      data: { ...dto, user: { update: { ...(name && { name }), ...(isActive !== undefined && { isActive }) } } },
      include: buyerInclude,
    });
  }

  async remove(id: string, user: AuthUser) {
    const buyer = await this.findOne(id, user);
    await this.prisma.user.delete({ where: { id: buyer.userId } }); // 409 if the buyer has orders
    return buyer;
  }
}
