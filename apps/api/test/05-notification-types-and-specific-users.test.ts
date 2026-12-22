import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { RedisService } from '../src/common/redis/redis.service';
import { classifyFcmError } from '../src/modules/firebase/firebase-messaging.service';
import { MediaService } from '../src/modules/media/media.service';
import {
  createTestApp,
  loginAdmin,
  signGameHeaders,
  TestContext,
  waitForCampaignStatus,
} from './helpers';

describe('05 — Notification Types (TEXT, IMAGE, IMAGE_URL), Validation & Specific Users Targeting', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  const cleanupCampaignIds: string[] = [];
  const cleanupTemplateIds: string[] = [];
  const cleanupInstallationIds: string[] = [];
  const cleanupMediaFiles: string[] = [];

  let gameA!: { id: string; slug: string; packageId: string; keyId: string; rawSecret: string };
  let gameB!: { id: string; slug: string; packageId: string; keyId: string; rawSecret: string };
  let gameDisabled!: { id: string; slug: string; packageId: string; keyId: string; rawSecret: string };

  let instA1!: { id: string; uuid: string; token: string };
  let instA2!: { id: string; uuid: string; token: string };
  let instB1!: { id: string; uuid: string; token: string };
  let instDisabled!: { id: string; uuid: string; token: string };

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
    const token = `tok_nt_${g.slug}_${tag}_${crypto.randomBytes(12).toString('hex')}`;
    const req = signGameHeaders({
      keyId: g.keyId,
      rawSecret: g.rawSecret,
      method: 'POST',
      path: '/api/v1/installations/register',
      body: {
        installationUuid: uuid,
        packageId: g.packageId,
        fcmToken: token,
        appVersion: '2.2.5',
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
    const redisClient = ctx.app.get(RedisService).getClient();
    if (redisClient) {
      const rlKeys = await redisClient.keys('rl:campaign:send*');
      if (rlKeys.length > 0) await redisClient.del(...rlKeys);
    }

    gameA = await loadGameWithKey('block_grid_zen');
    gameB = await loadGameWithKey('inkclash');
    gameDisabled = await loadGameWithKey('carrom_clash');

    instA1 = await registerInstallation(gameA, 'nt_a1');
    instA2 = await registerInstallation(gameA, 'nt_a2');
    instB1 = await registerInstallation(gameB, 'nt_b1');
    instDisabled = await registerInstallation(gameDisabled, 'nt_disabled');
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
    if (cleanupMediaFiles.length > 0) {
      const uploadDir = ctx.app.get(MediaService).getUploadDir();
      for (const fname of cleanupMediaFiles) {
        await fs.rm(path.join(uploadDir, fname), { force: true }).catch(() => undefined);
      }
    }
    await ctx.app.close();
  });

  it('enforces conditional required fields and SSRF/XSS URL safety across TEXT, IMAGE, and IMAGE_URL types', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);

    // IMAGE without imageUrl -> 400 IMAGE_URL_REQUIRED
    const imgMissing = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'Bad Image Missing URL',
        notificationType: 'IMAGE',
        title: 'Promo Banner',
        body: 'Missing image URL should be rejected.',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameA.id],
      })
      .expect(400);
    expect(imgMissing.body.code).toBe('IMAGE_URL_REQUIRED');

    // IMAGE with private SSRF IP -> 400 INVALID_IMAGE_URL
    const imgSsrf = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'Bad Image SSRF',
        notificationType: 'IMAGE',
        title: 'Promo Banner',
        body: 'SSRF image URL should be blocked.',
        imageUrl: 'https://169.254.169.254/latest/meta-data',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameA.id],
      })
      .expect(400);
    expect(imgSsrf.body.code).toBe('INVALID_IMAGE_URL');

    // IMAGE_URL without clickUrl -> 400 CLICK_URL_REQUIRED
    const urlMissing = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'Bad ImageUrl Missing Click',
        notificationType: 'IMAGE_URL',
        title: 'Clickable Promo',
        body: 'Missing click URL must be rejected.',
        imageUrl: 'https://cdn.emperorsmartsolutions.com/promo/banner.jpg',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameA.id],
      })
      .expect(400);
    expect(urlMissing.body.code).toBe('CLICK_URL_REQUIRED');

    // IMAGE_URL with unsafe javascript: URI -> 400 INVALID_CLICK_URL
    const badClick = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'Bad Click XSS',
        notificationType: 'IMAGE_URL',
        title: 'Clickable Promo',
        body: 'Unsafe click URL must be rejected.',
        imageUrl: 'https://cdn.emperorsmartsolutions.com/promo/banner.jpg',
        clickUrl: 'javascript:alert(1)',
        targetMode: 'SINGLE_GAME',
        gameIds: [gameA.id],
      })
      .expect(400);
    expect(badClick.body.code).toBe('INVALID_CLICK_URL');
  });

  it('delivers TEXT, IMAGE, and IMAGE_URL payloads accurately and supports Specific Users (SPECIFIC_DEVICES) isolation', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);

    // 1. Normal Text push -> strips any stray imageUrl/clickUrl and targets SPECIFIC_DEVICES (instA1 + instB1 only; NOT instA2!)
    const textEst = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns/estimate')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        targetMode: 'SPECIFIC_DEVICES',
        targetInstallationIds: [instA1.id, instB1.id],
      })
      .expect(201);
    expect(textEst.body.totalEstimatedInstallations).toBe(2);
    expect(textEst.body.affectedGames).toHaveLength(2);

    // Reject targeting-disabled game installation (Carrom Clash)
    const disabledReject = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns/estimate')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        targetMode: 'SPECIFIC_DEVICES',
        targetInstallationIds: [instA1.id, instDisabled.id],
      })
      .expect(400);
    expect(disabledReject.body.code).toBe('TARGET_INSTALLATIONS_INELIGIBLE');

    const textCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Type 1 Normal Text',
        notificationType: 'TEXT',
        title: 'Daily Bonus Ready',
        body: 'Open the game to collect your free reward.',
        targetMode: 'SPECIFIC_DEVICES',
        targetInstallationIds: [instA1.id, instB1.id],
      })
      .expect(201);
    cleanupCampaignIds.push(textCamp.body.id);
    expect(textCamp.body.notificationType).toBe('TEXT');
    expect(textCamp.body.imageUrl).toBeNull();
    expect(textCamp.body.clickUrl).toBeNull();

    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${textCamp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({})
      .expect(201);
    await waitForCampaignStatus(ctx.prisma, textCamp.body.id, ['COMPLETED']);

    const sentTokens = ctx.mockFcm.multicastCalls.flatMap((c) => c.tokens);
    expect(sentTokens).toContain(instA1.token);
    expect(sentTokens).toContain(instB1.token);
    expect(sentTokens).not.toContain(instA2.token);
    expect(sentTokens).not.toContain(instDisabled.token);
    expect(ctx.mockFcm.multicastCalls[0].payload.notificationType).toBe('TEXT');
    expect(ctx.mockFcm.multicastCalls[0].payload.imageUrl).toBeNull();
    expect(ctx.mockFcm.multicastCalls[0].payload.data.notificationType).toBe('TEXT');
    expect(ctx.mockFcm.multicastCalls[0].payload.data.clickUrl).toBeUndefined();

    // 2. Image-Based Notification -> sends imageUrl + data.imageUrl without clickUrl
    ctx.mockFcm.reset();
    const imgUrl = 'https://cdn.emperorsmartsolutions.com/promos/weekend-bonus.png';
    const imageCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Type 2 Rich Image',
        notificationType: 'IMAGE',
        title: 'Weekend Skin Drop',
        body: 'Check out our brand new visual theme!',
        imageUrl: imgUrl,
        targetMode: 'SPECIFIC_DEVICES',
        targetInstallationIds: [instA2.id],
      })
      .expect(201);
    cleanupCampaignIds.push(imageCamp.body.id);
    expect(imageCamp.body.notificationType).toBe('IMAGE');
    expect(imageCamp.body.imageUrl).toBe(imgUrl);
    expect(imageCamp.body.clickUrl).toBeNull();

    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${imageCamp.body.id}/send`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({})
      .expect(201);
    await waitForCampaignStatus(ctx.prisma, imageCamp.body.id, ['COMPLETED']);

    expect(ctx.mockFcm.multicastCalls).toHaveLength(1);
    expect(ctx.mockFcm.multicastCalls[0].tokens).toEqual([instA2.token]);
    expect(ctx.mockFcm.multicastCalls[0].payload.notificationType).toBe('IMAGE');
    expect(ctx.mockFcm.multicastCalls[0].payload.imageUrl).toBe(imgUrl);
    expect(ctx.mockFcm.multicastCalls[0].payload.data.image_url).toBe(imgUrl);
    expect(ctx.mockFcm.multicastCalls[0].payload.data.click_url).toBeUndefined();

    // 3. Image + Clickable URL Notification -> sends imageUrl + clickUrl + deepLink on both send and /test
    ctx.mockFcm.reset();
    const promoImg = 'https://cdn.emperorsmartsolutions.com/promos/championship.jpg';
    const promoClick = 'https://emperorsmartsolutions.com/tournaments/live';
    const imgUrlCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Type 3 Image + Clickable URL',
        notificationType: 'IMAGE_URL',
        title: 'Championship Live Now',
        body: 'Tap to open the championship page and claim rewards.',
        imageUrl: promoImg,
        clickUrl: promoClick,
        targetMode: 'SPECIFIC_DEVICES',
        targetInstallationIds: [instB1.id],
      })
      .expect(201);
    cleanupCampaignIds.push(imgUrlCamp.body.id);
    expect(imgUrlCamp.body.notificationType).toBe('IMAGE_URL');
    expect(imgUrlCamp.body.imageUrl).toBe(promoImg);
    expect(imgUrlCamp.body.clickUrl).toBe(promoClick);
    expect(imgUrlCamp.body.deepLink).toBe(promoClick);

    // Verify /test endpoint sends identical rich payload
    const testRes = await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${imgUrlCamp.body.id}/test`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({ installationId: instB1.id })
      .expect(201);
    expect(testRes.body.acceptedByFcm).toBe(true);
    expect(ctx.mockFcm.multicastCalls).toHaveLength(1);
    expect(ctx.mockFcm.multicastCalls[0].payload.notificationType).toBe('IMAGE_URL');
    expect(ctx.mockFcm.multicastCalls[0].payload.imageUrl).toBe(promoImg);
    expect(ctx.mockFcm.multicastCalls[0].payload.clickUrl).toBe(promoClick);
    expect(ctx.mockFcm.multicastCalls[0].payload.data.clickUrl).toBe(promoClick);
    expect(ctx.mockFcm.multicastCalls[0].payload.data.deepLink).toBe(promoClick);

    // Verify filtering campaigns by notificationType
    const listFiltered = await request(ctx.app.getHttpServer())
      .get('/api/v1/campaigns?notificationType=IMAGE_URL&limit=50')
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    expect(listFiltered.body.items.some((c: { id: string }) => c.id === imgUrlCamp.body.id)).toBe(true);
    expect(listFiltered.body.items.every((c: { notificationType: string }) => c.notificationType === 'IMAGE_URL')).toBe(
      true,
    );

    // Verify scheduling a SPECIFIC_DEVICES campaign works seamlessly
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const schedRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/schedules')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        campaignId: imgUrlCamp.body.id,
        scheduledForUtc: futureIso,
        displayTimezone: 'Asia/Kolkata',
      })
      .expect(201);
    expect(schedRes.body.status).toBe('SCHEDULED');

    // Verify template creation supports notificationType + clickUrl
    const tplRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        name: 'QA Image + URL Template',
        notificationType: 'IMAGE_URL',
        title: 'Special Event {{player_name}}',
        body: 'Tap to join the new challenge!',
        imageUrl: promoImg,
        clickUrl: 'essgame://events/weekend',
      })
      .expect(201);
    cleanupTemplateIds.push(tplRes.body.template.id);
    expect(tplRes.body.template.notificationType).toBe('IMAGE_URL');
    expect(tplRes.body.template.clickUrl).toBe('essgame://events/weekend');
  });

  it('uploads real PNG images securely with magic-byte validation, rejects spoofed SVG/HTML and unauth uploads, and serves publicly with safe headers', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);

    // 1x1 valid PNG bytes
    const validPng = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc000000301010018dd8db00000000049454e44ae426082',
      'hex',
    );

    // Unauthenticated upload blocked with 401
    await request(ctx.app.getHttpServer())
      .post('/api/v1/media/notification-images')
      .set('Content-Type', 'image/png')
      .send(validPng)
      .expect(401);

    // Spoofed SVG disguised as image/png rejected by magic-byte check with 400
    const spoofedSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const badRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/media/notification-images')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .set('Content-Type', 'image/png')
      .send(spoofedSvg)
      .expect(400);
    expect(badRes.body.code).toBe('INVALID_IMAGE_FILE');

    // Valid PNG upload succeeds and returns servable URL
    const okRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/media/notification-images')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .set('Content-Type', 'image/png')
      .send(validPng)
      .expect(201);
    expect(okRes.body.filename).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(okRes.body.mimeType).toBe('image/png');
    expect(okRes.body.sizeBytes).toBe(validPng.length);
    expect(okRes.body.url).toContain(`/api/v1/media/notification-images/${okRes.body.filename}`);
    cleanupMediaFiles.push(okRes.body.filename);

    // Public GET serves uploaded PNG without auth cookies and with safe security headers
    const serveRes = await request(ctx.app.getHttpServer())
      .get(`/api/v1/media/notification-images/${okRes.body.filename}`)
      .expect(200);
    expect(serveRes.headers['content-type']).toContain('image/png');
    expect(serveRes.headers['x-content-type-options']).toBe('nosniff');
    expect(serveRes.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.compare(Buffer.from(serveRes.body), validPng)).toBe(0);

    // Path traversal / invalid filename blocked cleanly
    await request(ctx.app.getHttpServer())
      .get('/api/v1/media/notification-images/..%2Fpackage.json')
      .expect(400);

    // Oversized image > 950 KB (above safe Android FCM 1 MB ceiling) rejected cleanly with 400 IMAGE_TOO_LARGE
    const hugePng = Buffer.concat([validPng, Buffer.alloc(960 * 1024, 0)]);
    const hugeRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/media/notification-images')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .set('Content-Type', 'image/png')
      .send(hugePng)
      .expect(400);
    expect(hugeRes.body.code).toBe('IMAGE_TOO_LARGE');

    // Uninstalled FID error classification marks permanent UNREGISTERED instead of transient
    expect(classifyFcmError('messaging/installation-id-not-registered')).toEqual({
      failureClass: 'PERMANENT_TOKEN',
      tokenInvalidationStatus: 'UNREGISTERED',
    });
  });
});
