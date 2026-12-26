import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AdminRoleCode, PermissionCode } from '@ess-push/shared';

export const IS_PUBLIC_KEY = 'isPublic';
export const IS_GAME_HMAC_KEY = 'isGameHmac';
export const REQUIRED_PERMISSIONS_KEY = 'requiredPermissions';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const GameHmacAuth = () => SetMetadata(IS_GAME_HMAC_KEY, true);
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  fullName: string;
  role: AdminRoleCode;
  permissions: PermissionCode[];
}

export interface AuthenticatedGameContext {
  id: string;
  slug: string;
  name: string;
  packageId: string;
  firebaseAndroidAppId: string;
  firebaseAppId: string;
  firebaseProjectId: string;
  appPlatform?: 'ANDROID' | 'IOS';
  keyId: string;
  attestationStatus:
    | 'APP_CHECK_VERIFIED'
    | 'PLAY_INTEGRITY_VERIFIED'
    | 'HMAC_VERIFIED'
    | 'DEV_BYPASS';
  boundInstallationId?: string;
  boundInstallationUuid?: string;
}

export const CurrentAdmin = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedAdmin => {
    const req = ctx.switchToHttp().getRequest();
    return req.adminUser as AuthenticatedAdmin;
  },
);

export const CurrentGame = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedGameContext => {
    const req = ctx.switchToHttp().getRequest();
    return req.authenticatedGame as AuthenticatedGameContext;
  },
);
