import { Injectable, Logger, MessageEvent, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { Observable, Subject, filter, from, interval, map, merge, mergeMap, of, takeWhile } from 'rxjs';
import { AuthUser } from '../common/auth';
import { pageArgs, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationQueryDto } from './notifications.dto';

export interface NewNotification {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
}

const SORTS = { createdAt: (d: Prisma.SortOrder) => ({ createdAt: d }) };

/**
 * Stores notifications and pushes them to the recipient's open SSE streams.
 * ponytail: the bus is in-process (one API instance). With several instances, publish through
 * Redis pub/sub (or Postgres LISTEN/NOTIFY) instead of this Subject.
 */
@Injectable()
export class NotificationsService {
  private log = new Logger('Notifications');
  private bus = new Subject<{ userId: string; notification: unknown }>();

  constructor(private prisma: PrismaService) {}

  private heartbeatMs = () => Number(process.env.NOTIFY_HEARTBEAT_MS || 25_000);

  /**
   * Save + push. Call AFTER the business change has committed, so nobody is told about
   * something that then rolls back. Never throws: a failed notification must not fail the order.
   * The person who did the action is never notified about it.
   */
  async notify(items: NewNotification[], actorId?: string) {
    const seen = new Set<string>();
    for (const item of items) {
      if (item.userId === actorId || seen.has(item.userId)) continue;
      seen.add(item.userId);
      try {
        const notification = await this.prisma.notification.create({ data: item });
        this.bus.next({ userId: item.userId, notification });
      } catch (err) {
        this.log.error(`Could not notify ${item.userId}: ${(err as Error).message}`);
      }
    }
  }

  /**
   * Live stream for one user: a "ready" event first (the subscription is active), then each new
   * notification, plus a heartbeat that keeps proxies from closing the connection and re-checks
   * the session, so a logged-out session's stream is closed within one heartbeat.
   */
  stream(user: AuthUser): Observable<MessageEvent> {
    const notifications = this.bus.pipe(
      filter((e) => e.userId === user.id),
      map((e): MessageEvent => ({ type: 'notification', data: e.notification as object })),
    );
    const heartbeat = interval(this.heartbeatMs()).pipe(
      mergeMap(() => from(this.prisma.session.findUnique({ where: { id: user.sessionId! }, select: { revokedAt: true, expiresAt: true } }))),
      map((s): MessageEvent => (s && !s.revokedAt && s.expiresAt > new Date() ? { type: 'ping', data: {} } : { type: 'end', data: { reason: 'session ended' } })),
    );
    return merge(of<MessageEvent>({ type: 'ready', data: {} }), notifications, heartbeat).pipe(
      takeWhile((e) => e.type !== 'end', true),
    );
  }

  async list(user: AuthUser, q: NotificationQueryDto) {
    const where: Prisma.NotificationWhereInput = { userId: user.id, ...(q.unread && { readAt: null }) };
    const [page, unread] = await Promise.all([
      this.prisma.$transaction([
        this.prisma.notification.findMany({ where, ...pageArgs(q, SORTS, 'createdAt') }),
        this.prisma.notification.count({ where }),
      ]),
      this.prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    ]);
    return { ...toPage(page, q), unread };
  }

  /** Only the recipient can mark their own notification (others get 404, not 403: no existence leak). */
  async markRead(id: string, user: AuthUser) {
    const n = await this.prisma.notification.findFirst({ where: { id, userId: user.id } });
    if (!n) throw new NotFoundException('Notification not found');
    return n.readAt ? n : this.prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
  }

  async markAllRead(user: AuthUser) {
    const { count } = await this.prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
    return { marked: count };
  }
}
