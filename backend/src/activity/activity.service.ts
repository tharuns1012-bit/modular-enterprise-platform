import { Injectable, Logger } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuthUser } from '../common/auth';
import { SortMap, pageArgs, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityQueryDto } from './activity.dto';

export interface ActivityEntry {
  action: string;
  summary: string;
  actor?: { id?: string | null; name?: string | null; email?: string | null; role?: Role | null } | null;
  enterpriseId?: string | null;
  enterpriseName?: string | null;
  entityType?: string;
  entityId?: string;
  meta?: Prisma.InputJsonObject;
  ip?: string;
}

/** Actor snapshot from the logged-in user. */
export const actorOf = (u: AuthUser) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

const SORTS: SortMap<Prisma.ActivityLogOrderByWithRelationInput> = {
  createdAt: (d) => ({ createdAt: d }),
  action: (d) => ({ action: d }),
  actorName: (d) => ({ actorName: { sort: d, nulls: 'last' } }),
};

@Injectable()
export class ActivityService {
  private log = new Logger('Activity');
  constructor(private prisma: PrismaService) {}

  /**
   * Write one entry. Never throws: losing an audit line must not fail the user's request.
   * ponytail: rows are kept forever; add a retention job (e.g. delete > 1 year) when the table grows.
   */
  async record(e: ActivityEntry) {
    try {
      let enterpriseName = e.enterpriseName ?? null;
      if (e.enterpriseId && !enterpriseName) {
        enterpriseName = (await this.prisma.enterprise.findUnique({ where: { id: e.enterpriseId }, select: { name: true } }))?.name ?? null;
      }
      await this.prisma.activityLog.create({
        data: {
          action: e.action,
          summary: e.summary.slice(0, 500),
          actorId: e.actor?.id ?? null,
          actorName: e.actor?.name ?? null,
          actorEmail: e.actor?.email ?? null,
          actorRole: e.actor?.role ?? null,
          enterpriseId: e.enterpriseId ?? null,
          enterpriseName,
          entityType: e.entityType,
          entityId: e.entityId,
          meta: e.meta,
          ip: e.ip,
        },
      });
    } catch (err) {
      this.log.error(`Could not record ${e.action}: ${(err as Error).message}`);
    }
  }

  async list(q: ActivityQueryDto) {
    const where: Prisma.ActivityLogWhereInput = {
      ...(q.area && { action: { startsWith: `${q.area}.` } }),
      ...(q.enterpriseId && { enterpriseId: q.enterpriseId }),
      ...(q.actorId && { actorId: q.actorId }),
      ...((q.from || q.to) && { createdAt: { ...(q.from && { gte: new Date(q.from) }), ...(q.to && { lte: new Date(q.to) }) } }),
      ...(q.search && {
        OR: [
          { summary: { contains: q.search, mode: 'insensitive' } },
          { actorName: { contains: q.search, mode: 'insensitive' } },
          { actorEmail: { contains: q.search, mode: 'insensitive' } },
          { enterpriseName: { contains: q.search, mode: 'insensitive' } },
        ],
      }),
    };
    return toPage(await this.prisma.$transaction([
      this.prisma.activityLog.findMany({ where, ...pageArgs(q, SORTS, 'createdAt') }),
      this.prisma.activityLog.count({ where }),
    ]), q);
  }
}
