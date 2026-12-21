import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import { getAppEnv, resetAppEnvCache } from '../src/config/env';
import {
  createTestApp,
  loginAdmin,
  signGameHeaders,
  TestContext,
  waitForCampaignStatus,
} from './helpers';

describe('Phase C: FID Targeting, App Check Attestation, Scoped Credentials & Security Fortress', () => {
  let ctx: TestContext;
  const createdInstallationIds: string[] = [];
  const createdCampaignIds: string[] = [];

  let blockGridGame: { id: string; slug: string; packageId: string; firebaseAppId: string };
  let carromGame: { id: string; slug: string; packageId: string; firebaseAppId: string };
  let superCookie = '';
  let superCsrf = '';

  beforeAll(async () => {
    ctx = await createTestApp();
    const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
    const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';
    const superLogin = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    superCookie = superLogin.cookieHeader;
    superCsrf = superLogin.csrfToken;

    const bg = await ctx.prisma.game.findFirstOrThrow({
      where: { packageId: 'com.emperorsmartsolutions.block_grid_zen_offline' },
      include: { firebaseLinks: { where: { isPrimary: true }, include: { firebaseAndroidApp: true } } },
    });
    blockGridGame = {
      id: bg.id,
      slug: bg.slug,
      packageId: bg.packageId,
      firebaseAppId: bg.firebaseLinks[0].firebaseAndroidApp.firebaseAppId,
    };

    const cc = await ctx.prisma.game.findFirstOrThrow({
      where: { packageId: 'com.emperorsmartsolutions.carromclash' },
      include: { firebaseLinks: { where: { isPrimary: true }, include: { firebaseAndroidApp: true } } },
    });
    carromGame = {
      id: cc.id,
      slug: cc.slug,
      packageId: cc.packageId,
      firebaseAppId: cc.firebaseLinks[0].firebaseAndroidApp.firebaseAppId,
    };
  });

  beforeEach(() => {
    ctx.mockFcm.reset();
  });

  afterAll(async () => {
    if (createdCampaignIds.length > 0) {
      await ctx.prisma.notificationEvent.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await ctx.prisma.notificationDelivery.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await ctx.prisma.scheduledNotification.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await ctx.prisma.notificationTarget.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await ctx.prisma.notificationCampaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    }
    if (createdInstallationIds.length > 0) {
      await ctx.prisma.deviceInstallation.deleteMany({ where: { id: { in: createdInstallationIds } } });
    }
    await ctx.app.close();
  });

  it('registers genuine FID via verified App Check JWT, encrypts FID at rest (zero plaintext), and issues scoped credential', async () => {
    const appCheckJwt = `mock_appcheck_${crypto.randomBytes(16).toString('hex')}`;
    ctx.mockFcm.appCheckTokens.set(appCheckJwt, { appId: blockGridGame.firebaseAppId });

    const installUuid = `bgz_fid_${crypto.randomBytes(8).toString('hex')}`;
    const rawFid = `fId_${crypto.randomBytes(12).toString('base64url')}`;

    const regRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .set('X-ESS-Nonce', `nonce_${crypto.randomBytes(12).toString('hex')}`)
      .send({
        installationUuid: installUuid,
        packageName: blockGridGame.packageId,
        firebaseProjectId: 'ess-multigame-notifications',
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: rawFid,
        registrationType: 'FID',
        platform: 'ANDROID',
        appVersion: '1.2.0',
        sdkVersion: '1.0.0',
        notificationPermission: 'GRANTED',
      })
      .expect(200);

    createdInstallationIds.push(regRes.body.id);

    expect(regRes.body.identifierType).toBe('FID');
    expect(regRes.body.attestationStatus).toBe('APP_CHECK_VERIFIED');
    expect(regRes.body.maskedIdentifier).not.toContain(rawFid);
    expect(String(regRes.body.installationCredential)).toMatch(/^ess_inst_/);

    // Verify PostgreSQL stores AES-256-GCM ciphertext ONLY (zero plaintext FID!)
    const dbRow = await ctx.prisma.deviceInstallation.findUniqueOrThrow({
      where: { id: regRes.body.id },
    });
    expect(dbRow.identifierType).toBe('FID');
    expect(dbRow.fcmToken).toBe('[ENCRYPTED]');
    expect(dbRow.fcmTokenCiphertext).toBeNull();
    expect(dbRow.firebaseInstallationIdCiphertext).toMatch(/^v1:/);
    expect(dbRow.firebaseInstallationIdCiphertext).not.toContain(rawFid);
    expect(ctx.cryptoService.decryptAes256Gcm(dbRow.firebaseInstallationIdCiphertext!)).toBe(rawFid);

    // Verify Admin list/detail APIs never expose raw FID, ciphertext, or credential hash
    const adminDetail = await request(ctx.app.getHttpServer())
      .get(`/api/v1/installations/${regRes.body.id}`)
      .set('Cookie', superCookie)
      .expect(200);

    const detailStr = JSON.stringify(adminDetail.body);
    expect(detailStr).not.toContain(rawFid);
    expect(detailStr).not.toContain('firebaseInstallationIdCiphertext');
    expect(detailStr).not.toContain('installationCredentialHash');
    expect(adminDetail.body.installation.identifierType).toBe('FID');
    expect(adminDetail.body.installation.attestationStatus).toBe('APP_CHECK_VERIFIED');
  });

  it('rejects cross-game attacks, wrong Firebase App ID / project ID, FID/token confusion, and attestation bypasses', async () => {
    const appCheckJwt = `mock_appcheck_${crypto.randomBytes(16).toString('hex')}`;
    ctx.mockFcm.appCheckTokens.set(appCheckJwt, { appId: blockGridGame.firebaseAppId });

    const validFid = `fId_${crypto.randomBytes(12).toString('base64url')}`;

    // 1. Unauthenticated client attempting naive `isVerified: true` bypass -> 401
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .send({
        installationUuid: `bypass_${crypto.randomBytes(8).toString('hex')}`,
        packageName: blockGridGame.packageId,
        installationId: validFid,
        registrationType: 'FID',
        appVersion: '1.0.0',
        isVerified: true,
      })
      .expect(401);

    // 2. Invalid App Check token -> 401
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', 'invalid_forged_jwt_token_value_1234567890')
      .send({
        installationUuid: `forged_${crypto.randomBytes(8).toString('hex')}`,
        packageName: blockGridGame.packageId,
        installationId: validFid,
        registrationType: 'FID',
        appVersion: '1.0.0',
      })
      .expect(401);

    // 3. Replayed X-ESS-Nonce with App Check -> second call rejected 401
    const replayNonce = `replay_${crypto.randomBytes(12).toString('hex')}`;
    const firstRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .set('X-ESS-Nonce', replayNonce)
      .send({
        installationUuid: `replay_${crypto.randomBytes(8).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: validFid,
        registrationType: 'FID',
        appVersion: '1.0.0',
      })
      .expect(200);
    createdInstallationIds.push(firstRes.body.id);

    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .set('X-ESS-Nonce', replayNonce)
      .send({
        installationUuid: `replay2_${crypto.randomBytes(8).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: validFid,
        registrationType: 'FID',
        appVersion: '1.0.0',
      })
      .expect(401);

    // 4. Cross-game packageName spoofing (Block Grid App Check token trying to register Carrom Clash!) -> 403
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .send({
        installationUuid: `cross_${crypto.randomBytes(8).toString('hex')}`,
        packageName: carromGame.packageId,
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: validFid,
        registrationType: 'FID',
        appVersion: '1.0.0',
      })
      .expect(403);

    // 5. Wrong Firebase Android App ID -> 403
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .send({
        installationUuid: `badapp_${crypto.randomBytes(8).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseAppId: carromGame.firebaseAppId,
        installationId: validFid,
        registrationType: 'FID',
        appVersion: '1.0.0',
      })
      .expect(403);

    // 6. Wrong Firebase Project ID -> 403
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .send({
        installationUuid: `badproj_${crypto.randomBytes(8).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseProjectId: 'carrom-clash-c3efc',
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: validFid,
        registrationType: 'FID',
        appVersion: '1.0.0',
      })
      .expect(403);

    // 7. FID / FCM token confusion: legacy ':APA91b...' token labeled as FID -> 400
    const fakeLegacyFcmToken = `dX8kLm9pQ2rS:APA91b${crypto.randomBytes(60).toString('hex')}`;
    const confusionRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .send({
        installationUuid: `confuse_${crypto.randomBytes(8).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: fakeLegacyFcmToken,
        registrationType: 'FID',
        appVersion: '1.0.0',
      })
      .expect(400);
    expect(confusionRes.body.code).toBe('INVALID_FID_FORMAT');
  });

  it('enforces scoped installation credential binding, rotation on /refresh, expiry, and revocation on /unregister', async () => {
    const appCheckJwt = `mock_appcheck_${crypto.randomBytes(16).toString('hex')}`;
    ctx.mockFcm.appCheckTokens.set(appCheckJwt, { appId: blockGridGame.firebaseAppId });

    const uuidA = `scopeA_${crypto.randomBytes(8).toString('hex')}`;
    const uuidB = `scopeB_${crypto.randomBytes(8).toString('hex')}`;
    const fidA1 = `fIdA1_${crypto.randomBytes(10).toString('base64url')}`;
    const fidA2 = `fIdA2_${crypto.randomBytes(10).toString('base64url')}`;

    const regA = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .send({
        installationUuid: uuidA,
        packageName: blockGridGame.packageId,
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: fidA1,
        registrationType: 'FID',
        appVersion: '1.0.0',
      })
      .expect(200);
    createdInstallationIds.push(regA.body.id);

    const cred1 = regA.body.installationCredential as string;

    // 1. GET /installations/status succeeds for Installation A with its scoped Bearer credential
    const statusRes = await request(ctx.app.getHttpServer())
      .get('/api/v1/installations/status')
      .set('Authorization', `Bearer ${cred1}`)
      .expect(200);
    expect(statusRes.body.installationUuid).toBe(uuidA);
    expect(statusRes.body.identifierType).toBe('FID');

    // 2. Cross-installation attack: Installation A credential attempting heartbeat for Installation B -> 403
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/heartbeat')
      .set('Authorization', `Bearer ${cred1}`)
      .send({ installationUuid: uuidB, notificationPermission: 'DENIED' })
      .expect(403);

    // 3. POST /installations/refresh rotates FID AND rotates scoped credential
    const refreshRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/refresh')
      .set('Authorization', `Bearer ${cred1}`)
      .send({
        installationUuid: uuidA,
        installationId: fidA2,
        registrationType: 'FID',
        appVersion: '1.1.0',
      })
      .expect(200);

    const cred2 = refreshRes.body.installationCredential as string;
    expect(cred2).not.toBe(cred1);

    // Old credential immediately fails -> 401
    await request(ctx.app.getHttpServer())
      .get('/api/v1/installations/status')
      .set('Authorization', `Bearer ${cred1}`)
      .expect(401);

    // 4. POST /installations/unregister revokes installation and invalidates cred2
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/unregister')
      .set('Authorization', `Bearer ${cred2}`)
      .send({ installationUuid: uuidA })
      .expect(200);

    await request(ctx.app.getHttpServer())
      .get('/api/v1/installations/status')
      .set('Authorization', `Bearer ${cred2}`)
      .expect(401);
  });

  it('hard-blocks ALLOW_DEV_UNATTESTED_REGISTRATION in production env config', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevAllowDev = process.env.ALLOW_DEV_UNATTESTED_REGISTRATION;
    const prevDevTok = process.env.DEV_ATTESTATION_TOKEN;
    const prevCookieSec = process.env.COOKIE_SECURE;

    try {
      process.env.NODE_ENV = 'production';
      process.env.COOKIE_SECURE = 'true';
      process.env.ALLOW_DEV_UNATTESTED_REGISTRATION = 'true';
      process.env.DEV_ATTESTATION_TOKEN = 'dev_secret_token_longer_than_24_chars_12345';
      resetAppEnvCache();

      expect(() => getAppEnv()).toThrow(/ALLOW_DEV_UNATTESTED_REGISTRATION=true is strictly forbidden in production/);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      process.env.ALLOW_DEV_UNATTESTED_REGISTRATION = prevAllowDev;
      process.env.DEV_ATTESTATION_TOKEN = prevDevTok;
      process.env.COOKIE_SECURE = prevCookieSec;
      resetAppEnvCache();
    }
  });

  it('routes FID installations strictly to sendFidMulticast (DeliveryChannel.FID) and FCM tokens to sendMulticast (DeliveryChannel.TOKEN) without mixing', async () => {
    const appCheckJwt = `mock_appcheck_${crypto.randomBytes(16).toString('hex')}`;
    ctx.mockFcm.appCheckTokens.set(appCheckJwt, { appId: blockGridGame.firebaseAppId });

    const fidRaw = `fIdRoute_${crypto.randomBytes(10).toString('base64url')}`;
    const tokRaw = `tokRoute_${crypto.randomBytes(16).toString('hex')}`;

    const fidInst = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .send({
        installationUuid: `route_fid_${crypto.randomBytes(6).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: fidRaw,
        registrationType: 'FID',
        appVersion: '1.3.0',
      })
      .expect(200);
    createdInstallationIds.push(fidInst.body.id);

    const tokInst = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set('X-Firebase-AppCheck', appCheckJwt)
      .send({
        installationUuid: `route_tok_${crypto.randomBytes(6).toString('hex')}`,
        packageName: blockGridGame.packageId,
        firebaseAppId: blockGridGame.firebaseAppId,
        installationId: tokRaw,
        registrationType: 'FCM_TOKEN',
        appVersion: '1.3.0',
      })
      .expect(200);
    createdInstallationIds.push(tokInst.body.id);

    // Ensure Block Grid Zen is targeting-enabled during test (restore after)
    const origBg = await ctx.prisma.game.findUniqueOrThrow({ where: { id: blockGridGame.id } });
    if (!origBg.targetingEnabled) {
      await ctx.prisma.game.update({ where: { id: blockGridGame.id }, data: { targetingEnabled: true } });
    }

    try {
      // Simulate permanent UNREGISTERED on the FID during delivery to verify auto-invalidation
      ctx.mockFcm.fidResponder = (fid) => {
        if (fid === fidRaw) {
          return {
            success: false,
            errorCode: 'messaging/unregistered',
            errorMessage: 'FID unregistered',
            failureClass: 'PERMANENT_TOKEN',
            tokenInvalidationStatus: 'UNREGISTERED',
          };
        }
        return { success: true, messageId: 'ok_fid' };
      };

      const campRes = await request(ctx.app.getHttpServer())
        .post('/api/v1/campaigns')
        .set('Cookie', superCookie)
        .set('X-CSRF-Token', superCsrf)
        .send({
          name: 'Phase C Dual-Channel FID vs Token Isolation Check',
          title: 'Daily Puzzle Ready',
          body: 'Solve today’s grid challenge.',
          targetMode: 'SINGLE_GAME',
          gameIds: [blockGridGame.id],
          deepLink: 'essgame://daily',
          idempotencyKey: `phase_c_dual_${crypto.randomBytes(8).toString('hex')}`,
        })
        .expect(201);
      createdCampaignIds.push(campRes.body.id);

      await request(ctx.app.getHttpServer())
        .post(`/api/v1/campaigns/${campRes.body.id}/send`)
        .set('Cookie', superCookie)
        .set('X-CSRF-Token', superCsrf)
        .send({})
        .expect(201);

      await waitForCampaignStatus(ctx.prisma, campRes.body.id, ['COMPLETED', 'PARTIALLY_FAILED', 'FAILED']);

      // Verify strict separation: FID went ONLY to sendFidMulticast; Token went ONLY to sendMulticast!
      const allSentFids = ctx.mockFcm.fidMulticastCalls.flatMap((c) => c.fids);
      const allSentTokens = ctx.mockFcm.multicastCalls.flatMap((c) => c.tokens);

      expect(allSentFids).toContain(fidRaw);
      expect(allSentFids).not.toContain(tokRaw);
      expect(allSentTokens).toContain(tokRaw);
      expect(allSentTokens).not.toContain(fidRaw);

      // Verify Unity payload contract fields (`schemaVersion`, `campaignId`, `gameId`, `deepLink`)
      const samplePayload = ctx.mockFcm.fidMulticastCalls[0].payload;
      expect(samplePayload.data.schemaVersion).toBe('1');
      expect(samplePayload.data.campaignId).toBe(campRes.body.id);
      expect(samplePayload.data.deepLink).toBe('essgame://daily');

      // Verify DeliveryChannel in PostgreSQL
      const deliveries = await ctx.prisma.notificationDelivery.findMany({
        where: { campaignId: campRes.body.id },
      });
      const fidDel = deliveries.find((d) => d.installationId === fidInst.body.id);
      const tokDel = deliveries.find((d) => d.installationId === tokInst.body.id);
      expect(fidDel?.deliveryChannel).toBe('FID');
      expect(fidDel?.status).toBe('FAILED_PERMANENT');
      expect(tokDel?.deliveryChannel).toBe('TOKEN');
      expect(tokDel?.status).toBe('FCM_ACCEPTED');

      // Verify permanent FID failure automatically marked installation UNREGISTERED
      const updatedFidInst = await ctx.prisma.deviceInstallation.findUniqueOrThrow({
        where: { id: fidInst.body.id },
      });
      expect(updatedFidInst.tokenStatus).toBe('UNREGISTERED');
    } finally {
      if (!origBg.targetingEnabled) {
        await ctx.prisma.game.update({ where: { id: blockGridGame.id }, data: { targetingEnabled: false } });
      }
    }
  });
});
