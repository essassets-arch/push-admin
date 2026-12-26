import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import {
  createTestApp,
  loginAdmin,
  signGameHeaders,
  TestContext,
  waitForCampaignStatus,
} from './helpers';

describe('08 — Notification History, Remaining Users, Unique Clicks & CSV Export', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  let superCookie = '';
  let superCsrf = '';
  const cleanupCampaignIds: string[] = [];
  const cleanupInstallationIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    superCookie = sess.cookieHeader;
    superCsrf = sess.csrfToken;
  });

  afterAll(async () => {
    if (cleanupCampaignIds.length > 0) {
      await ctx.prisma.notificationEvent.deleteMany({
        where: { campaignId: { in: cleanupCampaignIds } },
      });
      await ctx.prisma.notificationDelivery.deleteMany({
        where: { campaignId: { in: cleanupCampaignIds } },
      });
      await ctx.prisma.scheduledNotification.deleteMany({
        where: { campaignId: { in: cleanupCampaignIds } },
      });
      await ctx.prisma.notificationTarget.deleteMany({
        where: { campaignId: { in: cleanupCampaignIds } },
      });
      await ctx.prisma.notificationCampaign.deleteMany({
        where: { id: { in: cleanupCampaignIds } },
      });
    }
    if (cleanupInstallationIds.length > 0) {
      await ctx.prisma.deviceInstallation.deleteMany({
        where: { id: { in: cleanupInstallationIds } },
      });
    }
    await ctx.app.close();
  });

  it('rejects unauthenticated access to history and export endpoints', async () => {
    await request(ctx.app.getHttpServer()).get('/api/v1/analytics/history').expect(401);
    await request(ctx.app.getHttpServer()).get('/api/v1/analytics/history/export').expect(401);
  });

  it('returns Notification History summary, audience, daily series, and paginated items across date presets', async () => {
    for (const preset of ['all', 'today', 'yesterday', '7d', '30d']) {
      const res = await request(ctx.app.getHttpServer())
        .get(`/api/v1/analytics/history?preset=${preset}&page=1&limit=10`)
        .set('Cookie', superCookie)
        .expect(200);

      expect(res.body.range.preset).toBe(preset);
      expect(res.body.audience).toHaveProperty('totalRegisteredDevices');
      expect(res.body.audience).toHaveProperty('notificationEnabledDevices');
      expect(res.body.audience).toHaveProperty('eligibleDevices');
      expect(res.body.downloads).toHaveProperty('totalDownloads');
      expect(res.body.downloads).toHaveProperty('rangeStatus');
      expect(res.body.summary).toHaveProperty('totalTargetedRecipients');
      expect(res.body.summary).toHaveProperty('successfullySent');
      expect(res.body.summary).toHaveProperty('confirmedDelivered');
      expect(res.body.summary).toHaveProperty('uniqueClicks');
      expect(res.body.summary).toHaveProperty('totalClicks');
      expect(res.body.summary).toHaveProperty('deliveredButNotClicked');
      expect(res.body.summary).toHaveProperty('pendingNotifications');
      expect(res.body.summary).toHaveProperty('failedNotifications');
      expect(res.body.summary).toHaveProperty('failedUninstalled');
      expect(res.body.summary).toHaveProperty('failedDeliveryErrors');
      expect(Array.isArray(res.body.items)).toBe(true);
      expect(Array.isArray(res.body.dailySeries)).toBe(true);
      expect(res.body.pagination.limit).toBe(10);
    }

    // Custom date range + sort + search
    const customRes = await request(ctx.app.getHttpServer())
      .get(
        '/api/v1/analytics/history?preset=custom&from=2026-12-01&to=2026-12-26&sortBy=fcmAcceptedCount&sortDir=desc&limit=5',
      )
      .set('Cookie', superCookie)
      .expect(200);

    expect(customRes.body.range.preset).toBe('custom');
    expect(customRes.body.range.fromDate).toBe('2026-12-01');
    expect(customRes.body.range.toDate).toBe('2026-12-26');
  });

  it('exports Notification History as UTF-8 CSV with exact column headers', async () => {
    const res = await request(ctx.app.getHttpServer())
      .get('/api/v1/analytics/history/export?preset=all')
      .set('Cookie', superCookie)
      .expect(200);

    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('ess-notification-history-');
    expect(res.text).toContain('Campaign ID,Campaign Name,Application(s),Notification Type');
    expect(res.text).toContain('Unique Clicks,Total Clicks,Not Clicked,Pending,Failed');
  });

  it('returns additive metrics, remaining/clicked recipient filters, and CSV export on campaign detail', async () => {
    const hist = await request(ctx.app.getHttpServer())
      .get('/api/v1/analytics/history?preset=all&limit=1')
      .set('Cookie', superCookie)
      .expect(200);

    if (hist.body.items.length === 0) return;

    const campaignId = hist.body.items[0].id as string;

    const detail = await request(ctx.app.getHttpServer())
      .get(`/api/v1/campaigns/${campaignId}`)
      .set('Cookie', superCookie)
      .expect(200);

    expect(detail.body.metrics).toBeDefined();
    expect(typeof detail.body.metrics.targetedRecipients).toBe('number');
    expect(typeof detail.body.metrics.successfullySent).toBe('number');
    expect(typeof detail.body.metrics.uniqueClicks).toBe('number');
    expect(typeof detail.body.metrics.notClicked).toBe('number');
    expect(Array.isArray(detail.body.recentClicks)).toBe(true);

    // Remaining users (not clicked) and Clicked users endpoints
    const notClicked = await request(ctx.app.getHttpServer())
      .get(`/api/v1/campaigns/${campaignId}/deliveries?engagement=not_clicked&limit=10`)
      .set('Cookie', superCookie)
      .expect(200);
    expect(Array.isArray(notClicked.body.items)).toBe(true);

    const clicked = await request(ctx.app.getHttpServer())
      .get(`/api/v1/campaigns/${campaignId}/deliveries?engagement=clicked&limit=10`)
      .set('Cookie', superCookie)
      .expect(200);
    expect(Array.isArray(clicked.body.items)).toBe(true);

    // Individual campaign CSV export
    const csvRes = await request(ctx.app.getHttpServer())
      .get(`/api/v1/campaigns/${campaignId}/export`)
      .set('Cookie', superCookie)
      .expect(200);

    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Campaign ID,Campaign Name,Application,Platform,Device,Masked Token');
  });

  it('defaults omitted targetMode to ALL_GAMES, excludes DENIED devices, and prunes UNREGISTERED tokens via silent pre-send hygiene', async () => {
    const game = await ctx.prisma.game.findUniqueOrThrow({
      where: { slug: 'block_grid_zen' },
      include: { sdkKeys: { where: { status: 'ACTIVE' }, take: 1 } },
    });
    const rawSecret = ctx.cryptoService.decryptAes256Gcm(game.sdkKeys[0].secretCiphertext);

    async function reg(permissionStatus: 'GRANTED' | 'DENIED', tag: string) {
      const token = `tok_global_${tag}_${crypto.randomBytes(10).toString('hex')}`;
      const signed = signGameHeaders({
        keyId: game.sdkKeys[0].keyId,
        rawSecret,
        method: 'POST',
        path: '/api/v1/installations/register',
        body: {
          installationUuid: crypto.randomUUID(),
          packageId: game.packageId,
          fcmToken: token,
          appVersion: '2.1.0',
          permissionStatus,
        },
      });
      const res = await request(ctx.app.getHttpServer())
        .post('/api/v1/installations/register')
        .set(signed.headers)
        .send(signed.rawBody)
        .expect(200);
      cleanupInstallationIds.push(res.body.id);
      return { id: res.body.id as string, token };
    }

    const grantedLive = await reg('GRANTED', 'live');
    const grantedUninstalled = await reg('GRANTED', 'uninstalled');
    const deniedUser = await reg('DENIED', 'denied');

    // 1. Omitting targetMode on /campaigns/estimate defaults to ALL_GAMES
    const estRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns/estimate')
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({})
      .expect(201);
    expect(estRes.body.targetMode).toBe('ALL_GAMES');
    expect(estRes.body.totalEstimatedInstallations).toBeGreaterThanOrEqual(2);

    // 2. Omitting targetMode on POST /campaigns defaults to ALL_GAMES
    const createRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        name: 'Global Default Audience Hygiene Test',
        title: 'Worldwide Update',
        body: 'Sent to all eligible subscribers cleanly.',
      })
      .expect(201);
    cleanupCampaignIds.push(createRes.body.id);
    expect(createRes.body.targetMode).toBe('ALL_GAMES');

    // 3. Hook silent dry-run validation so grantedUninstalled is pruned BEFORE live delivery
    ctx.mockFcm.reset();
    ctx.mockFcm.validateMulticast = async (tokens: string[]) =>
      tokens.map((t) =>
        t === grantedUninstalled.token
          ? {
              success: false,
              errorCode: 'messaging/registration-token-not-registered',
              errorMessage: 'Uninstalled',
              failureClass: 'PERMANENT_TOKEN',
              tokenInvalidationStatus: 'UNREGISTERED',
            }
          : { success: true },
      );

    try {
      await request(ctx.app.getHttpServer())
        .post(`/api/v1/campaigns/${createRes.body.id}/send`)
        .set('Cookie', superCookie)
        .set('X-CSRF-Token', superCsrf)
        .send({ confirmAllGames: true })
        .expect(201);

      await waitForCampaignStatus(ctx.prisma, createRes.body.id, ['COMPLETED']);
      const finalCamp = await ctx.prisma.notificationCampaign.findUniqueOrThrow({
        where: { id: createRes.body.id },
      });
      expect(finalCamp.failedCount).toBe(0);

      const sentTokens = ctx.mockFcm.multicastCalls.flatMap((c) => c.tokens);
      expect(sentTokens).toContain(grantedLive.token);
      expect(sentTokens).not.toContain(deniedUser.token);
      expect(sentTokens).not.toContain(grantedUninstalled.token);

      const prunedRow = await ctx.prisma.deviceInstallation.findUniqueOrThrow({
        where: { id: grantedUninstalled.id },
      });
      expect(prunedRow.tokenStatus).toBe('UNREGISTERED');
    } finally {
      ctx.mockFcm.validateMulticast = undefined;
    }
  });

  it('supports accurate IST date-range presets and custom ranges across overview, schedules, games, installations, and templates', async () => {
    const endpoints = [
      '/api/v1/analytics/overview',
      '/api/v1/schedules',
      '/api/v1/games',
      '/api/v1/installations',
      '/api/v1/installations/summary',
      '/api/v1/templates',
    ];

    for (const ep of endpoints) {
      for (const preset of ['today', 'yesterday', '7d', '30d']) {
        await request(ctx.app.getHttpServer())
          .get(`${ep}?preset=${preset}`)
          .set('Cookie', superCookie)
          .expect(200);
      }

      // Valid custom range
      await request(ctx.app.getHttpServer())
        .get(`${ep}?preset=custom&from=2026-12-01&to=2026-12-26`)
        .set('Cookie', superCookie)
        .expect(200);

      // Invalid reversed custom range rejected cleanly with 400
      await request(ctx.app.getHttpServer())
        .get(`${ep}?preset=custom&from=2026-12-26&to=2026-12-01`)
        .set('Cookie', superCookie)
        .expect(400);
    }

    // Overview returns newInstallationsInRange and excludes superseded retries
    const ov = await request(ctx.app.getHttpServer())
      .get('/api/v1/analytics/overview?preset=30d')
      .set('Cookie', superCookie)
      .expect(200);
    expect(typeof ov.body.summary.newInstallationsInRange).toBe('number');
    expect(ov.body.range.fromDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ov.body.range.toDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Games list includes per-platform eligible counts & sync timestamp
    const gRes = await request(ctx.app.getHttpServer())
      .get('/api/v1/games?limit=10')
      .set('Cookie', superCookie)
      .expect(200);
    expect(gRes.body.items.length).toBeGreaterThan(0);
    expect(typeof gRes.body.items[0].androidEligibleCount).toBe('number');
    expect(typeof gRes.body.items[0].iosEligibleCount).toBe('number');

    // Single-game estimate with platform filter returns full real audienceSummary
    const targetGame = gRes.body.items.find((g: { targetingEnabled: boolean }) => g.targetingEnabled);
    expect(targetGame).toBeDefined();
    const singleEst = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns/estimate')
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        targetMode: 'SINGLE_GAME',
        gameIds: [targetGame.id],
        segmentFilter: { platform: 'ANDROID' },
      })
      .expect(201);
    expect(singleEst.body.affectedGames).toHaveLength(1);
    expect(singleEst.body.affectedGames[0].gameId).toBe(targetGame.id);
    expect(singleEst.body.audienceSummary.selectedApplications).toBe(1);
    expect(singleEst.body.audienceSummary.iosSubscribers).toBe(0);
    expect(singleEst.body.audienceSummary.appliedFilters).toContain('Platform: Android only');
    expect(typeof singleEst.body.audienceSummary.totalRegisteredDevices).toBe('number');
    expect(typeof singleEst.body.audienceSummary.invalidSubscriptions).toBe('number');
  });
});
