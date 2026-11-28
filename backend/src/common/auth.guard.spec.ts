import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthGuard, AuthUser, ownerEnterprise, tenant } from './auth';

/**
 * The global guard with fake JWT / database / route metadata, so every 401/403 branch is exercised
 * without a server or a database.
 */
const future = new Date(Date.now() + 3_600_000);
const baseUser = { id: 'u1', name: 'Ravi', email: 'ravi@acme.com', role: Role.SELLER, isActive: true, enterpriseId: 'e1', enterprise: { status: 'ACTIVE' }, seller: { id: 's1' }, buyer: null };
const goodSession = { id: 'sess1', userId: 'u1', revokedAt: null, expiresAt: future, user: baseUser };

function setup({ isPublic = false, roles, session = goodSession as any, payload = { sub: 'u1', sid: 'sess1' } as any }: { isPublic?: boolean; roles?: Role[]; session?: any; payload?: any } = {}) {
  const reflector = { getAllAndOverride: (key: string) => (key === 'isPublic' ? isPublic : roles) };
  const jwt = { verifyAsync: async (t: string) => { if (t !== 'good-token') throw new Error('bad'); return payload; } };
  const prisma = { session: { findUnique: async () => session } };
  const guard = new AuthGuard(reflector as any, jwt as any, prisma as any);
  const run = (authorization?: string) => {
    const req: any = { headers: authorization ? { authorization } : {} };
    const ctx: any = { getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => req }) };
    return guard.canActivate(ctx).then((ok) => ({ ok, req }));
  };
  return { run };
}

describe('AuthGuard', () => {
  it('lets public routes through without a token', async () => {
    expect((await setup({ isPublic: true }).run()).ok).toBe(true);
  });

  it('401 when the token is missing, invalid, or has no session id', async () => {
    await expect(setup().run()).rejects.toThrow(UnauthorizedException);
    await expect(setup().run('Bearer forged')).rejects.toThrow('Missing or invalid token');
    await expect(setup({ payload: { sub: 'u1' } }).run('Bearer good-token')).rejects.toThrow(UnauthorizedException);
  });

  it('401 when the session is logged out, expired, unknown, or belongs to someone else', async () => {
    for (const session of [
      { ...goodSession, revokedAt: new Date() },
      { ...goodSession, expiresAt: new Date(Date.now() - 1000) },
      null,
      { ...goodSession, userId: 'someone-else' },
    ]) {
      await expect(setup({ session }).run('Bearer good-token')).rejects.toThrow('Session ended, please log in again');
    }
  });

  it('401 when the user or their enterprise is disabled (even with a valid session)', async () => {
    await expect(setup({ session: { ...goodSession, user: { ...baseUser, isActive: false } } }).run('Bearer good-token')).rejects.toThrow('Account disabled');
    for (const status of ['INACTIVE', 'PENDING', 'REJECTED']) {
      await expect(setup({ session: { ...goodSession, user: { ...baseUser, enterprise: { status } } } }).run('Bearer good-token')).rejects.toThrow('Account disabled');
    }
  });

  it('403 when the role is not allowed on the route', async () => {
    await expect(setup({ roles: [Role.SUPER_ADMIN, Role.ENTERPRISE] }).run('Bearer good-token')).rejects.toThrow(ForbiddenException);
  });

  it('passes and attaches the user (with seller id and session id) when everything checks out', async () => {
    const { ok, req } = await setup({ roles: [Role.SELLER] }).run('Bearer good-token');
    expect(ok).toBe(true);
    expect(req.user).toEqual({ id: 'u1', name: 'Ravi', email: 'ravi@acme.com', role: 'SELLER', enterpriseId: 'e1', sellerId: 's1', buyerId: null, sessionId: 'sess1' });
  });
});

describe('enterprise isolation helpers', () => {
  const u = (role: Role, enterpriseId: string | null = 'e1') => ({ id: 'x', name: 'x', email: 'x', role, enterpriseId, sellerId: null, buyerId: null }) as AuthUser;

  it('tenant(): everyone but Super Admin is pinned to their enterprise', () => {
    expect(tenant(u(Role.ENTERPRISE))).toEqual({ enterpriseId: 'e1' });
    expect(tenant(u(Role.SELLER))).toEqual({ enterpriseId: 'e1' });
    expect(tenant(u(Role.SUPER_ADMIN, null))).toEqual({});
  });

  it('ownerEnterprise(): enterprise users can never create data in another enterprise', () => {
    expect(ownerEnterprise(u(Role.ENTERPRISE), 'someone-elses-enterprise')).toBe('e1');
    expect(ownerEnterprise(u(Role.SUPER_ADMIN, null), 'e2')).toBe('e2');
    expect(() => ownerEnterprise(u(Role.SUPER_ADMIN, null))).toThrow('enterpriseId is required');
  });
});
