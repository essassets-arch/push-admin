import { NotificationEventType } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class IngestNotificationEventDto {
  @IsUUID()
  campaignId!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(64)
  installationUuid!: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  packageName?: string;

  @IsEnum(NotificationEventType)
  eventType!: NotificationEventType;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  payloadVersion?: string;

  @IsOptional()
  @IsDateString()
  occurredAtUtc?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  notificationId?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, string | number | boolean>;
}
