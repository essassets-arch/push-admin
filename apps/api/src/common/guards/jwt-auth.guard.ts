import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import crypto from 'node:crypto';
import type { AdminRoleCode, PermissionCode } from '@ess-push/shared';
import { getAppEnv } from '../../config/env';
import {
  AuthenticatedAdmin,
  IS_GAME_HMAC_KEY,
  IS_PUBLIC_KEY,
} from '../decorators/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';

export const ACCESS_COOKIE_NAME = 'ess_push_access';
export const REFRESH_COOKIE_NAME = 'ess_push_refresh';
export const CSRF_COOKIE_NAME = 'ess_push_csrf';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const isGameHmac = this.reflector.getAllAndOverride<boolean>(IS_GAME_HMAC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isGameHmac) return true;

    const req = context.switchToHttp().getRequest<Request & { adminUser?: AuthenticatedAdmin }>();
    const authHeader = req.headers.authorization;
    let token: string | undefined;
    let usedCookie = false;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies?.[ACCESS_COOKIE_NAME]) {
      token = String(req.cookies[ACCESS_COOKIE_NAME]);
      usedCookie = true;
    }

    if (!token) {
      throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentication required.' });
    }

    // Enforce CSRF double-submit verification on state-mutating cookie-authenticated requests
    if (usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
      const cookieCsrf = String(req.cookies?.[CSRF_COOKIE_NAME] || '');
      const headerCsrf = String(req.headers['x-csrf-token'] || '');
      if (
        !cookieCsrf ||
        !headerCsrf ||
        cookieCsrf.length !== headerCsrf.length ||
        !crypto.timingSafeEqual(Buffer.from(cookieCsrf), Buffer.from(headerCsrf))
      ) {
        throw new ForbiddenException({ code: 'CSRF_INVALID', message: 'Security verification failed. Please refresh and try again.' });
      }
    }

    let payload: { sub: string; email: string; role: AdminRoleCode };
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: getAppEnv().JWT_ACCESS_SECRET,
      });
    } catch {
      throw new UnauthorizedException({ code: 'TOKEN_INVALID', message: 'Session expired or invalid.' });
    }

    const admin = await this.prisma.adminUser.findFirst({
      where: { id: payload.sub, deletedAt: null },
      include: {
        role: {
          include: {
            permissions: {
              include: { permission: true },
            },
          },
        },
      },
    });

    if (!admin || admin.status !== 'ACTIVE') {
      throw new UnauthorizedException({ code: 'ACCOUNT_INACTIVE', message: 'Admin account is disabled or locked.' });
    }

    req.adminUser = {
      id: admin.id,
      email: admin.email,
      fullName: admin.fullName,
      role: admin.role.code as AdminRoleCode,
      permissions: admin.role.permissions.map((rp) => rp.permission.code as PermissionCode),
    };

    return true;
  }
}
