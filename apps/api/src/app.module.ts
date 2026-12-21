import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { CommonModule } from './common/common.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { PrismaModule } from './common/prisma/prisma.module';
import { RedisModule } from './common/redis/redis.module';
import { AdminsModule } from './modules/admins/admins.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { CampaignsModule } from './modules/campaigns/campaigns.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { EventsModule } from './modules/events/events.module';
import { FirebaseModule } from './modules/firebase/firebase.module';
import { GamesModule } from './modules/games/games.module';
import { HealthModule } from './modules/health/health.module';
import { InstallationsModule } from './modules/installations/installations.module';
import { MediaModule } from './modules/media/media.module';
import { SchedulesModule } from './modules/schedules/schedules.module';
import { TargetingModule } from './modules/targeting/targeting.module';
import { TemplatesModule } from './modules/templates/templates.module';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    CommonModule,
    AuditModule,
    FirebaseModule,
    TargetingModule,
    DeliveryModule,
    AuthModule,
    GamesModule,
    InstallationsModule,
    CampaignsModule,
    SchedulesModule,
    TemplatesModule,
    EventsModule,
    AnalyticsModule,
    AdminsModule,
    MediaModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
  ],
})
export class AppModule {}
