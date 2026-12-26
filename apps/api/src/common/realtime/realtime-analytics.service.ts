import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type Redis from 'ioredis';
import { WebSocket, WebSocketServer } from 'ws';
import type { AdminRoleCode, PermissionCode } from '@ess-push/shared';
import { getAppEnv } from '../../config/env';
import { ACCESS_COOKIE_NAME } from '../guards/jwt-auth.guard';
import { appLogger } from '../logger/app-logger';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export type RealtimeAnalyticsEventType =
  | 'installation.registered'
  | 'installation.updated'
  | 'installation.unregistered'
  | 'delivery.updated'
  | 'telemetry.recorded'
  | 'downloads.updated';

export interface RealtimeAnalyticsEvent {
  eventType: RealtimeAnalyticsEventType;
  gameId?: string | null;
  platform?: 'ANDROID' | 'IOS' | null;
  campaignId?: string | null;
  summary: string;
  timestamp: string;
}

interface ClientSession {
  ws: WebSocket;
  adminId: string;
  adminEmail: string;
  clientIp: string;
  alive: boolean;
  filterGameId: string | null;
  filterPlatform: 'ANDROID' | 'IOS' | null;
  msgWindowStart: number;
  msgCount: number;
  abuseStrikes: number;
}

const WS_PATH = '/api/v1/ws/analytics';
const REDIS_CHANNEL = 'ess:realtime:analytics';
const MAX_PAYLOAD_BYTES = 16 * 1024; // 16 KB hard cap
const MAX_SOCKETS_PER_ADMIN = 5;
const MAX_SOCKETS_PER_IP = 25;
const HANDSHAKE_MAX_PER_MIN = 30;
const HEARTBEAT_INTERVAL_MS = 25_000;
const COALESCE_WINDOW_MS = 350;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function rejectUpgrade(socket: Duplex, statusCode: number, reason: string): void {
  try {
    socket.write(
      `HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${reason.length}\r\n\r\n${reason}`,
    );
  } catch {
    // Ignore socket write errors on already closed sockets
  } finally {
    socket.destroy();
  }
}

@Injectable()
export class RealtimeAnalyticsService implements OnApplicationBootstrap, OnModuleDestroy {
  private wss: WebSocketServer | null = null;
  private subClient: Redis | null = null;
  private subReady = false;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private coalesceTimer: NodeJS.Timeout | null = null;
  private pendingEvent: RealtimeAnalyticsEvent | null = null;

  private readonly sessions = new Set<ClientSession>();
  private readonly handshakeCounters = new Map<string, { windowStart: number; count: number }>();

