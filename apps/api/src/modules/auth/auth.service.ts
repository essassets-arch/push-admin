import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { AdminRoleCode, PermissionCode } from '@ess-push/shared';
import { getAppEnv } from '../../config/env';
import { CryptoService } from '../../common/crypto/crypto.service';
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from '../../common/guards/jwt-auth.guard';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getTrustedClientIp, RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { AuditService } from '../audit/audit.service';
import { LoginDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly cryptoService: CryptoService,
    private readonly rateLimitService: RateLimitService,
    private readonly auditService: AuditService,
  ) {}

  private setAuthCookies(
    res: Response,
    accessToken: string,
    refreshToken: string,
    csrfToken: string,
    rememberMe = true,
  ): void {
    const env = getAppEnv();
    const baseOpts = {
      secure: env.COOKIE_SECURE,
      sameSite: 'lax' as const,
      path: '/',
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    };

    res.cookie(ACCESS_COOKIE_NAME, accessToken, {
      ...baseOpts,
      httpOnly: true,
      maxAge: env.JWT_ACCESS_TTL_SEC * 1000,
    });
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      ...baseOpts,
      httpOnly: true,
      maxAge: (rememberMe ? env.JWT_REFRESH_TTL_SEC : 86400) * 1000,
    });
    res.cookie(CSRF_COOKIE_NAME, csrfToken, {
      ...baseOpts,
      httpOnly: false,
      maxAge: (rememberMe ? env.JWT_REFRESH_TTL_SEC : 86400) * 1000,
    });
  }

  private clearAuthCookies(res: Response): void {
    const env = getAppEnv();
    const baseOpts = {
      path: '/',
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    };
    res.clearCookie(ACCESS_COOKIE_NAME, baseOpts);
    res.clearCookie(REFRESH_COOKIE_NAME, baseOpts);
    res.clearCookie(CSRF_COOKIE_NAME, baseOpts);
  }

  async login(dto: LoginDto, req: Request & { requestId?: string }, res: Response) {
    const email = dto.email.trim().toLowerCase();
    const ip = getTrustedClientIp(req);
    const ua = String(req.headers['user-agent'] || '');

    const allowed = await this.rateLimitService.checkLoginLimit(ip, email, res);
    if (!allowed) {
      throw new HttpException(
        { code: 'TOO_MANY_LOGIN_ATTEMPTS', message: 'Too many failed sign-in attempts. Please wait and try again.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const admin = await this.prisma.adminUser.findFirst({
      where: { email, deletedAt: null },
      include: {
        role: {
          include: { permissions: { include: { permission: true } } },
        },
      },
    });

    if (!admin) {
      await this.rateLimitService.recordLoginFailure(ip, email);
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    }

    if (admin.status === 'DISABLED') {
      throw new ForbiddenException({ code: 'ACCOUNT_DISABLED', message: 'This admin account is disabled.' });
    }

    if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
      throw new HttpException(
        { code: 'ACCOUNT_LOCKED', message: 'Account is temporarily locked due to repeated failed sign-ins.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const validPassword = await argon2.verify(admin.passwordHash, dto.password).catch(() => false);
    if (!validPassword) {
      await this.rateLimitService.recordLoginFailure(ip, email);
      const nextFails = admin.failedLoginCount + 1;
      const lockMinutes = nextFails >= 15 ? 24 * 60 : nextFails >= 10 ? 60 : nextFails >= 5 ? 15 : 0;
      await this.prisma.adminUser.update({
        where: { id: admin.id },
        data: {
          failedLoginCount: nextFails,
          lockedUntil: lockMinutes > 0 ? new Date(Date.now() + lockMinutes * 60_000) : null,
        },
      });
      await this.auditService.log({
        actorAdminId: admin.id,
        actorEmail: admin.email,
        actorRole: admin.role.code,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'admin_user',
        resourceId: admin.id,
        afterJson: { failedLoginCount: nextFails, lockedMinutes: lockMinutes },
        ip,
        userAgent: ua,
        requestId: req.requestId,
      });
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    }

    await this.rateLimitService.resetLoginFailures(ip, email);
    const env = getAppEnv();
    const familyId = crypto.randomUUID();
    const rawRefresh = this.cryptoService.generateRandomToken(48);
    const refreshHash = this.cryptoService.sha256Hex(rawRefresh);
    const csrfToken = this.cryptoService.generateRandomToken(24);
    const refreshTtlSec = dto.rememberMe === false ? 86400 : env.JWT_REFRESH_TTL_SEC;

    const accessToken = await this.jwtService.signAsync(
      { sub: admin.id, email: admin.email, role: admin.role.code },
      { secret: env.JWT_ACCESS_SECRET, expiresIn: env.JWT_ACCESS_TTL_SEC },
    );

    await this.prisma.$transaction([
      this.prisma.adminUser.update({
        where: { id: admin.id },
        data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
      }),
      this.prisma.adminRefreshToken.create({
        data: {
          adminUserId: admin.id,
          familyId,
          tokenHash: refreshHash,
          expiresAt: new Date(Date.now() + refreshTtlSec * 1000),
          ipHash: this.cryptoService.sha256Hex(ip),
          userAgentHash: ua ? this.cryptoService.sha256Hex(ua) : null,
        },
      }),
    ]);

    this.setAuthCookies(res, accessToken, rawRefresh, csrfToken, dto.rememberMe !== false);

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role.code,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'admin_user',
      resourceId: admin.id,
      ip,
      userAgent: ua,
      requestId: req.requestId,
    });

    return {
      admin: {
        id: admin.id,
        email: admin.email,
        fullName: admin.fullName,
        role: admin.role.code as AdminRoleCode,
        permissions: admin.role.permissions.map((rp) => rp.permission.code as PermissionCode),
      },
      csrfToken,
    };
  }

  async refresh(req: Request & { requestId?: string }, res: Response) {
    const rawRefresh = String(req.cookies?.[REFRESH_COOKIE_NAME] || '');
    if (!rawRefresh) {
      throw new UnauthorizedException({ code: 'REFRESH_MISSING', message: 'Refresh session not found.' });
    }

    const tokenHash = this.cryptoService.sha256Hex(rawRefresh);
    const stored = await this.prisma.adminRefreshToken.findUnique({
      where: { tokenHash },
      include: {
        adminUser: {
          include: {
            role: { include: { permissions: { include: { permission: true } } } },
          },
        },
      },
    });

    if (!stored || stored.adminUser.deletedAt !== null || stored.adminUser.status !== 'ACTIVE') {
      this.clearAuthCookies(res);
      throw new UnauthorizedException({ code: 'REFRESH_INVALID', message: 'Session is no longer valid.' });
    }

    // Refresh token reuse detection -> immediately revoke entire token family!
    if (stored.usedAt !== null || stored.revokedAt !== null) {
      await this.prisma.adminRefreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      this.clearAuthCookies(res);
      await this.auditService.log({
        actorAdminId: stored.adminUserId,
        actorEmail: stored.adminUser.email,
        actorRole: stored.adminUser.role.code,
        action: 'AUTH_REFRESH_REUSE_REVOKED',
        resourceType: 'admin_session_family',
        resourceId: stored.familyId,
        ip: getTrustedClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        requestId: req.requestId,
      });
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSED',
        message: 'Session was revoked for security. Please sign in again.',
      });
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      this.clearAuthCookies(res);
      throw new UnauthorizedException({ code: 'REFRESH_EXPIRED', message: 'Session expired. Please sign in again.' });
    }

    const env = getAppEnv();
    const nextRawRefresh = this.cryptoService.generateRandomToken(48);
    const nextRefreshHash = this.cryptoService.sha256Hex(nextRawRefresh);
    const nextCsrf = this.cryptoService.generateRandomToken(24);
    const nextAccess = await this.jwtService.signAsync(
      { sub: stored.adminUser.id, email: stored.adminUser.email, role: stored.adminUser.role.code },
      { secret: env.JWT_ACCESS_SECRET, expiresIn: env.JWT_ACCESS_TTL_SEC },
    );

    await this.prisma.$transaction([
      this.prisma.adminRefreshToken.update({
        where: { id: stored.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.adminRefreshToken.create({
        data: {
          adminUserId: stored.adminUserId,
          familyId: stored.familyId,
          tokenHash: nextRefreshHash,
          expiresAt: new Date(Date.now() + env.JWT_REFRESH_TTL_SEC * 1000),
          ipHash: this.cryptoService.sha256Hex(getTrustedClientIp(req)),
          userAgentHash: req.headers['user-agent']
            ? this.cryptoService.sha256Hex(String(req.headers['user-agent']))
            : null,
        },
      }),
    ]);

    this.setAuthCookies(res, nextAccess, nextRawRefresh, nextCsrf, true);

    return {
      admin: {
        id: stored.adminUser.id,
        email: stored.adminUser.email,
        fullName: stored.adminUser.fullName,
        role: stored.adminUser.role.code as AdminRoleCode,
        permissions: stored.adminUser.role.permissions.map((rp) => rp.permission.code as PermissionCode),
      },
      csrfToken: nextCsrf,
    };
  }

  async logout(req: Request & { requestId?: string }, res: Response) {
    const rawRefresh = String(req.cookies?.[REFRESH_COOKIE_NAME] || '');
    if (rawRefresh) {
      const tokenHash = this.cryptoService.sha256Hex(rawRefresh);
      const stored = await this.prisma.adminRefreshToken.findUnique({
        where: { tokenHash },
        include: { adminUser: { include: { role: true } } },
      });
      if (stored) {
        await this.prisma.adminRefreshToken.updateMany({
          where: { familyId: stored.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await this.auditService.log({
          actorAdminId: stored.adminUserId,
          actorEmail: stored.adminUser.email,
          actorRole: stored.adminUser.role.code,
          action: 'AUTH_LOGOUT',
          resourceType: 'admin_session_family',
          resourceId: stored.familyId,
          ip: getTrustedClientIp(req),
          userAgent: String(req.headers['user-agent'] || ''),
          requestId: req.requestId,
        });
      }
    }
    this.clearAuthCookies(res);
    return { ok: true };
  }
}
