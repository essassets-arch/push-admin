import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionCode } from '@ess-push/shared';
import {
  AuthenticatedAdmin,
  IS_GAME_HMAC_KEY,
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../decorators/auth.decorators';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const isGameHmac = this.reflector.getAllAndOverride<boolean>(IS_GAME_HMAC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic || isGameHmac) return true;

    const required = this.reflector.getAllAndOverride<PermissionCode[]>(REQUIRED_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<{ adminUser?: AuthenticatedAdmin }>();
    const admin = req.adminUser;
    if (!admin) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied.' });
    }

    const granted = new Set(admin.permissions);
    const missing = required.filter((p) => !granted.has(p));
    if (missing.length > 0) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You do not have permission to perform this action.',
      });
    }

    return true;
  }
}
