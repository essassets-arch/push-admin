import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestApp, loginAdmin, TestContext } from './helpers';

describe('08 — Notification History, Remaining Users, Unique Clicks & CSV Export', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  let superCookie = '';

  beforeAll(async () => {
    ctx = await createTestApp();
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    superCookie = sess.cookieHeader;
  });

  afterAll(async () => {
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
});
