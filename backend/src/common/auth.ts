import {
  BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable,
  SetMetadata, UnauthorizedException, applyDecorators, createParamDecorator,
} from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** The authenticated user attached to every request by AuthGuard. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  enterpriseId: string | null;
  sellerId: string | null;
  buyerId: string | null;
  /** Session behind the access token (logout revokes it). */
  sessionId?: string;
}

/** Skips JWT auth; also tells Swagger the route needs no token (security: []). */
export const Public = () => applyDecorators(SetMetadata('isPublic', true), ApiOperation({ security: [] }));
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

/** Tenant filter: Super Admin sees everything, everyone else only their enterprise. */
export const tenant = (u: AuthUser) => (u.role === Role.SUPER_ADMIN ? {} : { enterpriseId: u.enterpriseId! });

/**
 * Global guard: verifies the JWT (401), re-loads its session + user so logged-out sessions and
 * deactivated users/enterprises lose access immediately, then checks @Roles (403).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, private prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('isPublic', targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    let payload: { sub: string; sid?: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Missing or invalid token');
    }
    if (!payload.sid) throw new UnauthorizedException('Missing or invalid token');

    // One query: the session (logout = revokedAt set) plus everything the request needs about the user.
    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      include: { user: { include: { seller: true, buyer: true, enterprise: true } } },
    });
    if (!session || session.userId !== payload.sub || session.revokedAt || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Session ended, please log in again');
    }
    const user = session.user;
    if (!user.isActive || (user.enterprise && user.enterprise.status !== 'ACTIVE')) {
      throw new UnauthorizedException('Account disabled');
    }
    req.user = {
      id: user.id, name: user.name, email: user.email, role: user.role,
      enterpriseId: user.enterpriseId, sellerId: user.seller?.id ?? null, buyerId: user.buyer?.id ?? null, sessionId: session.id,
    } satisfies AuthUser;

    const roles = this.reflector.getAllAndOverride<Role[]>('roles', targets);
    if (roles && !roles.includes(user.role)) throw new ForbiddenException('Insufficient role');
    return true;
  }
}

/** Enterprise a new record belongs to: Super Admin must choose one, enterprise users always get their own. */
export function ownerEnterprise(u: AuthUser, requested?: string): string {
  if (u.role !== Role.SUPER_ADMIN) return u.enterpriseId!;
  if (!requested) throw new BadRequestException('enterpriseId is required');
  return requested;
}