  private upgradeHandler:
    | ((req: IncomingMessage, socket: Duplex, head: Buffer) => void)
    | null = null;

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  onApplicationBootstrap(): void {
    const httpServer = this.httpAdapterHost?.httpAdapter?.getHttpServer?.();
    if (!httpServer || typeof httpServer.on !== 'function') {
      return;
    }

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_PAYLOAD_BYTES,
    });

    this.upgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const urlPath = (req.url || '').split('?')[0];
      if (urlPath !== WS_PATH) {
        return;
      }
      void this.handleUpgrade(req, socket, head);
    };

    httpServer.on('upgrade', this.upgradeHandler);

    // Subscribe to Redis Pub/Sub for multi-instance fan-out when Redis is active.
    // Explicitly override lazyConnect/enableOfflineQueue inherited from mainClient!
    const baseRedis = this.redisService.getClient();
    if (baseRedis && this.redisService.isEnabled) {
      try {
        const sub = baseRedis.duplicate({
          lazyConnect: false,
          enableOfflineQueue: true,
          maxRetriesPerRequest: null,
          enableReadyCheck: false,
        });
        sub.on('error', (err) => {
          this.subReady = false;
          appLogger.warn({ err: err.message }, 'Analytics WS Redis subscriber error');
        });
        sub.on('close', () => {
          this.subReady = false;
        });
        sub.on('ready', () => {
          void sub
            .subscribe(REDIS_CHANNEL)
            .then(() => {
              this.subReady = true;
              appLogger.info({ channel: REDIS_CHANNEL }, 'Analytics WS Redis Pub/Sub subscribed.');
            })
            .catch((err) => {
              this.subReady = false;
              appLogger.warn(
                { err: err instanceof Error ? err.message : String(err) },
                'Analytics WS Redis subscribe failed; falling back to local broadcast.',
              );
            });
        });
        sub.on('message', (_channel: string, raw: string) => {
          try {
            const parsed = JSON.parse(raw) as RealtimeAnalyticsEvent;
            this.scheduleBroadcast(parsed);
          } catch {
            // Ignore malformed pubsub payload
          }
        });
        this.subClient = sub;
      } catch (err) {
        this.subReady = false;
        appLogger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'Failed to initialize Redis Pub/Sub for analytics WebSocket.',
        );
      }
    }

    // Periodic server heartbeat to reap dead/half-open client connections
    this.heartbeatTimer = setInterval(() => {
      for (const session of this.sessions) {
        if (!session.alive) {
          this.sessions.delete(session);
          session.ws.terminate();
          continue;
        }
        session.alive = false;
        try {
          session.ws.ping();
        } catch {
          this.sessions.delete(session);
          session.ws.terminate();
        }
      }
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref();

    appLogger.info({ path: WS_PATH }, 'Real-time Analytics WebSocket server attached.');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }

    const httpServer = this.httpAdapterHost?.httpAdapter?.getHttpServer?.();
    if (httpServer && this.upgradeHandler && typeof httpServer.off === 'function') {
      httpServer.off('upgrade', this.upgradeHandler);
    }

    for (const session of this.sessions) {
      try {
        session.ws.close(1001, 'Server shutting down');
      } catch {
        // Ignore close errors
      }
    }
    this.sessions.clear();

    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss?.close(() => resolve());
      });
      this.wss = null;
    }

    if (this.subClient) {
      this.subReady = false;
      await this.subClient.quit().catch(() => undefined);
      this.subClient = null;
    }
  }

  getConnectedCount(): number {
    return this.sessions.size;
  }

  /**
   * Publishes a real-time analytics invalidation event across Redis Pub/Sub (or locally if Redis is disabled).
   * Never throws into caller business logic.
   */
  publish(event: Omit<RealtimeAnalyticsEvent, 'timestamp'>): void {
    const fullEvent: RealtimeAnalyticsEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };

    const pub = this.redisService.getClient();
    if (pub && this.redisService.isEnabled && this.redisService.isHealthy && this.subReady) {
      void pub.publish(REDIS_CHANNEL, JSON.stringify(fullEvent)).catch(() => {
        this.scheduleBroadcast(fullEvent);
      });
      return;
    }

    this.scheduleBroadcast(fullEvent);
  }

  private scheduleBroadcast(event: RealtimeAnalyticsEvent): void {
    if (this.sessions.size === 0) return;

    // Coalesce bursty fan-out events within 350ms so browsers never get flooded
    if (this.pendingEvent) {
      // If multiple different games updated in the same burst, broaden scope to studio-wide (null)
      if (this.pendingEvent.gameId && event.gameId && this.pendingEvent.gameId !== event.gameId) {
        this.pendingEvent.gameId = null;
      }
      if (
        this.pendingEvent.platform &&
        event.platform &&
        this.pendingEvent.platform !== event.platform
      ) {
        this.pendingEvent.platform = null;
      }
      this.pendingEvent.eventType = event.eventType;
      this.pendingEvent.summary = event.summary;
      this.pendingEvent.timestamp = event.timestamp;
      return;
    }

    this.pendingEvent = { ...event };
    this.coalesceTimer = setTimeout(() => {
      const payload = this.pendingEvent;
      this.pendingEvent = null;
      this.coalesceTimer = null;
      if (payload) {
        this.broadcastNow(payload);
      }
    }, COALESCE_WINDOW_MS);
    this.coalesceTimer.unref();
  }

  private broadcastNow(event: RealtimeAnalyticsEvent): void {
    if (this.sessions.size === 0) return;
    const wireMessage = JSON.stringify({
      type: 'analytics.updated',
      eventType: event.eventType,
      gameId: event.gameId ?? null,
      platform: event.platform ?? null,
      campaignId: event.campaignId ?? null,
      summary: event.summary,
      timestamp: event.timestamp,
    });

    for (const session of this.sessions) {
      if (session.ws.readyState !== WebSocket.OPEN) continue;

      // Respect per-tab game/platform subscription filters when event specifies them
      if (session.filterGameId && event.gameId && session.filterGameId !== event.gameId) {
        continue;
      }
      if (session.filterPlatform && event.platform && session.filterPlatform !== event.platform) {
        continue;
      }

      try {
        session.ws.send(wireMessage);
      } catch {
        this.sessions.delete(session);
        session.ws.terminate();
      }
    }
  }

  private extractClientIp(req: IncomingMessage): string {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
    const xri = req.headers['x-real-ip'];
    if (typeof xri === 'string' && xri.trim()) {
      return xri.trim();
    }
    return req.socket?.remoteAddress || 'unknown';
  }

  private isOriginAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return true; // Non-browser / direct test clients
    const env = getAppEnv();
    const allowed = env.CORS_ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowed.includes(origin)) return true;

    const host = req.headers.host;
    if (host && (origin === `https://${host}` || origin === `http://${host}`)) {
      return true;
    }
    return false;
  }

  private allowHandshakeRate(ip: string): boolean {
    const now = Date.now();
    // Periodically prune stale IP windows
    if (this.handshakeCounters.size > 500) {
      for (const [k, v] of this.handshakeCounters.entries()) {
        if (now - v.windowStart > 60_000) this.handshakeCounters.delete(k);
      }
    }
    const entry = this.handshakeCounters.get(ip);
    if (!entry || now - entry.windowStart > 60_000) {
      this.handshakeCounters.set(ip, { windowStart: now, count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= HANDSHAKE_MAX_PER_MIN;
  }

  private async handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    if (!this.wss) {
      rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }

    if (!this.isOriginAllowed(req)) {
      rejectUpgrade(socket, 403, 'Origin Not Allowed');
      return;
    }

    const clientIp = this.extractClientIp(req);
    if (!this.allowHandshakeRate(clientIp)) {
      rejectUpgrade(socket, 429, 'Too Many Requests');
      return;
    }

    // Authenticate BEFORE upgrading WebSocket (cookie or Bearer JWT)
    let token: string | undefined;
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[ACCESS_COOKIE_NAME]) {
        token = cookies[ACCESS_COOKIE_NAME];
      }
    }

    if (!token) {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    let payload: { sub: string; email: string; role: AdminRoleCode };
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: getAppEnv().JWT_ACCESS_SECRET,
      });
    } catch {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    const admin = await this.prisma.adminUser.findFirst({
      where: { id: payload.sub, deletedAt: null },
      include: {
        role: {
          include: {
            permissions: {
              include: { permission: true },
            },
          },
        },
      },
    });

    if (!admin || admin.status !== 'ACTIVE') {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    const perms = new Set(admin.role.permissions.map((rp) => rp.permission.code as PermissionCode));
    if (!perms.has('analytics:read') && !perms.has('campaigns:read')) {
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }

    // Enforce IP & per-admin concurrent connection caps
    let ipCount = 0;
    const adminSessions: ClientSession[] = [];
    for (const s of this.sessions) {
      if (s.clientIp === clientIp) ipCount += 1;
      if (s.adminId === admin.id) adminSessions.push(s);
    }

    if (ipCount >= MAX_SOCKETS_PER_IP) {
      rejectUpgrade(socket, 429, 'Connection Limit Exceeded');
      return;
    }

    if (adminSessions.length >= MAX_SOCKETS_PER_ADMIN) {
      const oldest = adminSessions[0];
      if (oldest) {
        this.sessions.delete(oldest);
        oldest.ws.close(4008, 'Replaced by newer tab');
      }
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const session: ClientSession = {
        ws,
        adminId: admin.id,
        adminEmail: admin.email,
        clientIp,
        alive: true,
        filterGameId: null,
        filterPlatform: null,
        msgWindowStart: Date.now(),
        msgCount: 0,
        abuseStrikes: 0,
      };
      this.sessions.add(session);

      ws.on('pong', () => {
        session.alive = true;
      });

      ws.on('message', (raw) => {
        session.alive = true;
        const now = Date.now();
        if (now - session.msgWindowStart > 10_000) {
          session.msgWindowStart = now;
          session.msgCount = 0;
        }
        session.msgCount += 1;
        if (session.msgCount > 12) {
          session.abuseStrikes += 1;
          if (session.abuseStrikes >= 5) {
            this.sessions.delete(session);
            ws.close(1008, 'Rate limit exceeded');
          }
          return;
        }

        try {
          const msg = JSON.parse(raw.toString('utf8')) as {
            type?: string;
            gameId?: string | null;
            platform?: string | null;
          };

          if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', serverTime: new Date().toISOString() }));
            return;
          }

          if (msg.type === 'subscribe') {
            const gId =
              typeof msg.gameId === 'string' &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
                msg.gameId.trim(),
              )
                ? msg.gameId.trim()
                : null;
            const plat =
              msg.platform === 'ANDROID' || msg.platform === 'IOS' ? msg.platform : null;
            session.filterGameId = gId;
            session.filterPlatform = plat;
            ws.send(
              JSON.stringify({
                type: 'subscribed',
                gameId: gId,
                platform: plat,
                serverTime: new Date().toISOString(),
              }),
            );
          }
        } catch {
          // Ignore malformed control frames
        }
      });

      ws.on('close', () => {
        this.sessions.delete(session);
      });

      ws.on('error', () => {
        this.sessions.delete(session);
      });

      try {
        ws.send(
          JSON.stringify({
            type: 'connected',
            serverTime: new Date().toISOString(),
            connectedClients: this.sessions.size,
            transport: 'websocket',
          }),
        );
      } catch {
        this.sessions.delete(session);
      }
    });
  }
}
