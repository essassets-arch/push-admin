import { AppPlatform, StoreDownloadSource } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class StoreDownloadEntryDto {
  @IsOptional()
  @IsUUID()
  gameId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  packageId?: string;

  @IsEnum(AppPlatform)
  platform!: AppPlatform;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'reportDate must be in YYYY-MM-DD format.',
  })
  reportDate!: string;

  @IsInt()
  @Min(0)
  @Max(50_000_000)
  downloads!: number;

  @IsOptional()
  @IsEnum(StoreDownloadSource)
  source?: StoreDownloadSource;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}

export class ImportStoreDownloadsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StoreDownloadEntryDto)
  entries!: StoreDownloadEntryDto[];
}
