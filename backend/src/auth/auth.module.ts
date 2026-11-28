import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EnterprisesModule } from '../enterprises/enterprises.module';

const MINUTE = 60_000;
const email = (req: Record<string, any>) => String(req.body?.email ?? '').trim().toLowerCase();

/**
 * Rate limits, only where ThrottlerGuard is used: POST /auth/login (both limits) and
 * POST /auth/register-enterprise (per-IP only, overridden to sign-ups per hour).
 * - per account: stops password guessing on one email (keyed by IP + email, so an attacker
 *   can't lock a real user out from a different network)
 * - per IP: stops one machine spraying many accounts
 * ponytail: in-memory counters = one API instance; use Redis storage when running several.
 */
@Module({
  imports: [
    EnterprisesModule,
    // Async factory: runs after main.ts has loaded .env (a plain forRoot() would read env at import time).
    ThrottlerModule.forRootAsync({
      useFactory: () => ({
        throttlers: [
          { name: 'login-account', ttl: MINUTE, limit: Number(process.env.LOGIN_LIMIT_PER_ACCOUNT || 5), getTracker: (req) => `${req.ip}|${email(req)}` },
          { name: 'login-ip', ttl: MINUTE, limit: Number(process.env.LOGIN_LIMIT_PER_IP || 50), getTracker: (req) => req.ip },
        ],
        errorMessage: (ctx, d) => `Too many ${ctx.getHandler().name === 'registerEnterprise' ? 'sign-ups from this network' : 'login attempts'}. Try again in ${d.timeToBlockExpire} seconds.`,
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
