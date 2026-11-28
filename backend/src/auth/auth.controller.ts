import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiTags, ApiTooManyRequestsResponse } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { RegisterEnterpriseDto } from '../enterprises/enterprises.dto';
import { EnterprisesService } from '../enterprises/enterprises.service';
import type { CookieOptions, Request, Response } from 'express';
import { AuthUser, CurrentUser, Public } from '../common/auth';
import { LoginDto } from './auth.dto';
import { AuthResult, AuthService } from './auth.service';

const COOKIE = 'refresh_token';

/**
 * The refresh token lives in an httpOnly cookie: page JavaScript (and so XSS) can't read it.
 * SameSite=Strict blocks cross-site requests from sending it (CSRF); path limits it to /api/auth.
 */
const cookieOptions = (expires?: Date): CookieOptions => ({
  httpOnly: true,
  sameSite: 'strict',
  // HTTPS-only in production; COOKIE_SECURE=false lets a local http stack (docker compose) still work.
  secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : process.env.NODE_ENV === 'production',
  path: '/api/auth',
  ...(expires && { expires }),
});

/** Reads one cookie from the raw header (avoids adding cookie-parser for a single value). */
function readCookie(req: Request, name: string) {
  const pair = (req.headers.cookie ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : undefined;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private enterprises: EnterprisesService) {}

  /** Log in with email + password; returns a 15-min accessToken and sets the refresh cookie. Rate limited: 5/min per account, 50/min per IP */
  @Public() @Post('login') @HttpCode(200) @UseGuards(ThrottlerGuard)
  @ApiTooManyRequestsResponse({ description: 'Too many attempts; see the Retry-After-* header (seconds)' })
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.login(dto, req.headers['user-agent'], req.ip));
  }

  /**
   * Public: a business registers itself. It starts PENDING until a Super Admin approves it.
   * Rate limited per IP (default 20 sign-ups/hour, SIGNUP_LIMIT_PER_HOUR) to stop spam.
   */
  @Public() @Post('register-enterprise') @UseGuards(ThrottlerGuard)
  @SkipThrottle({ 'login-account': true })
  @Throttle({ 'login-ip': { limit: () => Number(process.env.SIGNUP_LIMIT_PER_HOUR || 20), ttl: 60 * 60 * 1000 } })
  @ApiTooManyRequestsResponse({ description: 'Too many sign-ups from this address; see Retry-After-*' })
  registerEnterprise(@Body() dto: RegisterEnterpriseDto, @Req() req: Request) {
    return this.enterprises.register(dto, req.ip);
  }

  /** New accessToken from the refresh cookie (the refresh token is rotated on every call) */
  @Public() @Post('refresh') @HttpCode(200) @ApiCookieAuth(COOKIE)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      return this.respond(res, await this.auth.refresh(readCookie(req, COOKIE)));
    } catch (e) {
      res.clearCookie(COOKIE, cookieOptions());
      throw e;
    }
  }

  /** Log out: revokes the session (its access tokens stop working immediately) and clears the cookie */
  @Public() @Post('logout') @HttpCode(204) @ApiNoContentResponse() @ApiCookieAuth(COOKIE)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readCookie(req, COOKIE), req.ip);
    res.clearCookie(COOKIE, cookieOptions());
  }

  /** The logged-in user (role, enterprise, seller/buyer ids) */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /** Sets the rotated cookie (if any) and returns only what the page needs: never the refresh token. */
  private respond(res: Response, r: AuthResult) {
    if (r.refreshToken) res.cookie(COOKIE, r.refreshToken, cookieOptions(r.refreshExpiresAt));
    return { accessToken: r.accessToken, user: r.user };
  }
}
