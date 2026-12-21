import { Injectable, OnModuleInit } from '@nestjs/common';
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible';
import type { Request, Response } from 'express';
import { RedisService } from '../redis/redis.service';

export function getTrustedClientIp(req: Request): string {
  const raw = req.ip || req.socket?.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '');
}

@Injectable()
export class RateLimitService implements OnModuleInit {
  private loginIpEmail!: RateLimiterRedis | RateLimiterMemory;
  private loginEmailGlobal!: RateLimiterRedis | RateLimiterMemory;
  private loginIpSpray!: RateLimiterRedis | RateLimiterMemory;
  private adminApi!: RateLimiterRedis | RateLimiterMemory;
  private installationApi!: RateLimiterRedis | RateLimiterMemory;
  private campaignSend!: RateLimiterRedis | RateLimiterMemory;

  constructor(private readonly redisService: RedisService) {}

  onModuleInit(): void {
    this.initLimiters();
  }

  private buildLimiter(
    keyPrefix: string,
    points: number,
    duration: number,
    blockDuration = 0,
    failClosedInsurance?: RateLimiterMemory,
  ): RateLimiterRedis | RateLimiterMemory {
    const client = this.redisService.getClient();
    if (client && this.redisService.isHealthy) {
      return new RateLimiterRedis({
        storeClient: client,
        keyPrefix,
        points,
        duration,
        blockDuration,
        insuranceLimiter: failClosedInsurance,
      });
    }
    return new RateLimiterMemory({ keyPrefix, points, duration, blockDuration });
  }

  private initLimiters(): void {
    const authInsurance = new RateLimiterMemory({ points: 3, duration: 60 });
    this.loginIpEmail = this.buildLimiter('rl:login:ip_email', 5, 15 * 60, 15 * 60, authInsurance);
    this.loginEmailGlobal = this.buildLimiter('rl:login:email', 20, 60 * 60, 30 * 60, authInsurance);
    this.loginIpSpray = this.buildLimiter('rl:login:ip', 50, 15 * 60, 15 * 60, authInsurance);
    this.adminApi = this.buildLimiter('rl:admin:api', 240, 60);
    this.installationApi = this.buildLimiter('rl:inst:api', 60, 60);
    this.campaignSend = this.buildLimiter('rl:campaign:send', 10, 60, 60, authInsurance);
  }

  private attachHeaders(res: Response | undefined, rlRes: RateLimiterRes, maxPoints: number): void {
    if (!res) return;
    const retrySec = Math.max(1, Math.ceil(rlRes.msBeforeNext / 1000));
    res.setHeader('Retry-After', String(retrySec));
    res.setHeader('X-RateLimit-Limit', String(maxPoints));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, rlRes.remainingPoints)));
  }

  async checkLoginLimit(ip: string, normalizedEmail: string, res?: Response): Promise<boolean> {
    const checks: Array<{ limiter: RateLimiterRedis | RateLimiterMemory; key: string; max: number }> = [
      { limiter: this.loginIpEmail, key: `${ip}:${normalizedEmail}`, max: 5 },
      { limiter: this.loginEmailGlobal, key: normalizedEmail, max: 20 },
      { limiter: this.loginIpSpray, key: ip, max: 50 },
    ];
    for (const c of checks) {
      const existing = await c.limiter.get(c.key);
      if (existing && existing.consumedPoints >= c.max) {
        this.attachHeaders(res, existing, c.max);
        return false;
      }
    }
    return true;
  }

  async recordLoginFailure(ip: string, normalizedEmail: string): Promise<void> {
    await Promise.allSettled([
      this.loginIpEmail.consume(`${ip}:${normalizedEmail}`, 1),
      this.loginEmailGlobal.consume(normalizedEmail, 1),
      this.loginIpSpray.consume(ip, 1),
    ]);
  }

  async resetLoginFailures(ip: string, normalizedEmail: string): Promise<void> {
    await this.loginIpEmail.delete(`${ip}:${normalizedEmail}`).catch(() => undefined);
  }

  async consumeAdminApi(key: string, cost = 1, res?: Response): Promise<boolean> {
    try {
      const rl = await this.adminApi.consume(key, cost);
      this.attachHeaders(res, rl, 240);
      return true;
    } catch (err) {
      if (err instanceof RateLimiterRes) {
        this.attachHeaders(res, err, 240);
      }
      return false;
    }
  }

  async consumeInstallationApi(key: string, cost = 1, res?: Response): Promise<boolean> {
    try {
      const rl = await this.installationApi.consume(key, cost);
      this.attachHeaders(res, rl, 60);
      return true;
    } catch (err) {
      if (err instanceof RateLimiterRes) {
        this.attachHeaders(res, err, 60);
      }
      return false;
    }
  }

  async consumeCampaignSend(adminId: string, res?: Response): Promise<boolean> {
    try {
      const rl = await this.campaignSend.consume(adminId, 1);
      this.attachHeaders(res, rl, 10);
      return true;
    } catch (err) {
      if (err instanceof RateLimiterRes) {
        this.attachHeaders(res, err, 10);
      }
      return false;
    }
  }
}
