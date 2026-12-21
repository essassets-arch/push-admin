import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import { createTestApp, extractCookies, loginAdmin, TestContext } from './helpers';

describe('01 — Authentication, CSRF, Refresh Reuse Revocation, RBAC & Red-Team Security', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';
  const createdAdminIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    if (createdAdminIds.length > 0) {
      await ctx.prisma.adminAuditLog.deleteMany({
        where: { actorAdminId: { in: createdAdminIds } },
      });
      await ctx.prisma.adminUser.deleteMany({
        where: { id: { in: createdAdminIds } },
      });
    }
    await ctx.app.close();
  });

  it('rejects unauthenticated access across protected admin routes (default-deny 401)', async () => {
    const protectedEndpoints = [
      '/api/v1/auth/me',
      '/api/v1/games',
      '/api/v1/installations',
      '/api/v1/campaigns',
      '/api/v1/schedules',
      '/api/v1/templates',
      '/api/v1/analytics/overview',
      '/api/v1/admins',
      '/api/v1/audit-logs',
    ];
    for (const url of protectedEndpoints) {
      const res = await request(ctx.app.getHttpServer()).get(url);
      expect(res.status, `Expected 401 for ${url}`).toBe(401);
    }
  });

  it('logs in Super Admin with HttpOnly cookies, enforces CSRF on writes, and exposes /auth/me', async () => {
    const loginRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: superAdminEmail, password: superAdminPass })
      .expect(200);

    const setCookies = (loginRes.headers['set-cookie'] as unknown as string[]) || [];
    const accessCookieStr = setCookies.find((c) => c.startsWith('ess_push_access='));
    const refreshCookieStr = setCookies.find((c) => c.startsWith('ess_push_refresh='));
    expect(accessCookieStr).toContain('HttpOnly');
    expect(refreshCookieStr).toContain('HttpOnly');

    const cookies = extractCookies(loginRes);
    const cookieHeader = `ess_push_access=${cookies['ess_push_access']}; ess_push_refresh=${cookies['ess_push_refresh']}; ess_push_csrf=${cookies['ess_push_csrf']}`;

    const meRes = await request(ctx.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader)
      .expect(200);
    expect(meRes.body.admin.email).toBe(superAdminEmail);
    expect(meRes.body.admin.role).toBe('SUPER_ADMIN');

    // Cookie-authenticated state mutation WITHOUT X-CSRF-Token MUST be blocked with 403
    const noCsrfRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', cookieHeader)
      .send({
        name: 'CSRF Should Fail',
        language: 'en',
        title: 'Blocked',
        body: 'Should fail without CSRF token',
      })
      .expect(403);
    expect(noCsrfRes.body.code).toBe('CSRF_INVALID');

    // Logout with valid CSRF token revokes refresh session
    await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', cookies['ess_push_csrf'])
      .expect(200);

    // Refresh after logout MUST fail 401
    await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `ess_push_refresh=${cookies['ess_push_refresh']}`)
      .expect(401);
  });

  it('rotates refresh tokens and revokes entire family on token reuse attack', async () => {
    const session = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    const r1 = session.cookies['ess_push_refresh'];

    // Legitimate rotation R1 -> R2
    const rot1 = await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `ess_push_refresh=${r1}`)
      .expect(200);
    const r2 = extractCookies(rot1)['ess_push_refresh'];
    expect(r2).toBeTruthy();
    expect(r2).not.toBe(r1);

    // Attacker replays stolen R1 -> MUST fail 401 AND revoke family (including R2!)
    await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `ess_push_refresh=${r1}`)
      .expect(401);

    // Victim's R2 must now ALSO be revoked due to family compromise detection!
    await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `ess_push_refresh=${r2}`)
      .expect(401);
  });

  it('enforces RBAC across ADMIN, CAMPAIGN_MANAGER, and VIEWER roles and protects last SUPER_ADMIN', async () => {
    const superSess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    const suffix = crypto.randomBytes(4).toString('hex');
    const roleEmails = {
      ADMIN: `qa.admin.${suffix}@emperorsmartsolutions.com`,
      CAMPAIGN_MANAGER: `qa.cm.${suffix}@emperorsmartsolutions.com`,
      VIEWER: `qa.viewer.${suffix}@emperorsmartsolutions.com`,
    };
    const rolePassword = `QaSecure!${suffix}99`;

    // Mass-assignment check: injecting unknown property on POST /admins must fail 400
    await request(ctx.app.getHttpServer())
      .post('/api/v1/admins')
      .set('Cookie', superSess.cookieHeader)
      .set('X-CSRF-Token', superSess.csrfToken)
      .send({
        email: `bad.${suffix}@emperorsmartsolutions.com`,
        fullName: 'Bad Actor',
        password: rolePassword,
        roleCode: 'VIEWER',
        isSuperUserOverride: true,
      })
      .expect(400);

    for (const [roleCode, email] of Object.entries(roleEmails)) {
      const created = await request(ctx.app.getHttpServer())
        .post('/api/v1/admins')
        .set('Cookie', superSess.cookieHeader)
        .set('X-CSRF-Token', superSess.csrfToken)
        .send({ email, fullName: `QA ${roleCode}`, password: rolePassword, roleCode })
        .expect(201);
      expect(created.body.passwordHash).toBeUndefined();
      createdAdminIds.push(created.body.id);
    }

    // Cannot disable or demote the sole active SUPER_ADMIN
    const superRecord = await ctx.prisma.adminUser.findUniqueOrThrow({
      where: { email: superAdminEmail },
    });
    const demoteRes = await request(ctx.app.getHttpServer())
      .patch(`/api/v1/admins/${superRecord.id}`)
      .set('Cookie', superSess.cookieHeader)
      .set('X-CSRF-Token', superSess.csrfToken)
      .send({ roleCode: 'ADMIN' })
      .expect(400);
    expect(demoteRes.body.code).toBe('LAST_SUPER_ADMIN_PROTECTED');

    // VIEWER: allowed reads, forbidden writes & admin/audit reads
    const viewerSess = await loginAdmin(ctx.app, roleEmails.VIEWER, rolePassword);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/analytics/overview')
      .set('Cookie', viewerSess.cookieHeader)
      .expect(200);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/games')
      .set('Cookie', viewerSess.cookieHeader)
      .expect(200);
    await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', viewerSess.cookieHeader)
      .set('X-CSRF-Token', viewerSess.csrfToken)
      .send({ name: 'Nope', language: 'en', title: 'Hi', body: 'Blocked' })
      .expect(403);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/admins')
      .set('Cookie', viewerSess.cookieHeader)
      .expect(403);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Cookie', viewerSess.cookieHeader)
      .expect(403);

    // CAMPAIGN_MANAGER: allowed templates/campaigns, forbidden games:write & admins
    const cmSess = await loginAdmin(ctx.app, roleEmails.CAMPAIGN_MANAGER, rolePassword);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/campaigns')
      .set('Cookie', cmSess.cookieHeader)
      .expect(200);
    await request(ctx.app.getHttpServer())
      .post('/api/v1/games')
      .set('Cookie', cmSess.cookieHeader)
      .set('X-CSRF-Token', cmSess.csrfToken)
      .send({ slug: 'unauth_game', name: 'Unauth', packageId: 'com.test.unauth' })
      .expect(403);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/admins')
      .set('Cookie', cmSess.cookieHeader)
      .expect(403);

    // ADMIN: allowed audit-logs, forbidden /admins management
    const adminSess = await loginAdmin(ctx.app, roleEmails.ADMIN, rolePassword);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Cookie', adminSess.cookieHeader)
      .expect(200);
    await request(ctx.app.getHttpServer())
      .get('/api/v1/admins')
      .set('Cookie', adminSess.cookieHeader)
      .expect(403);
  });

  it('blocks login brute force with progressive lockout & resists X-Forwarded-For spoofing', async () => {
    const superSess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    const suffix = crypto.randomBytes(4).toString('hex');
    const victimEmail = `qa.lockout.${suffix}@emperorsmartsolutions.com`;
    const victimPass = `LockTest!${suffix}88`;

    const created = await request(ctx.app.getHttpServer())
      .post('/api/v1/admins')
      .set('Cookie', superSess.cookieHeader)
      .set('X-CSRF-Token', superSess.csrfToken)
      .send({ email: victimEmail, fullName: 'QA Lockout', password: victimPass, roleCode: 'VIEWER' })
      .expect(201);
    createdAdminIds.push(created.body.id);

    // Attempt 5 failed logins while spoofing rotating X-Forwarded-For headers
    for (let i = 1; i <= 5; i++) {
      const res = await request(ctx.app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `198.51.100.${i}`)
        .send({ email: victimEmail, password: 'WrongPassword!123' });
      expect([401, 423, 429]).toContain(res.status);
    }

    // 6th attempt even with a brand-new spoofed X-Forwarded-For AND the RIGHT password must be blocked!
    const blockedRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.99')
      .send({ email: victimEmail, password: victimPass });
    expect([423, 429]).toContain(blockedRes.status);
  });
});
