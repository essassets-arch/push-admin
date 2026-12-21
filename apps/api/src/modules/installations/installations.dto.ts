import {
  AppPlatform,
  AttestationStatus,
  PermissionStatus,
  RegistrationIdentifierType,
} from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterInstallationDto {
  @IsString()
  @MinLength(16)
  @MaxLength(64)
  installationUuid!: string;

  /**
   * Legacy field (`packageId`) or Unity UPM field (`packageName`) — at least one required and validated against authenticated game.
   */
  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/)
  @MaxLength(180)
  packageId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/)
  @MaxLength(180)
  packageName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  firebaseProjectId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  firebaseAppId?: string;

  /**
   * Explicit registration type (`FID` vs `FCM_TOKEN`). Defaults to `FCM_TOKEN` ONLY when legacy `fcmToken` is supplied.
   */
  @IsOptional()
  @IsEnum(RegistrationIdentifierType)
  registrationType?: RegistrationIdentifierType;

  @IsOptional()
  @IsEnum(RegistrationIdentifierType)
  identifierType?: RegistrationIdentifierType;

  /**
   * Unity UPM field carrying the active Firebase Installation ID (`FID`) or FCM Registration Token (`FCM_TOKEN`).
   */
  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(512)
  installationId?: string;

  /**
   * Legacy FCM token field (only valid for `FCM_TOKEN` registrations).
   */
  @IsOptional()
  @IsString()
  @MinLength(20)
  @MaxLength(512)
  fcmToken?: string;

  @IsOptional()
  @IsEnum(AppPlatform)
  platform?: AppPlatform;

  @IsString()
  @MinLength(1)
  @MaxLength(32)
  appVersion!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  sdkVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  osVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(96)
  deviceModel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  locale?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  countryCode?: string;

  @IsOptional()
  @IsEnum(PermissionStatus)
  permissionStatus?: PermissionStatus;

  @IsOptional()
  @IsEnum(PermissionStatus)
  notificationPermission?: PermissionStatus;
}

export class RefreshTokenDto {
  @IsString()
  @MinLength(16)
  @MaxLength(64)
  installationUuid!: string;

  @IsOptional()
  @IsEnum(RegistrationIdentifierType)
  registrationType?: RegistrationIdentifierType;

  @IsOptional()
  @IsEnum(RegistrationIdentifierType)
  identifierType?: RegistrationIdentifierType;

  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(512)
  installationId?: string;

  @IsOptional()
  @IsString()
  @MinLength(20)
  @MaxLength(512)
  fcmToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  appVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  sdkVersion?: string;

  @IsOptional()
  @IsEnum(PermissionStatus)
  permissionStatus?: PermissionStatus;

  @IsOptional()
  @IsEnum(PermissionStatus)
  notificationPermission?: PermissionStatus;
}

export class HeartbeatInstallationDto {
  @IsString()
  @MinLength(16)
  @MaxLength(64)
  installationUuid!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  appVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  sdkVersion?: string;

  @IsOptional()
  @IsEnum(PermissionStatus)
  permissionStatus?: PermissionStatus;

  @IsOptional()
  @IsEnum(PermissionStatus)
  notificationPermission?: PermissionStatus;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}

export class RevokeInstallationDto {
  @IsString()
  @MinLength(16)
  @MaxLength(64)
  installationUuid!: string;
}

export class SyncTopicsDto {
  @IsString()
  @MinLength(16)
  @MaxLength(64)
  installationUuid!: string;

  @IsArray()
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  subscribedTopics!: string[];
}

export class AdminToggleInstallationDto {
  @IsBoolean()
  disabled!: boolean;
}

export type InstallationAdminFilterIdentifierType = RegistrationIdentifierType;
export type InstallationAdminFilterAttestationStatus = AttestationStatus;
