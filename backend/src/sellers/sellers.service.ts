import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuthUser, ownerEnterprise, tenant } from '../common/auth';
import { SearchQueryDto, SortMap, pageArgs, toPage } from '../common/pagination';
import { hashPassword } from '../common/password';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSellerDto, UpdateSellerDto } from './sellers.dto';

const include = {
  user: { select: { id: true, name: true, email: true, isActive: true } },
  enterprise: { select: { id: true, name: true } },
  _count: { select: { products: true, orders: true } },
} satisfies Prisma.SellerInclude;

const SORTS: SortMap<Prisma.SellerOrderByWithRelationInput> = {
  name: (d) => ({ user: { name: d } }),
  status: (d) => ({ status: d }),
  createdAt: (d) => ({ createdAt: d }),
};

@Injectable()
export class SellersService {
  constructor(private prisma: PrismaService) {}

  async findAll(user: AuthUser, q: SearchQueryDto) {
    const where: Prisma.SellerWhereInput = {
      ...tenant(user),
      ...(q.search && { user: { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] } }),
    };
    return toPage(await this.prisma.$transaction([
      this.prisma.seller.findMany({ where, include, ...pageArgs(q, SORTS, 'createdAt') }),
      this.prisma.seller.count({ where }),
    ]), q);
  }

  async findOne(id: string, user: AuthUser) {
    const seller = await this.prisma.seller.findFirst({ where: { id, ...tenant(user) }, include });
    if (!seller) throw new NotFoundException('Seller not found');
    return seller;
  }

  async create(dto: CreateSellerDto, user: AuthUser) {
    const enterpriseId = ownerEnterprise(user, dto.enterpriseId);
    return this.prisma.seller.create({
      data: {
        phone: dto.phone,
        enterprise: { connect: { id: enterpriseId } },
        user: { create: { name: dto.name, email: dto.email.toLowerCase(), role: Role.SELLER, enterpriseId, passwordHash: await hashPassword(dto.password) } },
      },
      include,
    });
  }

  async update(id: string, { name, ...dto }: UpdateSellerDto, user: AuthUser) {
    await this.findOne(id, user);
    return this.prisma.seller.update({
      where: { id },
      data: {
        ...dto,
        // Seller status also controls whether the seller can log in.
        user: { update: { ...(name && { name }), ...(dto.status && { isActive: dto.status === 'ACTIVE' }) } },
      },
      include,
    });
  }

  async remove(id: string, user: AuthUser) {
    const seller = await this.findOne(id, user);
    // Deleting the user cascades to the seller profile; fails with 409 if the seller has orders.
    await this.prisma.user.delete({ where: { id: seller.userId } });
    return seller;
  }
}
