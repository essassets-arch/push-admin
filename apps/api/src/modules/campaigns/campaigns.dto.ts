import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  AppPlatform,
  CampaignPriority,
  CampaignTargetMode,
  NotificationType,
  PermissionStatus,
} from '@prisma/client';

export class SegmentFilterDto {
  @IsOptional()
  @IsEnum(AppPlatform)
  platform?: AppPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  appVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  locale?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2)
  countryCode?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  activeWithinDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  inactiveAtLeastDays?: number;

  @IsOptional()
  @IsEnum(PermissionStatus)
  permissionStatus?: PermissionStatus;
}

export class EstimateTargetDto {
  @IsOptional()
  @IsEnum(CampaignTargetMode)
  targetMode?: CampaignTargetMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  gameIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  targetInstallationIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  topicName?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SegmentFilterDto)
  segmentFilter?: SegmentFilterDto;
}

export class CreateCampaignDto {
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  name!: string;

  @IsOptional()
  @IsUUID('4')
  templateId?: string;

  @IsOptional()
  @IsEnum(NotificationType)
  notificationType?: NotificationType;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  body!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  imageUrl?: string;

  @IsOptional()
  @IsObject()
  iconConfig?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  deepLink?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  clickUrl?: string;

  @IsOptional()
  @IsObject()
  customData?: Record<string, string>;

  @IsOptional()
  @IsString()
  @MaxLength(12)
  language?: string;

  @IsOptional()
  @IsEnum(CampaignPriority)
  priority?: CampaignPriority;

  @IsOptional()
  @IsEnum(CampaignTargetMode)
  targetMode?: CampaignTargetMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  gameIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  targetInstallationIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  topicName?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SegmentFilterDto)
  segmentFilter?: SegmentFilterDto;

  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  idempotencyKey?: string;
}

export class UpdateCampaignDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  name?: string;

  @IsOptional()
  @IsEnum(NotificationType)
  notificationType?: NotificationType;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  body?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  imageUrl?: string | null;

  @IsOptional()
  @IsObject()
  iconConfig?: Record<string, unknown> | null;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  deepLink?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  clickUrl?: string | null;

  @IsOptional()
  @IsObject()
  customData?: Record<string, string>;

  @IsOptional()
  @IsString()
  @MaxLength(12)
  language?: string;

  @IsOptional()
  @IsEnum(CampaignPriority)
  priority?: CampaignPriority;

  @IsOptional()
  @IsEnum(CampaignTargetMode)
  targetMode?: CampaignTargetMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  gameIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  targetInstallationIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  topicName?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SegmentFilterDto)
  segmentFilter?: SegmentFilterDto | null;
}

export class SendCampaignDto {
  @IsOptional()
  @IsBoolean()
  confirmAllGames?: boolean;
}

export class TestCampaignDto {
  @IsUUID('4')
  installationId!: string;
}
