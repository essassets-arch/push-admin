import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { getAppEnv } from '../../config/env';
import { appLogger } from '../logger/app-logger';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client: Redis | null = null;
  private bullConnection: Redis | null = null;
  private readonly memoryNonces = new Map<string, number>();
  private readonly memoryLocks = new Map<string, number>();
  private redisHealthy = false;

  get isEnabled(): boolean {
    return !getAppEnv().REDIS_DISABLED && this.client !== null;
  }

  get isHealthy(): boolean {
    return this.redisHealthy;
  }

  getClient(): Redis | null {
    return this.client;
  }

  getBullConnection(): Redis | null {
    return this.bullConnection;
  }

  async onModuleInit(): Promise<void> {
    const env = getAppEnv();
    if (env.REDIS_DISABLED) {
      appLogger.warn('Redis disabled via REDIS_DISABLED=true (non-production local mode only).');
      return;
    }

    const commonOpts = {
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => (times > 3 ? null : Math.min(times * 200, 1000)),
    };

    const mainClient = new Redis(env.REDIS_URL, { ...commonOpts, maxRetriesPerRequest: 1 });
    mainClient.on('error', (err) => {
      this.redisHealthy = false;
      appLogger.warn({ err: err.message }, 'Redis client connection error');
    });
    mainClient.on('ready', () => {
      this.redisHealthy = true;
    });

    try {
      await mainClient.connect();
      await mainClient.ping();
      this.client = mainClient;
      this.redisHealthy = true;

      const bullClient = new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      });
      bullClient.on('error', (err) => {
        appLogger.warn({ err: err.message }, 'BullMQ Redis connection error');
      });
      this.bullConnection = bullClient;
      appLogger.info('Connected to Redis (BullMQ + distributed rate limits active).');
    } catch (err) {
      mainClient.disconnect();
      if (env.NODE_ENV === 'production') {
        throw new Error(`Redis connection failed in production: ${err instanceof Error ? err.message : String(err)}`);
      }
      appLogger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Redis unavailable in local dev/test; falling back to bounded local nonces/locks.',
      );
      this.client = null;
      this.bullConnection = null;
      this.redisHealthy = false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.bullConnection) {
      await this.bullConnection.quit().catch(() => undefined);
      this.bullConnection = null;
    }
    if (this.client) {
      await this.client.quit().catch(() => undefined);
      this.client = null;
    }
  }

  async ping(): Promise<boolean> {
    if (!this.client) return false;
    try {
      const pong = await this.client.ping();
      this.redisHealthy = pong === 'PONG';
      return this.redisHealthy;
    } catch {
      this.redisHealthy = false;
      return false;
    }
  }

  /**
   * Returns true if nonce was newly recorded; false if already seen (replay attack!).
   */
  async consumeNonceOnce(key: string, ttlSec: number): Promise<boolean> {
    if (this.client && this.redisHealthy) {
      const res = await this.client.set(`nonce:${key}`, '1', 'EX', ttlSec, 'NX');
      return res === 'OK';
    }
    const now = Date.now();
    for (const [k, exp] of this.memoryNonces.entries()) {
      if (exp <= now) this.memoryNonces.delete(k);
    }
    if (this.memoryNonces.has(key)) return false;
    this.memoryNonces.set(key, now + ttlSec * 1000);
    return true;
  }

  async acquireLock(key: string, ttlSec: number): Promise<boolean> {
    if (this.client && this.redisHealthy) {
      const res = await this.client.set(`lock:${key}`, '1', 'EX', ttlSec, 'NX');
      return res === 'OK';
    }
    const now = Date.now();
    const existing = this.memoryLocks.get(key);
    if (existing && existing > now) return false;
    this.memoryLocks.set(key, now + ttlSec * 1000);
    return true;
  }

  async releaseLock(key: string): Promise<void> {
    if (this.client && this.redisHealthy) {
      await this.client.del(`lock:${key}`).catch(() => undefined);
      return;
    }
    this.memoryLocks.delete(key);
  }
}
