import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import { RedisService } from '../src/common/redis/redis.service';
import { createTestApp, loginAdmin, TestContext, waitForCampaignStatus } from './helpers';

describe('06 — Multi-Platform Android + iOS Support, Same-Bundle Isolation & Dual-Channel Dispatch', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  let superCookie = '';
  let superCsrf = '';

  const cleanupCampaignIds: string[] = [];
  const cleanupInstallationIds: string[] = [];
  let createdIosFirebaseAppDbId: string | null = null;
  let createdIosGameLinkId: string | null = null;

  let blockGridGame!: {
    id: string;
    slug: string;
    packageId: string;
    androidFirebaseAppId: string;
  };
  let syntheticIosAppId!: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    const redisClient = ctx.app.get(RedisService).getClient();
    if (redisClient) {
      const rlKeys = await redisClient.keys('rl:campaign:send*');
      if (rlKeys.length > 0) await redisClient.del(...rlKeys);
    }

    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    superCookie = sess.cookieHeader;
    superCsrf = sess.csrfToken;

    const bg = await ctx.prisma.game.findFirstOrThrow({
      where: { packageId: 'com.emperorsmartsolutions.block_grid_zen_offline' },
      include: {
        firebaseLinks: {
          where: { isPrimary: true },
          include: { firebaseAndroidApp: true },
        },
      },
    });
    const androidLink = bg.firebaseLinks.find((l) => l.firebaseAndroidApp.platform === 'ANDROID');
    if (!androidLink) {
      throw new Error('Expected Block Grid Zen Android primary Firebase app link.');
    }

    blockGridGame = {
      id: bg.id,
      slug: bg.slug,
      packageId: bg.packageId,
      androidFirebaseAppId: androidLink.firebaseAndroidApp.firebaseAppId,
    };

    syntheticIosAppId = `1:403886749307:ios:${crypto.randomBytes(10).toString('hex')}`;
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
    if (cleanupInstallationIds.length > 0) {
      await ctx.prisma.deviceInstallation.deleteMany({
        where: { id: { in: cleanupInstallationIds } },
      });
    }
    if (createdIosGameLinkId) {
      await ctx.prisma.gameFirebaseApp
        .delete({ where: { id: createdIosGameLinkId } })
        .catch(() => undefined);
    }
    if (createdIosFirebaseAppDbId) {
      await ctx.prisma.firebaseAndroidApp
        .delete({ where: { id: createdIosFirebaseAppDbId } })
        .catch(() => undefined);
    }
    await ctx.app.close();
  });

  it('links an iOS Firebase App sharing the identical Bundle ID alongside Android without disturbing Android', async () => {
    // Reject mismatched platform vs App ID format
    const badFormat = await request(ctx.app.getHttpServer())
      .post(`/api/v1/games/${blockGridGame.id}/firebase-apps`)
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        platform: 'IOS',
        packageName: blockGridGame.packageId,
        firebaseAppId: '1:403886749307:android:wrongplatformformat',
      })
      .expect(400);
    expect(badFormat.body.code).toBe('INVALID_IOS_FIREBASE_APP_ID');

    // Link valid iOS Firebase app using identical packageId / Bundle ID
    const linkRes = await request(ctx.app.getHttpServer())
      .post(`/api/v1/games/${blockGridGame.id}/firebase-apps`)
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        platform: 'IOS',
        packageName: blockGridGame.packageId,
        firebaseAppId: syntheticIosAppId,
        appleTeamId: 'ESS9TEAM01',
      })
      .expect(201);

    const links = linkRes.body.game.firebaseLinks as Array<{
      id: string;
      isPrimary: boolean;
      firebaseAndroidApp: {
        id: string;
        platform: string;
        firebaseAppId: string;
        appleTeamId: string | null;
      };
    }>;
    const iosLink = links.find((l) => l.firebaseAndroidApp.platform === 'IOS' && l.isPrimary);
    const androidLinkStillPrimary = links.find(
      (l) => l.firebaseAndroidApp.platform === 'ANDROID' && l.isPrimary,
    );
    expect(iosLink).toBeDefined();
    expect(androidLinkStillPrimary).toBeDefined();
    expect(iosLink?.firebaseAndroidApp.firebaseAppId).toBe(syntheticIosAppId);
    expect(iosLink?.firebaseAndroidApp.appleTeamId).toBe('ESS9TEAM01');
    createdIosFirebaseAppDbId = iosLink!.firebaseAndroidApp.id;
    createdIosGameLinkId = iosLink!.id;

    // Verify Games list exposes BOTH platforms and BOTH Firebase App IDs on the single game record
    const gamesRes = await request(ctx.app.getHttpServer())
      .get('/api/v1/games?limit=50')
      .set('Cookie', superCookie)
      .expect(200);

    const bgItem = (gamesRes.body.items as Array<Record<string, unknown>>).find(
      (g) => g.id === blockGridGame.id,
    );
    expect(bgItem).toBeDefined();
    expect(bgItem?.firebaseAppId).toBe(blockGridGame.androidFirebaseAppId);
    expect(bgItem?.iosFirebaseAppId).toBe(syntheticIosAppId);
    expect(bgItem?.platforms).toEqual(['ANDROID', 'IOS']);
  });

  it('registers an iOS FCM token via Apple App Check, blocks cross-platform spoofing, and filters /installations?platform=IOS', async () => {
    const iosAppCheckJwt = `mock_ios_appcheck_${crypto.randomBytes(12).toString('hex')}`;
    ctx.mockFcm.appCheckTokens.set(iosAppCheckJwt, { appId: syntheticIosAppId });

    // 1. Cross-platform spoof attempt: claim platform=ANDROID while presenting an iOS App Check JWT -> 403
    const spoofRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', iosAppCheckJwt)
      .set('X-ESS-Nonce', `nonce_${crypto.randomBytes(10).toString('hex')}`)
      .send({
        installationUuid: `ios_spoof_${crypto.randomBytes(6).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseProjectId: 'ess-multigame-notifications',
        firebaseAppId: syntheticIosAppId,
        installationId: `ios_tok_${crypto.randomBytes(16).toString('hex')}`,
        registrationType: 'FCM_TOKEN',
        platform: 'ANDROID',
        appVersion: '1.3.0',
        notificationPermission: 'GRANTED',
      })
      .expect(403);
    expect(spoofRes.body.code).toBe('PLATFORM_APP_MISMATCH');

    // 2. Genuine iOS device registration via Apple App Check
    const rawIosToken = `ios_fcm_token_${crypto.randomBytes(18).toString('hex')}`;
    const iosReg = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', iosAppCheckJwt)
      .set('X-ESS-Nonce', `nonce_${crypto.randomBytes(10).toString('hex')}`)
      .send({
        installationUuid: `ios_dev_${crypto.randomBytes(6).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseProjectId: 'ess-multigame-notifications',
        firebaseAppId: syntheticIosAppId,
        installationId: rawIosToken,
        registrationType: 'FCM_TOKEN',
        platform: 'IOS',
        appVersion: '1.3.0',
        osVersion: 'iOS 18.2',
        deviceModel: 'iPhone 16 Pro',
        locale: 'en-IN',
        timezone: 'Asia/Kolkata',
        notificationPermission: 'GRANTED',
      })
      .expect(200);

    cleanupInstallationIds.push(iosReg.body.id);
    expect(iosReg.body.identifierType).toBe('FCM_TOKEN');
    expect(iosReg.body.attestationStatus).toBe('APP_CHECK_VERIFIED');
    expect(iosReg.body.maskedIdentifier).not.toContain(rawIosToken);

    // 3. Genuine Android FID registration on the same game
    const androidAppCheckJwt = `mock_and_appcheck_${crypto.randomBytes(12).toString('hex')}`;
    ctx.mockFcm.appCheckTokens.set(androidAppCheckJwt, {
      appId: blockGridGame.androidFirebaseAppId,
    });
    const rawAndroidFid = `fId_${crypto.randomBytes(12).toString('base64url')}`;
    const androidReg = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', androidAppCheckJwt)
      .set('X-ESS-Nonce', `nonce_${crypto.randomBytes(10).toString('hex')}`)
      .send({
        installationUuid: `and_dev_${crypto.randomBytes(6).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseProjectId: 'ess-multigame-notifications',
        firebaseAppId: blockGridGame.androidFirebaseAppId,
        installationId: rawAndroidFid,
        registrationType: 'FID',
        platform: 'ANDROID',
        appVersion: '1.3.0',
        osVersion: 'Android 15',
        deviceModel: 'Samsung S25 FE',
        notificationPermission: 'GRANTED',
      })
      .expect(200);

    cleanupInstallationIds.push(androidReg.body.id);

    // 4. Verify Admin /installations?platform=IOS filters strictly to iOS devices
    const iosList = await request(ctx.app.getHttpServer())
      .get(`/api/v1/installations?gameId=${blockGridGame.id}&platform=IOS`)
      .set('Cookie', superCookie)
      .expect(200);

    const iosIds = (iosList.body.items as Array<{ id: string; platform: string }>).map((d) => d.id);
    expect(iosIds).toContain(iosReg.body.id);
    expect(iosIds).not.toContain(androidReg.body.id);
    for (const item of iosList.body.items as Array<{ platform: string }>) {
      expect(item.platform).toBe('IOS');
    }

    // 5. Verify SINGLE_GAME campaign dispatches to BOTH Android (FID) AND iOS (FCM_TOKEN) in one send!
    const dualCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        name: 'Dual Platform Image+URL Campaign',
        notificationType: 'IMAGE_URL',
        title: 'Weekend Event Live',
        body: 'Tap to join on Android & iOS!',
        imageUrl: 'https://push-api.emperorsmartsolutions.com/api/v1/media/notification-images/promo.jpg',
        clickUrl: 'https://emperorsmartsolutions.com/events',
        targetMode: 'SINGLE_GAME',
        gameIds: [blockGridGame.id],
      })
      .expect(201);
    cleanupCampaignIds.push(dualCamp.body.id);

    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${dualCamp.body.id}/send`)
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .expect(201);

    await waitForCampaignStatus(ctx.prisma, dualCamp.body.id, ['COMPLETED']);
    const completedDual = await ctx.prisma.notificationCampaign.findUniqueOrThrow({
      where: { id: dualCamp.body.id },
    });
    expect(completedDual.fcmAcceptedCount).toBeGreaterThanOrEqual(2);
    expect(ctx.mockFcm.fidMulticastCalls.some((c) => c.fids.includes(rawAndroidFid))).toBe(true);
    expect(
      ctx.mockFcm.multicastCalls.some(
        (c) =>
          c.tokens.includes(rawIosToken) &&
          c.payload.imageUrl ===
            'https://push-api.emperorsmartsolutions.com/api/v1/media/notification-images/promo.jpg' &&
          c.payload.clickUrl === 'https://emperorsmartsolutions.com/events',
      ),
    ).toBe(true);

    // 6. Verify SEGMENT with platform='IOS' targets strictly iOS devices (zero Android FIDs dispatched)
    ctx.mockFcm.reset();
    const iosOnlyCamp = await request(ctx.app.getHttpServer())
      .post('/api/v1/campaigns')
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .send({
        name: 'iOS Only Segment Campaign',
        notificationType: 'TEXT',
        title: 'iPhone Exclusive Update',
        body: 'Delivered strictly to iOS players.',
        targetMode: 'SEGMENT',
        gameIds: [blockGridGame.id],
        segmentFilter: {
          platform: 'IOS',
        },
      })
      .expect(201);
    cleanupCampaignIds.push(iosOnlyCamp.body.id);

    await request(ctx.app.getHttpServer())
      .post(`/api/v1/campaigns/${iosOnlyCamp.body.id}/send`)
      .set('Cookie', superCookie)
      .set('X-CSRF-Token', superCsrf)
      .expect(201);

    await waitForCampaignStatus(ctx.prisma, iosOnlyCamp.body.id, ['COMPLETED']);
    expect(ctx.mockFcm.fidMulticastCalls.length).toBe(0);
    expect(ctx.mockFcm.multicastCalls.some((c) => c.tokens.includes(rawIosToken))).toBe(true);
  });
});
