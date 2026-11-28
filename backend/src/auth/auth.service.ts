import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Enterprise, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { ActivityService } from '../activity/activity.service';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './auth.dto';

const DAY = 24 * 60 * 60 * 1000;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const newRefreshToken = () => randomBytes(32).toString('base64url');

/** What login/refresh hand back. `refreshToken` is null when the cookie should be left as it is. */
export interface AuthResult {
  accessToken: string;
  refreshToken: string | null;
  refreshExpiresAt: Date;
  user: ReturnType<typeof publicUser>;
}

const publicUser = (u: User & { enterprise: Enterprise | null }) => ({
  id: u.id, name: u.name, email: u.email, role: u.role, enterpriseId: u.enterpriseId, enterpriseName: u.enterprise?.name ?? null,
});

const isUsable = (u: User & { enterprise: Enterprise | null }) => u.isActive && (!u.enterprise || u.enterprise.status === 'ACTIVE');

/**
 * Short-lived JWT access token (default 15 min) + long-lived opaque refresh token (default 7 days)
 * tied to a Session row. Logout revokes the session, which also kills its access tokens at once
 * (the guard checks the session on every request).
 */
@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService, private activity: ActivityService) {}

  private refreshDays = () => Number(process.env.REFRESH_TOKEN_DAYS || 7);
  // Two tabs can refresh at the same moment with the same cookie; the slower one is not an attack.
  private graceMs = () => Number(process.env.REFRESH_REUSE_GRACE_MS || 10_000);

  async login({ email, password }: LoginDto, userAgent?: string, ip?: string): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() }, include: { enterprise: true } });
    const actor = user ? { id: user.id, name: user.name, email: user.email, role: user.role } : { email: email.toLowerCase() };
    // Same message for unknown email and wrong password: don't leak which emails exist.
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      await this.activity.record({
        action: 'auth.login_failed', ip, actor, enterpriseId: user?.enterpriseId,
        summary: user ? `Failed login (wrong password) for ${user.email}` : `Failed login for unknown email ${email.toLowerCase()}`,
      });
      throw new UnauthorizedException('Invalid email or password');
    }
    // Correct password but the enterprise isn't approved: say so (only after the password check, so it leaks nothing).
    if (user.enterprise?.status === 'PENDING' || user.enterprise?.status === 'REJECTED') {
      await this.activity.record({ action: 'auth.login_blocked', ip, actor, enterpriseId: user.enterpriseId, summary: `Blocked login: ${user.enterprise.name} is ${user.enterprise.status.toLowerCase()}` });
      throw new ForbiddenException(user.enterprise.status === 'PENDING'
        ? `${user.enterprise.name} is waiting for approval. You can sign in as soon as a Super Admin approves it.`
        : `${user.enterprise.name}'s registration was not approved${user.enterprise.rejectionReason ? `: ${user.enterprise.rejectionReason}` : '.'}`);
    }
    if (!isUsable(user)) {
      await this.activity.record({ action: 'auth.login_blocked', ip, actor, enterpriseId: user.enterpriseId, summary: `Blocked login for disabled account ${user.email}` });
      throw new UnauthorizedException('Account is disabled');
    }

    // ponytail: expired sessions are pruned per user at login; add a scheduled cleanup if the table grows.
    await this.prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });

    const refreshToken = newRefreshToken();
    const session = await this.prisma.session.create({
      data: { userId: user.id, tokenHash: sha256(refreshToken), expiresAt: new Date(Date.now() + this.refreshDays() * DAY), userAgent: userAgent?.slice(0, 200) },
    });
    await this.activity.record({ action: 'auth.login', ip, actor, enterpriseId: user.enterpriseId, enterpriseName: user.enterprise?.name, summary: 'Logged in' });
    return { accessToken: await this.sign(user.id, session.id), refreshToken, refreshExpiresAt: session.expiresAt, user: publicUser(user) };
  }

  /** Exchange a refresh token for a new access token, rotating the refresh token. */
  async refresh(raw: string | undefined): Promise<AuthResult> {
    if (!raw) throw new UnauthorizedException('No session');
    const hash = sha256(raw);
    const now = new Date();
    const include = { user: { include: { enterprise: true } } } as const;

    const session = await this.prisma.session.findUnique({ where: { tokenHash: hash }, include });
    if (session) {
      if (session.revokedAt || session.expiresAt <= now || !isUsable(session.user)) throw new UnauthorizedException('Session expired');
      const refreshToken = newRefreshToken();
      await this.prisma.session.update({
        where: { id: session.id },
        data: { tokenHash: sha256(refreshToken), prevTokenHash: hash, rotatedAt: now, lastUsedAt: now },
      });
      return { accessToken: await this.sign(session.userId, session.id), refreshToken, refreshExpiresAt: session.expiresAt, user: publicUser(session.user) };
    }

    // Not current: is it the token we just rotated away from?
    const rotated = await this.prisma.session.findUnique({ where: { prevTokenHash: hash }, include });
    if (!rotated) throw new UnauthorizedException('Session expired');
    const benignRace = rotated.rotatedAt && now.getTime() - rotated.rotatedAt.getTime() < this.graceMs();
    if (benignRace && !rotated.revokedAt && rotated.expiresAt > now && isUsable(rotated.user)) {
      // Parallel refresh: the browser already holds the newer cookie, so only issue an access token.
      return { accessToken: await this.sign(rotated.userId, rotated.id), refreshToken: null, refreshExpiresAt: rotated.expiresAt, user: publicUser(rotated.user) };
    }
    // An old token came back after rotation: someone else has a copy. Kill the whole session.
    await this.prisma.session.update({ where: { id: rotated.id }, data: { revokedAt: now } });
    const u = rotated.user;
    await this.activity.record({
      action: 'auth.session_revoked', actor: { id: u.id, name: u.name, email: u.email, role: u.role }, enterpriseId: u.enterpriseId,
      summary: 'Session revoked: an old refresh token was reused (possible token theft)', entityType: 'session', entityId: rotated.id,
    });
    throw new UnauthorizedException('Session revoked: refresh token was reused');
  }

  /** Revoke the session behind this refresh token. Idempotent: unknown/empty tokens are fine. */
  async logout(raw: string | undefined, ip?: string) {
    if (!raw) return;
    const hash = sha256(raw);
    const session = await this.prisma.session.findFirst({
      where: { OR: [{ tokenHash: hash }, { prevTokenHash: hash }], revokedAt: null },
      include: { user: true },
    });
    if (!session) return;
    await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    const u = session.user;
    await this.activity.record({ action: 'auth.logout', ip, actor: { id: u.id, name: u.name, email: u.email, role: u.role }, enterpriseId: u.enterpriseId, summary: 'Logged out' });
  }

  private sign(userId: string, sessionId: string) {
    return this.jwt.signAsync({ sub: userId, sid: sessionId });
  }
}
