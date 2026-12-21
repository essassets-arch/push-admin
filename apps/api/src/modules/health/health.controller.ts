import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { getAppEnv } from '../../config/env';
import { DeliveryService } from '../delivery/delivery.service';
import { FirebaseMessagingService } from '../firebase/firebase-messaging.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly deliveryService: DeliveryService,
    private readonly firebaseMessaging: FirebaseMessagingService,
  ) {}

  @Get()
  @Public()
  liveness() {
    return {
      status: 'ok',
      service: 'ess-push-api',
      timestampUtc: new Date().toISOString(),
    };
  }

  @Get('ready')
  @Public()
  async readiness() {
    let dbOk = false;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }

    const env = getAppEnv();
    const redisOk = env.REDIS_DISABLED ? true : await this.redisService.ping();
    const firebase = this.firebaseMessaging.getStatus();
    const queues = this.deliveryService.getQueueStatus();

    const ready = dbOk && (env.NODE_ENV !== 'production' || redisOk);
    const payload = {
      status: ready ? 'ready' : 'degraded',
      timestampUtc: new Date().toISOString(),
      dependencies: {
        database: dbOk ? 'ok' : 'down',
        redis: env.REDIS_DISABLED ? 'disabled_local' : redisOk ? 'ok' : 'unavailable',
        bullmq: queues.bullmqActive ? 'active' : 'inline_fallback',
        firebaseAdmin: firebase.initialized ? 'initialized' : 'not_initialized',
        fcmDryRun: firebase.dryRun,
      },
    };

    if (!ready) {
      throw new ServiceUnavailableException(payload);
    }
    return payload;
  }
}
