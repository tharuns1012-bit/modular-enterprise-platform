import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuthUser } from '../common/auth';
import { SortMap, pageArgs, toPage } from '../common/pagination';
import { hashPassword } from '../common/password';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityService } from '../activity/activity.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateEnterpriseDto, EnterpriseQueryDto, RegisterEnterpriseDto, UpdateEnterpriseDto } from './enterprises.dto';

const withCounts = { _count: { select: { sellers: true, buyers: true, products: true, orders: true } } };

const SORTS: SortMap<Prisma.EnterpriseOrderByWithRelationInput> = {
  name: (d) => ({ name: d }),
  status: (d) => ({ status: d }),
  createdAt: (d) => ({ createdAt: d }),
};

@Injectable()
export class EnterprisesService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService, private activity: ActivityService) {}

  async findAll(q: EnterpriseQueryDto) {
    const where: Prisma.EnterpriseWhereInput = {
      ...(q.status && { status: q.status }),
      ...(q.search && { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] }),
    };
    return toPage(await this.prisma.$transaction([
      this.prisma.enterprise.findMany({ where, include: withCounts, ...pageArgs(q, SORTS, 'createdAt') }),
      this.prisma.enterprise.count({ where }),
    ]), q);
  }

  async findOne(id: string, user: AuthUser) {
    // Enterprise users can only read their own enterprise (tenant filter => 404 for others).
    if (user.role !== Role.SUPER_ADMIN && id !== user.enterpriseId) throw new NotFoundException('Enterprise not found');
    const e = await this.prisma.enterprise.findUnique({ where: { id }, include: withCounts });
    if (!e) throw new NotFoundException('Enterprise not found');
    return e;
  }

  async create({ adminName, adminEmail, adminPassword, ...data }: CreateEnterpriseDto) {
    return this.prisma.enterprise.create({
      data: {
        ...data,
        email: data.email.toLowerCase(),
        users: { create: { name: adminName, email: adminEmail.toLowerCase(), role: Role.ENTERPRISE, passwordHash: await hashPassword(adminPassword) } },
      },
      include: withCounts,
    });
  }

  async update(id: string, dto: UpdateEnterpriseDto) {
    if (dto.status) {
      const current = await this.prisma.enterprise.findUnique({ where: { id }, select: { status: true } });
      if (current?.status === 'PENDING' || current?.status === 'REJECTED') {
        throw new BadRequestException('Use approve / reject for sign-ups that are waiting or were rejected');
      }
    }
    return this.prisma.enterprise.update({ where: { id }, data: { ...dto, email: dto.email?.toLowerCase() }, include: withCounts });
  }

  /**
   * Public self sign-up: the enterprise and its admin login are created PENDING (the admin can't sign
   * in yet). Every Super Admin is notified. Logged explicitly because public routes have no req.user.
   */
  async register({ adminName, adminEmail, adminPassword, ...data }: RegisterEnterpriseDto, ip?: string) {
    const enterprise = await this.prisma.enterprise.create({
      data: {
        ...data,
        email: data.email.toLowerCase(),
        status: 'PENDING',
        users: { create: { name: adminName, email: adminEmail.toLowerCase(), role: Role.ENTERPRISE, passwordHash: await hashPassword(adminPassword) } },
      },
    });
    const admins = await this.prisma.user.findMany({ where: { role: Role.SUPER_ADMIN, isActive: true }, select: { id: true } });
    await this.notifications.notify(admins.map((a) => ({
      userId: a.id, type: 'ENTERPRISE_SIGNUP' as const, link: '/enterprises?status=PENDING',
      title: `New sign-up: ${enterprise.name}`, body: `${adminName} (${adminEmail.toLowerCase()}) registered ${enterprise.name} and is waiting for approval.`,
    })));
    await this.activity.record({
      action: 'enterprises.register', ip, enterpriseId: enterprise.id, enterpriseName: enterprise.name,
      actor: { name: adminName, email: adminEmail.toLowerCase(), role: Role.ENTERPRISE },
      summary: `New enterprise sign-up: “${enterprise.name}” (waiting for approval)`, entityType: 'enterprise', entityId: enterprise.id,
    });
    return { id: enterprise.id, name: enterprise.name, status: enterprise.status };
  }

  /** Approve or reject a PENDING sign-up. Conditional update: a second decision gets 409. */
  async review(id: string, approve: boolean, reason?: string) {
    const { count } = await this.prisma.enterprise.updateMany({
      where: { id, status: 'PENDING' },
      data: approve ? { status: 'ACTIVE', reviewedAt: new Date(), rejectionReason: null } : { status: 'REJECTED', reviewedAt: new Date(), rejectionReason: reason },
    });
    if (count === 0) {
      const e = await this.prisma.enterprise.findUnique({ where: { id }, select: { status: true } });
      if (!e) throw new NotFoundException('Enterprise not found');
      throw new ConflictException(`This enterprise is ${e.status.toLowerCase()}, not waiting for approval`);
    }
    return this.prisma.enterprise.findUniqueOrThrow({ where: { id }, include: withCounts });
  }

  /** Removes the enterprise and all its business data, children first (orders protect sellers/products). */
  async remove(id: string) {
    const where = { enterpriseId: id };
    const [, enterprise] = await this.prisma.$transaction([
      this.prisma.order.deleteMany({ where }), // cascades items + payments
      this.prisma.enterprise.delete({ where: { id } }), // cascades users, sellers, buyers, products, notes
    ]);
    return enterprise;
  }
}

