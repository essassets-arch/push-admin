import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  decodeStoreCsvBuffer,
  parseAppleSalesTsv,
  parseGooglePlayOverviewCsv,
} from '../src/modules/analytics/store-downloads-sync.service';
import { createTestApp, loginAdmin, TestContext } from './helpers';

describe('07 — Publisher Analytics Funnel, Store Downloads Import & Device Breakdown Summary', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  let superCookie = '';
  let superCsrf = '';
  let targetGame!: { id: string; packageId: string; name: string };
  const testReportDate = '2026-12-20';

  beforeAll(async () => {
    ctx = await createTestApp();
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    superCookie = sess.cookieHeader;
    superCsrf = sess.csrfToken;

    const g = await ctx.prisma.game.findFirstOrThrow({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, packageId: true, name: true },
    });
    targetGame = g;

    // Ensure clean slate for test date
    await ctx.prisma.gameStoreDownload.deleteMany({
      where: {
        gameId: targetGame.id,
        reportDate: new Date(`${testReportDate}T00:00:00.000Z`),
      },
    });
  });

  afterAll(async () => {
    await ctx.prisma.gameStoreDownload.deleteMany({
      where: {
        gameId: targetGame.id,
        reportDate: new Date(`${testReportDate}T00:00:00.000Z`),
      },
    });
    await ctx.app.close();
  });

  it('returns honest null storeDownloads when no store download rows exist for the selected range', async () => {
    const res = await request(ctx.app.getHttpServer())
      .get(
        `/api/v1/analytics/publisher?preset=custom&from=${testReportDate}T00:00:00Z&to=${testReportDate}T23:59:59Z&gameId=${targetGame.id}`,
      )
      .set('Cookie', superCookie)
      .expect(200);

    expect(res.body.storeDownloads.hasStoreData).toBe(false);
    expect(res.body.storeDownloads.totalDownloads).toBeNull();
    expect(res.body.devices).toHaveProperty('totalRegistered');
    expect(res.body.devices.confirmedUninstalls).toBeNull();
    expect(res.body.devices.uninstalledDevices).toBeNull();
    expect(typeof res.body.devices.tokenHealth.unregistered).toBe('number');
    expect(typeof res.body.devices.activeDevices).toBe('number');
    expect(typeof res.body.devices.activePlayers24h).toBe('number');
    expect(typeof res.body.devices.activePlayers7d).toBe('number');
    expect(typeof res.body.devices.activePlayers30d).toBe('number');
    expect(res.body.devices.activePlayers30d).toBeLessThanOrEqual(res.body.devices.totalRegistered);
    expect(res.body.devices).toHaveProperty('eligibleDevices');
    expect(res.body.devices.eligibleDevices + res.body.devices.ineligibleDevices).toBe(
      res.body.devices.totalRegistered,
    );
    const ex = res.body.devices.exclusionBreakdown;
    expect(ex).toBeDefined();
    expect(
      ex.grantedButUnregisteredToken +
        ex.grantedButInvalidOrStaleToken +
        ex.permissionDeniedValidToken +
        ex.permissionDeniedInactiveToken +
        ex.deviceDisabledOrRevoked +
        ex.gameTargetingPaused +
        ex.otherIneligible,
    ).toBe(res.body.devices.ineligibleDevices);
    expect(res.body.devices.permissions).toHaveProperty('provisional');
    expect(res.body.notifications).toHaveProperty('submitted');
    expect(res.body.notifications).toHaveProperty('fcmAccepted');
    expect(res.body.notifications).toHaveProperty('confirmedDelivered');
    expect(res.body.notifications).toHaveProperty('unconfirmedDeliveries');
    expect(res.body.notifications).toHaveProperty('unreconciledRecipients');
    expect(res.body.notifications).toHaveProperty('retryAttempts');
    expect(res.body.notifications).toHaveProperty('uniqueClicks');
    expect(res.body.notifications).toHaveProperty('deliveredButNotClicked');
    expect(res.body.notifications.rates).toHaveProperty('sentBasedCtrPct');
    expect(res.body.notifications.rates).toHaveProperty('attemptFailureRatePct');
    expect(res.body.notifications).toHaveProperty('received');
    expect(res.body.notifications).toHaveProperty('displayed');
    expect(res.body.notifications).toHaveProperty('clicked');
    expect(Array.isArray(res.body.perGame)).toBe(true);
    expect(res.body.perGame.length).toBe(1);
    expect(res.body.perGame[0].storeDownloads).toBeNull();
    expect(res.body.perGame[0].uninstalledDevices).toBeNull();
    expect(typeof res.body.perGame[0].unregisteredTokens).toBe('number');
  });

  it('supports extended 90d and all-time presets cleanly on /analytics/publisher', async () => {
    const res90 = await request(ctx.app.getHttpServer())
      .get(`/api/v1/analytics/publisher?preset=90d&gameId=${targetGame.id}`)
      .set('Cookie', superCookie)
      .expect(200);
    expect(res90.body.range.preset).toBe('90d');
    expect(res90.body.devices.confirmedUninstalls).toBeNull();

    const resAll = await request(ctx.app.getHttpServer())
      .get(`/api/v1/analytics/publisher?preset=all&gameId=${targetGame.id}`)
      .set('Cookie', superCookie)
      .expect(200);
    expect(resAll.body.range.preset).toBe('all');
    expect(typeof resAll.body.devices.totalRegistered).toBe('number');
  });

  it('imports Android & iOS store downloads idempotently and exposes platform-filtered totals', async () => {
    const firstImport = await request(ctx.app.getHttpServer())
      .post('/api/v1/analytics/store-downloads/import')
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        entries: [
          {
            packageId: targetGame.packageId,
            platform: 'ANDROID',
            reportDate: testReportDate,
            downloads: 420,
            source: 'GOOGLE_PLAY_API',
            notes: 'Play Console export',
          },
          {
            gameId: targetGame.id,
            platform: 'IOS',
            reportDate: testReportDate,
            downloads: 80,
            source: 'APP_STORE_CONNECT_API',
          },
        ],
      })
      .expect(201);

    expect(firstImport.body.importedCount).toBe(2);
    expect(firstImport.body.totalDownloadsSum).toBe(500);

    // Upsert same Android date cleanly (420 -> 450)
    await request(ctx.app.getHttpServer())
      .post('/api/v1/analytics/store-downloads/import')
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        entries: [
          {
            gameId: targetGame.id,
            platform: 'ANDROID',
            reportDate: testReportDate,
            downloads: 450,
            source: 'MANUAL_IMPORT',
          },
        ],
      })
      .expect(201);

    const allPlat = await request(ctx.app.getHttpServer())
      .get(
        `/api/v1/analytics/publisher?preset=custom&from=${testReportDate}T00:00:00Z&to=${testReportDate}T23:59:59Z&gameId=${targetGame.id}`,
      )
      .set('Cookie', superCookie)
      .expect(200);

    expect(allPlat.body.storeDownloads.hasStoreData).toBe(true);
    expect(allPlat.body.storeDownloads.totalDownloads).toBe(530);
    expect(allPlat.body.storeDownloads.androidDownloads).toBe(450);
    expect(allPlat.body.storeDownloads.iosDownloads).toBe(80);
    expect(allPlat.body.perGame[0].storeDownloads).toBe(530);

    // Platform filter IOS only
    const iosOnly = await request(ctx.app.getHttpServer())
      .get(
        `/api/v1/analytics/publisher?preset=custom&from=${testReportDate}T00:00:00Z&to=${testReportDate}T23:59:59Z&gameId=${targetGame.id}&platform=IOS`,
      )
      .set('Cookie', superCookie)
      .expect(200);

    expect(iosOnly.body.storeDownloads.totalDownloads).toBe(80);
    expect(iosOnly.body.storeDownloads.androidDownloads).toBeNull();
    expect(iosOnly.body.storeDownloads.iosDownloads).toBe(80);
    expect(iosOnly.body.storeDownloads.rangeStatus).toBe('AVAILABLE');
    expect(iosOnly.body.storeDownloads.latestAvailableDate).toBe(testReportDate);

    // Date after latest published report date (e.g., Today / Yesterday store reporting lag) -> PENDING_STORE_REPORT
    const pendingRes = await request(ctx.app.getHttpServer())
      .get(
        `/api/v1/analytics/publisher?preset=custom&from=2026-12-26&to=2026-12-26&gameId=${targetGame.id}`,
      )
      .set('Cookie', superCookie)
      .expect(200);

    expect(pendingRes.body.storeDownloads.hasStoreData).toBe(false);
    expect(pendingRes.body.storeDownloads.hasAnyStoreData).toBe(true);
    expect(pendingRes.body.storeDownloads.rangeStatus).toBe('PENDING_STORE_REPORT');
    expect(pendingRes.body.storeDownloads.totalDownloads).toBeNull();
    expect(pendingRes.body.storeDownloads.latestAvailableDate).toBe(testReportDate);
    expect(pendingRes.body.storeDownloads.latestAvailableDayDownloads).toBe(530);

    // Older date before any synced store download -> honest 0 (NO_DATA_IN_RANGE)
    const olderEmptyRes = await request(ctx.app.getHttpServer())
      .get(
        `/api/v1/analytics/publisher?preset=custom&from=2026-11-01&to=2026-11-05&gameId=${targetGame.id}`,
      )
      .set('Cookie', superCookie)
      .expect(200);

    expect(olderEmptyRes.body.storeDownloads.rangeStatus).toBe('NO_DATA_IN_RANGE');
    expect(olderEmptyRes.body.storeDownloads.totalDownloads).toBe(0);
  });

  it('rejects invalid platform filters and unknown packageIds cleanly', async () => {
    await request(ctx.app.getHttpServer())
      .get('/api/v1/analytics/publisher?platform=WINDOWS')
      .set('Cookie', superCookie)
      .expect(400);

    await request(ctx.app.getHttpServer())
      .post('/api/v1/analytics/store-downloads/import')
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        entries: [
          {
            packageId: 'com.nonexistent.fakegame',
            platform: 'ANDROID',
            reportDate: testReportDate,
            downloads: 10,
          },
        ],
      })
      .expect(400);
  });

  it('returns detailed device breakdown summary on GET /api/v1/installations/summary', async () => {
    const res = await request(ctx.app.getHttpServer())
      .get('/api/v1/installations/summary')
      .set('Cookie', superCookie)
      .expect(200);

    expect(typeof res.body.totalRegistered).toBe('number');
    expect(typeof res.body.activeDevices).toBe('number');
    expect(typeof res.body.eligibleDevices).toBe('number');
    expect(typeof res.body.androidCount).toBe('number');
    expect(typeof res.body.iosCount).toBe('number');
    expect(res.body.androidCount + res.body.iosCount).toBe(res.body.totalRegistered);
    expect(res.body.permissions).toHaveProperty('granted');
    expect(res.body.permissions).toHaveProperty('provisional');
    expect(res.body.permissions).toHaveProperty('denied');
    expect(res.body.tokens).toHaveProperty('valid');
    expect(res.body.attestations).toHaveProperty('verified');
    expect(res.body.eligibleDevices + res.body.ineligibleDevices).toBe(res.body.totalRegistered);

    // Clickable eligibility filters on /devices must reconcile 100% with /installations/summary
    const [eligList, ineligList, grantedIneligList] = await Promise.all([
      request(ctx.app.getHttpServer())
        .get('/api/v1/installations?preset=all&eligibility=ELIGIBLE&limit=1')
        .set('Cookie', superCookie)
        .expect(200),
      request(ctx.app.getHttpServer())
        .get('/api/v1/installations?preset=all&eligibility=INELIGIBLE&limit=1')
        .set('Cookie', superCookie)
        .expect(200),
      request(ctx.app.getHttpServer())
        .get('/api/v1/installations?preset=all&eligibility=GRANTED_INELIGIBLE&limit=1')
        .set('Cookie', superCookie)
        .expect(200),
    ]);

    expect(eligList.body.pagination.total).toBe(res.body.eligibleDevices);
    expect(ineligList.body.pagination.total).toBe(res.body.ineligibleDevices);
    expect(eligList.body.pagination.total + ineligList.body.pagination.total).toBe(
      res.body.totalRegistered,
    );
    expect(grantedIneligList.body.pagination.total).toBe(
      res.body.exclusionBreakdown.grantedButIneligibleTotal,
    );
  });

  it('decodes Google Play UTF-16LE CSV reports and parses Apple Sales TSV excluding updates', () => {
    const samplePlayCsv =
      'Date,Package Name,Daily Device Installs,Daily Device Uninstalls,Install events\r\n' +
      '2026-12-23,com.emperorsmartsolutions.carromclash,236,12,237\r\n' +
      '2026-12-24,com.emperorsmartsolutions.carromclash,877,20,891\r\n';
    const utf16Buf = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(samplePlayCsv, 'utf16le'),
    ]);
    const decoded = decodeStoreCsvBuffer(utf16Buf);
    const playRows = parseGooglePlayOverviewCsv(decoded);
    expect(playRows).toEqual([
      { reportDate: '2026-12-23', downloads: 237 },
      { reportDate: '2026-12-24', downloads: 891 },
    ]);

    const fallbackCsv =
      'Date,Package Name,Daily Device Installs\n' +
      '2026-12-21,com.emperorsmartsolutions.carromclash,4\n';
    expect(parseGooglePlayOverviewCsv(fallbackCsv)).toEqual([
      { reportDate: '2026-12-21', downloads: 4 },
    ]);

    const sampleAppleTsv =
      'Provider\tSKU\tTitle\tProduct Type Identifier\tUnits\tApple Identifier\n' +
      'APPLE\tcarrom\tCarrom Clash: Club Tour\t1F\t15\t6843290784\n' +
      'APPLE\tcarrom\tCarrom Clash: Club Tour\t7F\t42\t6843290784\n' +
      'APPLE\tcarrom\tCarrom Clash: Club Tour\t1T\t6\t6843290784\n';
    const appleRows = parseAppleSalesTsv(sampleAppleTsv);
    expect(appleRows).toEqual([
      { appleId: '6843290784', sku: 'carrom', title: 'Carrom Clash: Club Tour', units: 15 },
      { appleId: '6843290784', sku: 'carrom', title: 'Carrom Clash: Club Tour', units: 6 },
    ]);
  });
});
