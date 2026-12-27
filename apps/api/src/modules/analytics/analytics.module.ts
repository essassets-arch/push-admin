import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { TargetingModule } from '../targeting/targeting.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { StoreDownloadsSyncService } from './store-downloads-sync.service';

@Module({
  imports: [AuditModule, TargetingModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService, StoreDownloadsSyncService],
  exports: [AnalyticsService, StoreDownloadsSyncService],
})
export class AnalyticsModule {}
