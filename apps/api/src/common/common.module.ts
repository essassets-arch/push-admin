import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CryptoService } from './crypto/crypto.service';
import { GameHmacGuard } from './guards/game-hmac.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { RateLimitService } from './rate-limit/rate-limit.service';
import { RealtimeAnalyticsService } from './realtime/realtime-analytics.service';

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [
    CryptoService,
    RateLimitService,
    RealtimeAnalyticsService,
    JwtAuthGuard,
    PermissionsGuard,
    GameHmacGuard,
  ],
  exports: [
    JwtModule,
    CryptoService,
    RateLimitService,
    RealtimeAnalyticsService,
    JwtAuthGuard,
    PermissionsGuard,
    GameHmacGuard,
  ],
})
export class CommonModule {}
