import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import { RedisService } from '../src/common/redis/redis.service';
import {
  createTestApp,
  loginAdmin,
  signGameHeaders,
  TestContext,
  waitForCampaignStatus,
} from './helpers';

describe('03 — Targeting Isolation, Delivery Retries, Token Cleanup, Schedules, Templates & Honest Analytics', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  const cleanupCampaignIds: string[] = [];
  const cleanupTemplateIds: string[] = [];
  const cleanupInstallationIds: string[] = [];

  let gameA!: { id: string; slug: string; packageId: string; keyId: string; rawSecret: string };
  let gameB!: { id: string; slug: string; packageId: string; keyId: string; rawSecret: string };
  let gameC!: { id: string; slug: string; packageId: string; keyId: string; rawSecret: string };
  let gameDisabled!: { id: string; slug: string; packageId: string; keyId: string; rawSecret: string };

  let instA1!: { id: string; uuid: string; token: string };
  let instA2!: { id: string; uuid: string; token: string };
  let instA3!: { id: string; uuid: string; token: string };
  let instB1!: { id: string; uuid: string; token: string };
  let instC1!: { id: string; uuid: string; token: string };
  let instDisabled1!: { id: string; uuid: string; token: string };

  async function loadGameWithKey(slug: string) {
    const g = await ctx.prisma.game.findUniqueOrThrow({
      where: { slug },
      include: { sdkKeys: { where: { status: 'ACTIVE' }, take: 1 } },
    });
    const rawSecret = ctx.cryptoService.decryptAes256Gcm(g.sdkKeys[0].secretCiphertext);
    return {
      id: g.id,
      slug: g.slug,
      packageId: g.packageId,
      keyId: g.sdkKeys[0].keyId,
      rawSecret,
    };
  }

  async function registerInstallation(
    g: { id: string; slug: string; packageId: string; keyId: string; rawSecret: string },
    tag: string,
  ) {
    const uuid = crypto.randomUUID();
    const token = `tok_${g.slug}_${tag}_${crypto.randomBytes(12).toString('hex')}`;
    const req = signGameHeaders({
      keyId: g.keyId,
      rawSecret: g.rawSecret,
      method: 'POST',
      path: '/api/v1/installations/register',
      body: {
        installationUuid: uuid,
        packageId: g.packageId,
        fcmToken: token,
        appVersion: '2.0.0',
        locale: 'en-IN',
        timezone: 'Asia/Kolkata',
        countryCode: 'IN',
        permissionStatus: 'GRANTED',
      },
    });
    const res = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set(req.headers)
      .send(req.rawBody)
      .expect(200);
    cleanupInstallationIds.push(res.body.id);
    return { id: res.body.id as string, uuid, token };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    // Reset only the per-test campaign-send rate-limit window keys on isolated local test Redis
    const redisClient = ctx.app.get(RedisService).getClient();
    if (redisClient) {
      const rlKeys = await redisClient.keys('rl:campaign:send*');
      if (rlKeys.length > 0) await redisClient.del(...rlKeys);
    }
    gameA = await loadGameWithKey('block_grid_zen');
    gameB = await loadGameWithKey('inkclash');
    gameC = await loadGameWithKey('snack_and_ladder');
    gameDisabled = await loadGameWithKey('carrom_clash');

    instA1 = await registerInstallation(gameA, 'a1');
    instA2 = await registerInstallation(gameA, 'a2');
    instA3 = await registerInstallation(gameA, 'a3');
    instB1 = await registerInstallation(gameB, 'b1');
    instC1 = await registerInstallation(gameC, 'c1');
    instDisabled1 = await registerInstallation(gameDisabled, 'carrom1');
  });

  beforeEach(() => {
    ctx.mockFcm.reset();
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
    if (cleanupTemplateIds.length > 0) {
      await ctx.prisma.notificationTemplate.deleteMany({
        where: { id: { in: cleanupTemplateIds } },
      });
    }
    if (cleanupInstallationIds.length > 0) {
      await ctx.prisma.deviceInstallation.deleteMany({
        where: { id: { in: cleanupInstallationIds } },
      });
    }
    await ctx.app.close();
  });

  it('strictly isolates single-game, multi-game, all-games (with confirmation guard), and game-namespaced topic targeting', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);

    // 1. SINGLE_GAME -> ONLY Game A receives it (0 Game B, 0 Game C, 0 Carrom Clash!)
    const singleCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Single Game A',
        title: 'Block Grid Zen Event',
        body: 'Only Block Grid Zen players should see this.',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameA.id],
      })
      .expect(201);
    cleanupCampaignIds.push(singleCamp.body.id);

    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${singleCamp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({})
      .expect(201);

    await waitForCampaignStatus(ctx.prisma, singleCamp.body.id, ['COMPLETED']);
    const singleTokens = ctx.mockFcm.multicastCalls.flatMap((c) => c.tokens);
    expect(singleTokens).toContain(instA1.token);
    expect(singleTokens).toContain(instA2.token);
    expect(singleTokens).toContain(instA3.token);
    expect(singleTokens).not.toContain(instB1.token);
    expect(singleTokens).not.toContain(instC1.token);
    expect(singleTokens).not.toContain(instDisabled1.token);

    // 2. SELECTED_GAMES (Game A + Game B) -> 0 Game C, 0 Carrom Clash!
    ctx.mockFcm.reset();
    const multiCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Selected A+B',
        title: 'Selected Two Games',
        body: 'Block Grid Zen and InkClash only.',
        targetMode: 'SELECTED_GAMES',
        gameIds: [gameA.id, gameB.id],
      })
      .expect(201);
    cleanupCampaignIds.push(multiCamp.body.id);

    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${multiCamp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({})
      .expect(201);

    await waitForCampaignStatus(ctx.prisma, multiCamp.body.id, ['COMPLETED']);
    const multiTokens = ctx.mockFcm.multicastCalls.flatMap((c) => c.tokens);
    expect(multiTokens).toContain(instA1.token);
    expect(multiTokens).toContain(instB1.token);
    expect(multiTokens).not.toContain(instC1.token);
    expect(multiTokens).not.toContain(instDisabled1.token);

    // 3. ALL_GAMES -> requires confirmAllGames: true AND strictly skips targetingEnabled=false (Carrom Clash)!
    ctx.mockFcm.reset();
    const allCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA All Eligible Games',
        title: 'Studio Festival',
        body: 'All eligible published games.',
        targetMode: 'ALL_GAMES',
      })
      .expect(201);
    cleanupCampaignIds.push(allCamp.body.id);

    // Without confirmation -> 400
    const blockedAll = await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${allCamp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({})
      .expect(400);
    expect(blockedAll.body.code).toBe('ALL_GAMES_CONFIRMATION_REQUIRED');

    // With confirmation -> succeeds & skips Carrom Clash
    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${allCamp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({ confirmAllGames: true })
      .expect(201);

    await waitForCampaignStatus(ctx.prisma, allCamp.body.id, ['COMPLETED']);
    const allTokens = ctx.mockFcm.multicastCalls.flatMap((c) => c.tokens);
    expect(allTokens).toContain(instA1.token);
    expect(allTokens).toContain(instB1.token);
    expect(allTokens).toContain(instC1.token);
    expect(allTokens).not.toContain(instDisabled1.token);

    // 4. Topic targeting enforces ess_game_<slug>_* namespace
    await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Bad Topic',
        title: 'Cross Game Topic',
        body: 'Should fail validation.',
        targetMode: 'TOPIC',
        gameIds: [gameA.id],
        topicName: 'ess_game_inkclash_announcements',
      })
      .expect(400);

    ctx.mockFcm.reset();
    const topicCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Valid Topic',
        title: 'Block Grid Announcements',
        body: 'Valid game-scoped topic.',
        targetMode: 'TOPIC',
        gameIds: [gameA.id],
        topicName: 'ess_game_block_grid_zen_announcements',
      })
      .expect(201);
    cleanupCampaignIds.push(topicCamp.body.id);

    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${topicCamp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({})
      .expect(201);

    await waitForCampaignStatus(ctx.prisma, topicCamp.body.id, ['COMPLETED']);
    expect(ctx.mockFcm.topicCalls).toHaveLength(1);
    expect(ctx.mockFcm.topicCalls[0].topic).toBe('ess_game_block_grid_zen_announcements');
  });

  it('rejects SSRF image URLs and unsafe deep links on campaign creation', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);

    for (const badUrl of [
      'http://127.0.0.1:4400/secret.png',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.5/internal.png',
    ]) {
      const res = await request(ctx.app.getHttpServer())
        .post('/api/v1/campaigns')
        .set('Cookie', sess.cookieHeader)
        .set('X-CSRF-Token', sess.csrfToken)
        .send({
          name: 'SSRF Test',
          title: 'Bad Image',
          body: 'Should reject',
          imageUrl: badUrl,
          targetMode: 'SINGLE_GAME',
          gameIds: [gameA.id],
        })
        .expect(400);
      expect(res.body.code).toBe('INVALID_IMAGE_URL');
    }

    const badLinkRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'XSS Deep Link',
        title: 'Bad Deep Link',
        body: 'Should reject',
        deepLink: 'javascript:alert(1)',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameA.id],
      })
      .expect(400);
    expect(badLinkRes.body.code).toBe('INVALID_DEEP_LINK');
  });

  it('classifies permanent vs transient FCM failures, auto-marks UNREGISTERED tokens, and retries ONLY eligible transient rows without duplicates', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);

    // Configure deterministic per-token FCM responses:
    // instA1 -> ACCEPTED, instA2 -> PERMANENT UNREGISTERED, instA3 -> TRANSIENT UNAVAILABLE
    ctx.mockFcm.tokenResponder = (token) => {
      if (token === instA2.token) {
        return {
          success: false,
          errorCode: 'messaging/registration-token-not-registered',
          errorMessage: 'Requested entity was not found.',
          failureClass: 'PERMANENT_TOKEN',
          tokenInvalidationStatus: 'UNREGISTERED',
        };
      }
      if (token === instA3.token) {
        return {
          success: false,
          errorCode: 'messaging/unavailable',
          errorMessage: 'FCM backend temporarily unavailable.',
          failureClass: 'TRANSIENT',
        };
      }
      return { success: true, messageId: `msg_ok_${crypto.randomBytes(4).toString('hex')}` };
    };

    const camp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Retry & Cleanup',
        title: 'Mixed Results Test',
        body: 'Tests auto token cleanup and safe transient retry.',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameA.id],
      })
      .expect(201);
    cleanupCampaignIds.push(camp.body.id);

    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${camp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({})
      .expect(201);

    await waitForCampaignStatus(ctx.prisma, camp.body.id, ['PARTIALLY_FAILED']);

    // Verify instA2 was automatically marked UNREGISTERED in PostgreSQL!
    const dbInstA2 = await ctx.prisma.deviceInstallation.findUniqueOrThrow({
      where: { id: instA2.id },
    });
    expect(dbInstA2.tokenStatus).toBe('UNREGISTERED');

    // Now simulate FCM recovery and trigger Safe Retry
    ctx.mockFcm.reset();
    const retryRes = await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${camp.body.id}/retry`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .expect(201);

    expect(retryRes.body.retriedCount).toBe(1);
    const retriedTokens = ctx.mockFcm.multicastCalls.flatMap((c) => c.tokens);
    expect(retriedTokens).toEqual([instA3.token]); // ONLY instA3! Zero duplicate to instA1, zero retry to permanent instA2!

    // Campaign summary accurately counts latest attempt per target: 2 accepted, 1 permanent fail
    expect(retryRes.body.campaign.fcmAcceptedCount).toBe(2);
    expect(retryRes.body.campaign.failedCount).toBe(1);
    expect(retryRes.body.campaign.submittedCount).toBe(3);

    // Calling retry a SECOND time must retry 0 deliveries (idempotent!)
    ctx.mockFcm.reset();
    const retryAgain = await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${camp.body.id}/retry`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .expect(201);
    expect(retryAgain.body.retriedCount).toBe(0);
    expect(ctx.mockFcm.multicastCalls).toHaveLength(0);
  });

  it('persists schedules in PostgreSQL + BullMQ (Asia/Kolkata), supports edit/cancel, and reconciles due schedules reliably', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);

    // 1. Schedule + Reschedule + Cancel flow
    const camp1 = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Scheduled Cancel',
        title: 'Scheduled Notification',
        body: 'Will be rescheduled then cancelled.',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameB.id],
      })
      .expect(201);
    cleanupCampaignIds.push(camp1.body.id);

    const inOneHour = new Date(Date.now() + 3600_000).toISOString();
    const sched1 = await request(ctx.app.getHttpServer())
      .post('/api/v1/schedules')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        campaignId: camp1.body.id,
        scheduledForUtc: inOneHour,
        displayTimezone: 'Asia/Kolkata',
      })
      .expect(201);
    expect(sched1.body.displayTimezone).toBe('Asia/Kolkata');
    expect(sched1.body.bullmqJobId).toBeTruthy();

    const inTwoHours = new Date(Date.now() + 7200_000).toISOString();
    const updatedSched = await request(ctx.app.getHttpServer())
      .patch(`/api/v1/schedules/${sched1.body.id}`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({ scheduledForUtc: inTwoHours })
      .expect(200);
    expect(updatedSched.body.bullmqJobId).not.toBe(sched1.body.bullmqJobId);

    const cancelled = await request(ctx.app.getHttpServer())
      .post(`/api/v1/schedules/${sched1.body.id}/cancel`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .expect(201);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect(cancelled.body.campaign.status).toBe('CANCELLED');

    // 2. PostgreSQL Reconciler reliability test (simulating due schedule recovery even if Redis missed job)
    const camp2 = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Reconciler Fire',
        title: 'Reconciler Delivery',
        body: 'Must execute via PostgreSQL reconciler.',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameC.id],
      })
      .expect(201);
    cleanupCampaignIds.push(camp2.body.id);

    const sched2 = await request(ctx.app.getHttpServer())
      .post('/api/v1/schedules')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        campaignId: camp2.body.id,
        scheduledForUtc: new Date(Date.now() + 3600_000).toISOString(),
        displayTimezone: 'Asia/Kolkata',
      })
      .expect(201);

    // Remove BullMQ delayed job & backdate PostgreSQL row to prove PG is the durable source of truth!
    await ctx.deliveryService.removeScheduledJob(sched2.body.bullmqJobId);
    await ctx.prisma.scheduledNotification.update({
      where: { id: sched2.body.id },
      data: { scheduledForUtc: new Date(Date.now() - 2000) },
    });

    const reconciled = await ctx.deliveryService.reconcileDueSchedules();
    expect(reconciled.triggered).toBeGreaterThanOrEqual(1);
    await waitForCampaignStatus(ctx.prisma, camp2.body.id, ['COMPLETED']);

    const dbSched2 = await ctx.prisma.scheduledNotification.findUniqueOrThrow({
      where: { id: sched2.body.id },
    });
    expect(dbSched2.status).toBe('EXECUTED');
    expect(ctx.mockFcm.multicastCalls.flatMap((c) => c.tokens)).toContain(instC1.token);
  });

  it('validates EN/HI templates, deduplicates telemetry events, computes honest analytics denominators, and records audit logs', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);

    // Templates: valid Hindi template + XSS rejection
    const hiTpl = await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Hindi Festival',
        language: 'hi',
        title: '{{player_name}}, नया टूर्नामेंट शुरू!',
        body: 'अभी खेलें और {{coins}} कॉइन्स जीतें।',
        deepLink: 'essgame://tournament',
      })
      .expect(201);
    cleanupTemplateIds.push(hiTpl.body.template.id);
    expect(hiTpl.body.template.variablesSchemaJson).toEqual(['player_name', 'coins']);

    await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA XSS Tpl',
        language: 'en',
        title: '<script>alert(1)</script>',
        body: 'Bad',
      })
      .expect(400);

    // Send a clean campaign to Game B and test telemetry ingestion + deduplication + test send
    const camp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Telemetry Funnel',
        title: 'Telemetry Check',
        body: 'Measuring honest received/displayed/opened events.',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameB.id],
      })
      .expect(201);
    cleanupCampaignIds.push(camp.body.id);

    // Test push keeps campaign in DRAFT
    const testSendRes = await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${camp.body.id}/test`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({ installationId: instB1.id })
      .expect(201);
    expect(testSendRes.body.acceptedByFcm).toBe(true);
    expect(testSendRes.body.tokenMasked).toContain('••••••');

    // Now send campaign
    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${camp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({})
      .expect(201);
    await waitForCampaignStatus(ctx.prisma, camp.body.id, ['COMPLETED']);

    // Ingest received, displayed, opened events (and replay opened to assert deduplication!)
    let openedEventId = '';
    for (const eventType of ['notification_received', 'notification_displayed', 'notification_opened']) {
      const evtReq = signGameHeaders({
        keyId: gameB.keyId,
        rawSecret: gameB.rawSecret,
        method: 'POST',
        path: '/api/v1/events/ingest',
        body: {
          campaignId: camp.body.id,
          installationUuid: instB1.uuid,
          eventType,
          occurredAtUtc: new Date().toISOString(),
          payloadVersion: '1',
        },
      });
      const r = await request(ctx.app.getHttpServer())
        .post('/api/v1/events/ingest')
        .set(evtReq.headers)
        .send(evtReq.rawBody)
        .expect(200);
      expect(r.body.recorded).toBe(true);
      if (eventType === 'notification_opened') openedEventId = r.body.id;
    }

    // Duplicate opened event with fresh HMAC nonce MUST be deduplicated cleanly (same DB id, zero duplicate row!)
    const dupEvtReq = signGameHeaders({
      keyId: gameB.keyId,
      rawSecret: gameB.rawSecret,
      method: 'POST',
      path: '/api/v1/events/ingest',
      body: {
        campaignId: camp.body.id,
        installationUuid: instB1.uuid,
        eventType: 'notification_opened',
        occurredAtUtc: new Date().toISOString(),
        payloadVersion: '1',
      },
    });
    const dupEvtRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/events/ingest')
      .set(dupEvtReq.headers)
      .send(dupEvtReq.rawBody)
      .expect(200);
    expect(dupEvtRes.body.recorded).toBe(true);
    expect(dupEvtRes.body.id).toBe(openedEventId);

    // Inspect campaign detail + analytics endpoints
    const detail = await request(ctx.app.getHttpServer())
      .get(`/api/v1/campaigns/${camp.body.id}`)
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    expect(detail.body.fcmAcceptedCount).toBe(1);
    expect(detail.body.telemetry).toEqual({
      received: 1,
      displayed: 1,
      opened: 1,
      actionClicked: 0,
    });

    const overview = await request(ctx.app.getHttpServer())
      .get('/api/v1/analytics/overview?preset=7d')
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    expect(overview.body.summary.totalGames).toBeGreaterThanOrEqual(18);
    expect(overview.body.metricDefinitions.fcmAccepted).toContain('does NOT guarantee');

    const gameAnalytics = await request(ctx.app.getHttpServer())
      .get('/api/v1/analytics/games?preset=7d')
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    const gameBRow = (gameAnalytics.body.items as Array<{ id: string; notificationsOpened: number }>).find(
      (r) => r.id === gameB.id,
    );
    expect(gameBRow).toBeDefined();
    expect(gameBRow!.notificationsOpened).toBeGreaterThanOrEqual(1);

    const campAnalytics = await request(ctx.app.getHttpServer())
      .get(`/api/v1/analytics/campaigns?preset=7d&gameId=${gameB.id}`)
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    expect(campAnalytics.body.items.length).toBeGreaterThanOrEqual(1);

    const delivAnalytics = await request(ctx.app.getHttpServer())
      .get(`/api/v1/analytics/deliveries?preset=7d&gameId=${gameB.id}`)
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    expect(Array.isArray(delivAnalytics.body.dailySeries)).toBe(true);

    // Invalid UUID query filter returns clean 400 instead of DB cast error
    await request(ctx.app.getHttpServer())
      .get('/api/v1/analytics/deliveries?preset=7d&gameId=not-a-uuid')
      .set('Cookie', sess.cookieHeader)
      .expect(400);

    // Audit logs recorded campaign actions
    const logsRes = await request(ctx.app.getHttpServer())
      .get('/api/v1/audit-logs?action=CAMPAIGN_TEST_SENT')
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    expect(logsRes.body.items.length).toBeGreaterThanOrEqual(1);
  });
});
