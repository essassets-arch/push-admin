import { AppPlatform, GameStatus } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateGameDto {
  @IsString()
  @Matches(/^[a-z0-9_]{2,64}$/, { message: 'Slug must use lowercase letters, numbers, and underscores only.' })
  slug!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsString()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/)
  @MaxLength(180)
  packageId!: string;

  @IsOptional()
  @IsEnum(AppPlatform)
  platform?: AppPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  currentVersion?: string;

  @IsOptional()
  @IsEnum(GameStatus)
  status?: GameStatus;

  @IsOptional()
  @IsBoolean()
  targetingEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  defaultChannelId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9+.-]{1,40}$/)
  deepLinkScheme?: string;

  @IsOptional()
  @IsUUID()
  firebaseProjectId?: string;

  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  firebaseAppId?: string;
}

export class UpdateGameDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  currentVersion?: string;

  @IsOptional()
  @IsEnum(GameStatus)
  status?: GameStatus;

  @IsOptional()
  @IsBoolean()
  targetingEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  defaultChannelId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9+.-]{1,40}$/)
  deepLinkScheme?: string;
}

export class LinkGameFirebaseAppDto {
  @IsEnum(AppPlatform)
  platform!: AppPlatform;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  firebaseAppId!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_-]*(\.[a-zA-Z][a-zA-Z0-9_-]*)+$/)
  @MaxLength(180)
  packageName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  appleTeamId?: string;

  @IsOptional()
  @IsUUID()
  firebaseProjectId?: string;
}
