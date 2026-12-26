import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { WebSocket } from 'ws';
import { createTestApp, loginAdmin, TestContext } from './helpers';

describe('09 — Real-Time Analytics WebSocket (Security + Live Push Broadcasts)', () => {
  let ctx: TestContext;
  let baseWsUrl = '';
  let superCookie = '';
  let superCsrf = '';
  let targetGameId = '';
  const testReportDate = '2026-12-21';

  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.listen(0, '127.0.0.1');
    const addr = ctx.app.getHttpServer().address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseWsUrl = `ws://127.0.0.1:${port}/api/v1/ws/analytics`;

    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    superCookie = sess.cookieHeader;
    superCsrf = sess.csrfToken;

    const g = await ctx.prisma.game.findFirstOrThrow({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true },
    });
    targetGameId = g.id;
  });

  afterAll(async () => {
    await ctx.prisma.gameStoreDownload.deleteMany({
      where: { gameId: targetGameId, reportDate: new Date(`${testReportDate}T00:00:00.000Z`) },
    });
    await ctx.app.close();
  });

  it('rejects unauthenticated WebSocket upgrades with 401 before upgrading', async () => {
    const statusCode = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(baseWsUrl);
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode || 0);
        ws.terminate();
      });
      ws.on('open', () => {
        ws.terminate();
        reject(new Error('Expected 401 rejection, but socket opened'));
      });
      ws.on('error', () => undefined);
    });

    expect(statusCode).toBe(401);
  });

  it('rejects cross-site Origin WebSocket upgrades with 403 (CSWSH protection)', async () => {
    const statusCode = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(baseWsUrl, {
        headers: {
          Cookie: superCookie,
          Origin: 'https://evil-attacker.example.com',
        },
      });
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode || 0);
        ws.terminate();
      });
      ws.on('open', () => {
        ws.terminate();
        reject(new Error('Expected 403 origin rejection, but socket opened'));
      });
      ws.on('error', () => undefined);
    });

    expect(statusCode).toBe(403);
  });

  it('authenticates via session cookie, responds to ping/subscribe, and pushes live analytics.updated events', async () => {
    const messages: Array<Record<string, unknown>> = [];
    const waiters: Array<(msg: Record<string, unknown>) => void> = [];

    const ws = await new Promise<WebSocket>((resolve, reject) => {
      const socket = new WebSocket(baseWsUrl, {
        headers: { Cookie: superCookie },
      });
      socket.on('message', (raw: Buffer) => {
        const parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        messages.push(parsed);
        for (const fn of [...waiters]) fn(parsed);
      });
      socket.on('open', () => resolve(socket));
      socket.on('error', reject);
    });

    const waitForType = (expectedType: string, timeoutMs = 4000) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const existing = messages.find((m) => m.type === expectedType);
        if (existing) {
          resolve(existing);
          return;
        }
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(onMsg);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(new Error(`Timed out waiting for WS frame type '${expectedType}'`));
        }, timeoutMs);
        const onMsg = (parsed: Record<string, unknown>) => {
          if (parsed.type === expectedType) {
            clearTimeout(timer);
            const idx = waiters.indexOf(onMsg);
            if (idx >= 0) waiters.splice(idx, 1);
            resolve(parsed);
          }
        };
        waiters.push(onMsg);
      });

    try {
      const connectedFrame = await waitForType('connected');
      expect(connectedFrame.transport).toBe('websocket');

      // Test ping -> pong
      const pongPromise = waitForType('pong');
      ws.send(JSON.stringify({ type: 'ping' }));
      const pongFrame = await pongPromise;
      expect(typeof pongFrame.serverTime).toBe('string');

      // Test subscribe -> subscribed
      const subPromise = waitForType('subscribed');
      ws.send(JSON.stringify({ type: 'subscribe', gameId: targetGameId, platform: null }));
      const subFrame = await subPromise;
      expect(subFrame.gameId).toBe(targetGameId);

      // Trigger a real backend mutation -> expect live WS broadcast
      const updatePromise = waitForType('analytics.updated', 5000);
      await request(ctx.app.getHttpServer())
        .post('/api/v1/analytics/store-downloads/import')
        .set('Cookie', superCookie)
        .set('X-CSRF-Token', superCsrf)
        .send({
          entries: [
            {
              gameId: targetGameId,
              platform: 'ANDROID',
              reportDate: testReportDate,
              downloads: 12,
              source: 'MANUAL_IMPORT',
            },
          ],
        })
        .expect(201);

      const updateFrame = await updatePromise;
      expect(updateFrame.eventType).toBe('downloads.updated');
      expect(updateFrame.gameId).toBe(targetGameId);
    } finally {
      ws.close(1000);
    }
  });
});
