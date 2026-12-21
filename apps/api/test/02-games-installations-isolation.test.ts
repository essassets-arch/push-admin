import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import {
  createTestApp,
  loginAdmin,
  signGameHeaders,
  TestContext,
} from './helpers';

describe('02 — Game Registry, Firebase Mapping, HMAC Installation Security & Token Masking', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  const cleanupGameIds: string[] = [];
  const cleanupFirebaseAppIds: string[] = [];
  const cleanupInstallationIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    if (cleanupInstallationIds.length > 0) {
      await ctx.prisma.deviceInstallation.deleteMany({
        where: { id: { in: cleanupInstallationIds } },
      });
    }
    if (cleanupGameIds.length > 0) {
      await ctx.prisma.gameFirebaseApp.deleteMany({
        where: { gameId: { in: cleanupGameIds } },
      });
      await ctx.prisma.gameSdkKey.deleteMany({
        where: { gameId: { in: cleanupGameIds } },
      });
      await ctx.prisma.game.deleteMany({
        where: { id: { in: cleanupGameIds } },
      });
    }
    if (cleanupFirebaseAppIds.length > 0) {
      await ctx.prisma.firebaseAndroidApp.deleteMany({
        where: { id: { in: cleanupFirebaseAppIds } },
      });
    }
    await ctx.app.close();
  });

  it('verifies seeded preservation rules: Carrom Clash & Draft/Rejected games default to targetingEnabled=false', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    const res = await request(ctx.app.getHttpServer())
      .get('/api/v1/games?limit=50')
      .set('Cookie', sess.cookieHeader)
      .expect(200);

    const games = res.body.items as Array<{ slug: string; targetingEnabled: boolean }>;
    expect(games.length).toBeGreaterThanOrEqual(18);

    const disabledExpected = [
      'carrom_clash',
      'playzo_bowling',
      'apex_trail',
      'squad_breach',
      'sniper_shadow_protocol',
      'slinkbyte',
    ];
    for (const slug of disabledExpected) {
      const g = games.find((x) => x.slug === slug);
      expect(g, `Seeded game ${slug} must exist`).toBeDefined();
      expect(g!.targetingEnabled, `${slug} must have targetingEnabled=false`).toBe(false);
    }

    const pilot = games.find((x) => x.slug === 'block_grid_zen');
    expect(pilot).toBeDefined();
    expect(pilot!.targetingEnabled).toBe(true);
  });

  it('adds a future game dynamically without engine edits, links Firebase app, rejects duplicates, and rotates SDK keys', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    const suffix = crypto.randomBytes(4).toString('hex');
    const pkgId = `com.emperorsmartsolutions.future_${suffix}`;
    const fbAppId = `1:403886749307:android:qa${suffix}00000000`;

    const projectsRes = await request(ctx.app.getHttpServer())
      .get('/api/v1/firebase/projects')
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    const defaultProjectId = projectsRes.body.projects[0].id as string;

    const createRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/games')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        slug: `future_game_${suffix}`,
        name: `Future Game ${suffix}`,
        packageId: pkgId,
        currentVersion: '1.0.0',
        firebaseProjectId: defaultProjectId,
        firebaseAppId: fbAppId,
      })
      .expect(201);

    const gameId = createRes.body.game.id as string;
    cleanupGameIds.push(gameId);
    const fbRecord = await ctx.prisma.firebaseAndroidApp.findUnique({
      where: { firebaseAppId: fbAppId },
    });
    if (fbRecord) cleanupFirebaseAppIds.push(fbRecord.id);

    // SDK key returned once in response, but stored encrypted (never plaintext) in DB!
    const rawSecret = createRes.body.initialSdkCredential.secretPlaintext as string;
    const keyId = createRes.body.initialSdkCredential.keyId as string;
    expect(rawSecret.length).toBeGreaterThanOrEqual(32);

    const dbKey = await ctx.prisma.gameSdkKey.findUniqueOrThrow({ where: { keyId } });
    expect(dbKey.secretCiphertext).not.toContain(rawSecret);
    expect(dbKey.secretCiphertext.startsWith('v1:')).toBe(true);

    // Duplicate packageId rejected 409
    await request(ctx.app.getHttpServer())
      .post('/api/v1/games')
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .send({
        slug: `future_dup_${suffix}`,
        name: 'Duplicate Pkg',
        packageId: pkgId,
      })
      .expect(409);

    // Rotate SDK key returns new active keyId + secret
    const rotRes = await request(ctx.app.getHttpServer())
      .post(`/api/v1/games/${gameId}/sdk-keys/rotate`)
      .set('Cookie', sess.cookieHeader)
      .set('X-CSRF-Token', sess.csrfToken)
      .expect(201);
    expect(rotRes.body.keyId).not.toBe(keyId);
    expect(rotRes.body.secretPlaintext).toBeTruthy();
  });

  it('enforces HMAC auth, anti-replay nonces, cross-game package guard, duplicate token staleness, and strict token masking', async () => {
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    const pilotGame = await ctx.prisma.game.findUniqueOrThrow({
      where: { slug: 'block_grid_zen' },
      include: { sdkKeys: { where: { status: 'ACTIVE' }, take: 1 } },
    });
    const sdkKey = pilotGame.sdkKeys[0];
    const rawSecret = ctx.cryptoService.decryptAes256Gcm(sdkKey.secretCiphertext);

    const suffix = crypto.randomBytes(4).toString('hex');
    const instUuid1 = crypto.randomUUID();
    const instUuid2 = crypto.randomUUID();
    const rawToken1 = `fcm_tok_secret_value_${suffix}_A1234567890abcdef`;
    const rawToken2 = `fcm_tok_rotated_value_${suffix}_B9876543210fedcba`;

    const regBody = {
      installationUuid: instUuid1,
      packageId: pilotGame.packageId,
      fcmToken: rawToken1,
      appVersion: '1.1.1',
      osVersion: 'Android 14',
      deviceModel: 'Pixel 8',
      locale: 'en-IN',
      timezone: 'Asia/Kolkata',
      countryCode: 'IN',
      permissionStatus: 'GRANTED',
    };

    // 1. Missing HMAC headers -> 401
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .send(regBody)
      .expect(401);

    // 2. Expired timestamp (> 300s old) -> 401
    const expired = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret,
      method: 'POST',
      path: '/api/v1/installations/register',
      body: regBody,
      timestampSec: Math.floor(Date.now() / 1000) - 600,
    });
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set(expired.headers)
      .send(expired.rawBody)
      .expect(401);

    // 3. Invalid signature -> 401
    const badSig = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret: 'wrong_secret_0000000000000000000000000000',
      method: 'POST',
      path: '/api/v1/installations/register',
      body: regBody,
    });
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set(badSig.headers)
      .send(badSig.rawBody)
      .expect(401);

    // 4. Cross-game package spoofing -> 403
    const spoofBody = { ...regBody, packageId: 'com.emperorsmartsolutions.nonogramduelstudio' };
    const spoofReq = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret,
      method: 'POST',
      path: '/api/v1/installations/register',
      body: spoofBody,
    });
    const spoofRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set(spoofReq.headers)
      .send(spoofReq.rawBody)
      .expect(403);
    expect(spoofRes.body.code).toBe('PACKAGE_ID_MISMATCH');

    // 5. Valid HMAC register -> 200
    const validReq = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret,
      method: 'POST',
      path: '/api/v1/installations/register',
      body: regBody,
    });
    const regRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set(validReq.headers)
      .send(validReq.rawBody)
      .expect(200);
    const installationId1 = regRes.body.id as string;
    cleanupInstallationIds.push(installationId1);

    // 6. Replay exact same nonce -> 401 GAME_NONCE_REPLAYED
    const replayRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set(validReq.headers)
      .send(validReq.rawBody)
      .expect(401);
    expect(replayRes.body.code).toBe('GAME_NONCE_REPLAYED');

    // 7. Re-register same installationUuid with fresh nonce -> idempotent update (zero duplicates!)
    const reRegReq = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret,
      method: 'POST',
      path: '/api/v1/installations/register',
      body: { ...regBody, appVersion: '1.1.2' },
    });
    const reRegRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set(reRegReq.headers)
      .send(reRegReq.rawBody)
      .expect(200);
    expect(reRegRes.body.id).toBe(installationId1);

    // 8. Register a second installationUuid with the SAME FCM token -> marks first as STALE
    const dupTokenReq = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret,
      method: 'POST',
      path: '/api/v1/installations/register',
      body: { ...regBody, installationUuid: instUuid2 },
    });
    const dupTokenRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/register')
      .set(dupTokenReq.headers)
      .send(dupTokenReq.rawBody)
      .expect(200);
    const installationId2 = dupTokenRes.body.id as string;
    cleanupInstallationIds.push(installationId2);

    const firstAfterDup = await ctx.prisma.deviceInstallation.findUniqueOrThrow({
      where: { id: installationId1 },
    });
    expect(firstAfterDup.tokenStatus).toBe('STALE');

    // 9. Token refresh on installation 2 rotates token cleanly
    const refreshReq = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret,
      method: 'PATCH',
      path: '/api/v1/installations/token',
      body: {
        installationUuid: instUuid2,
        fcmToken: rawToken2,
      },
    });
    await request(ctx.app.getHttpServer())
      .patch('/api/v1/installations/token')
      .set(refreshReq.headers)
      .send(refreshReq.rawBody)
      .expect(200);

    // 10. Topic sync accepts game-namespaced topic and rejects generic/cross-game topics
    const goodTopicReq = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret,
      method: 'POST',
      path: '/api/v1/installations/topics/sync',
      body: {
        installationUuid: instUuid2,
        subscribedTopics: ['ess_game_block_grid_zen_announcements'],
      },
    });
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/topics/sync')
      .set(goodTopicReq.headers)
      .send(goodTopicReq.rawBody)
      .expect(200);

    const badTopicReq = signGameHeaders({
      keyId: sdkKey.keyId,
      rawSecret,
      method: 'POST',
      path: '/api/v1/installations/topics/sync',
      body: {
        installationUuid: instUuid2,
        subscribedTopics: ['ess_game_inkclash_announcements'],
      },
    });
    await request(ctx.app.getHttpServer())
      .post('/api/v1/installations/topics/sync')
      .set(badTopicReq.headers)
      .send(badTopicReq.rawBody)
      .expect(400);

    // 11. Admin GET /installations & GET /installations/:id MUST NEVER leak raw FCM tokens!
    const listRes = await request(ctx.app.getHttpServer())
      .get(`/api/v1/installations?gameId=${pilotGame.id}`)
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    const listStr = JSON.stringify(listRes.body);
    expect(listStr).not.toContain(rawToken1);
    expect(listStr).not.toContain(rawToken2);

    const detailRes = await request(ctx.app.getHttpServer())
      .get(`/api/v1/installations/${installationId2}`)
      .set('Cookie', sess.cookieHeader)
      .expect(200);
    const detailStr = JSON.stringify(detailRes.body);
    expect(detailStr).not.toContain(rawToken2);
    expect(detailRes.body.installation.fcmTokenMasked).toContain('••••••');
  });
});
