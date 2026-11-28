import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { SortMap, pageArgs, toPage } from '../common/pagination';
import { hashPassword } from '../common/password';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto, UpdateUserDto, UserQueryDto } from './users.dto';

// Never return password hashes.
const publicUser = {
  id: true, name: true, email: true, role: true, isActive: true, createdAt: true, enterpriseId: true,
  enterprise: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

const SORTS: SortMap<Prisma.UserOrderByWithRelationInput> = {
  name: (d) => ({ name: d }),
  email: (d) => ({ email: d }),
  role: (d) => ({ role: d }),
  createdAt: (d) => ({ createdAt: d }),
};

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findAll(q: UserQueryDto) {
    const where: Prisma.UserWhereInput = {
      ...(q.role && { role: q.role }),
      ...(q.search && { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] }),
    };
    return toPage(await this.prisma.$transaction([
      this.prisma.user.findMany({ where, select: publicUser, ...pageArgs(q, SORTS, 'createdAt') }),
      this.prisma.user.count({ where }),
    ]), q);
  }

  async create({ password, ...dto }: CreateUserDto) {
    if (dto.role === Role.ENTERPRISE && !dto.enterpriseId) throw new BadRequestException('enterpriseId is required for ENTERPRISE users');
    return this.prisma.user.create({
      data: {
        ...dto,
        email: dto.email.toLowerCase(),
        enterpriseId: dto.role === Role.SUPER_ADMIN ? null : dto.enterpriseId,
        passwordHash: await hashPassword(password),
      },
      select: publicUser,
    });
  }

  async update(id: string, { password, ...dto }: UpdateUserDto, currentUserId: string) {
    if (id === currentUserId && dto.isActive === false) throw new BadRequestException('You cannot deactivate yourself');
    return this.prisma.user.update({
      where: { id },
      data: { ...dto, ...(password && { passwordHash: await hashPassword(password) }) },
      select: publicUser,
    });
  }

  remove(id: string, currentUserId: string) {
    if (id === currentUserId) throw new BadRequestException('You cannot delete yourself');
    return this.prisma.user.delete({ where: { id }, select: publicUser });
  }
}
