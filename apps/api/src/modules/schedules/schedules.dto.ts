import {
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreateScheduleDto {
  @IsUUID('4')
  campaignId!: string;

  @IsISO8601()
  scheduledForUtc!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  displayTimezone?: string;

  @IsOptional()
  @IsBoolean()
  confirmAllGames?: boolean;
}

export class UpdateScheduleDto {
  @IsOptional()
  @IsISO8601()
  scheduledForUtc?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  displayTimezone?: string;
}
