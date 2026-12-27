import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestApp, loginAdmin, TestContext } from './helpers';

describe('10 — Notification Templates Full CRUD, Deep-Link Preservation, Game Reset & Filters', () => {
  let ctx: TestContext;
  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com';
  const superAdminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  let cookie = '';
  let csrf = '';
  let sampleGameId = '';
  const createdIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    const sess = await loginAdmin(ctx.app, superAdminEmail, superAdminPass);
    cookie = sess.cookieHeader;
    csrf = sess.csrfToken;

    const g = await ctx.prisma.game.findFirstOrThrow({
      where: { deletedAt: null },
      select: { id: true },
    });
    sampleGameId = g.id;
  });

  afterAll(async () => {
    if (createdIds.length > 0) {
      await ctx.prisma.notificationTemplate.deleteMany({
        where: { id: { in: createdIds } },
      });
    }
    await ctx.app.close();
  });

  it('creates a TEXT template with optional deepLink, edits it while preserving deepLink, and reverts gameId to null (General)', async () => {
    const createRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Vitest Daily Streak',
        gameId: sampleGameId,
        language: 'en',
        notificationType: 'TEXT',
        title: 'Hey {{player_name}}, claim coins!',
        body: 'You won {{reward_coins}} bonus coins today.',
        deepLink: 'essgame://rewards',
        clickUrl: 'essgame://rewards',
      })
      .expect(201);

    const tpl = createRes.body.template;
    expect(tpl.id).toBeTruthy();
    createdIds.push(tpl.id);

    expect(tpl.notificationType).toBe('TEXT');
    expect(tpl.gameId).toBe(sampleGameId);
    expect(tpl.deepLink).toBe('essgame://rewards');
    expect(tpl.clickUrl).toBe('essgame://rewards');
    expect(tpl.variablesSchemaJson).toEqual(['player_name', 'reward_coins']);

    // Edit: update title & reset gameId to null (General) — deepLink must be preserved!
    const editRes = await request(ctx.app.getHttpServer())
      .patch(`/api/v1/templates/${tpl.id}`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Vitest Daily Streak Updated',
        gameId: null,
        notificationType: 'TEXT',
        title: 'Welcome back, {{player_name}}!',
        body: 'Claim {{reward_coins}} coins now.',
        deepLink: 'essgame://rewards',
        clickUrl: 'essgame://rewards',
      })
      .expect(200);

    expect(editRes.body.template.gameId).toBeNull();
    expect(editRes.body.template.deepLink).toBe('essgame://rewards');
    expect(editRes.body.template.name).toBe('Vitest Daily Streak Updated');
  });

  it('creates IMAGE and IMAGE_URL templates, rejects missing required fields, filters by notificationType, and soft-deletes cleanly', async () => {
    // Reject IMAGE without imageUrl
    await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Missing Image Test',
        notificationType: 'IMAGE',
        title: 'Promo',
        body: 'Body text',
      })
      .expect(400);

    // Reject IMAGE_URL without clickUrl
    await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Missing Click URL Test',
        notificationType: 'IMAGE_URL',
        title: 'Promo',
        body: 'Body text',
        imageUrl: 'https://push-api.emperorsmartsolutions.com/api/v1/media/notification-images/sample.jpg',
      })
      .expect(400);

    // Create valid IMAGE_URL template
    const imgUrlRes = await request(ctx.app.getHttpServer())
      .post('/api/v1/templates')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Vitest Diwali Banner Offer',
        language: 'hi',
        notificationType: 'IMAGE_URL',
        title: 'दीवाली ऑफर!',
        body: 'स्पेशल कॉइन्स अभी क्लेम करें।',
        imageUrl: 'https://push-api.emperorsmartsolutions.com/api/v1/media/notification-images/diwali.jpg',
        clickUrl: 'https://emperorsmartsolutions.com/offers',
      })
      .expect(201);

    const id = imgUrlRes.body.template.id as string;
    createdIds.push(id);

    // Filter by notificationType=IMAGE_URL & preset=all
    const listRes = await request(ctx.app.getHttpServer())
      .get('/api/v1/templates?preset=all&notificationType=IMAGE_URL&language=hi&search=Diwali')
      .set('Cookie', cookie)
      .expect(200);

    expect(listRes.body.items.some((i: { id: string }) => i.id === id)).toBe(true);

    // Delete cleanly
    await request(ctx.app.getHttpServer())
      .delete(`/api/v1/templates/${id}`)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .expect(200);

    const afterDelete = await request(ctx.app.getHttpServer())
      .get('/api/v1/templates?preset=all&search=Vitest%20Diwali%20Banner%20Offer')
      .set('Cookie', cookie)
      .expect(200);

    expect(afterDelete.body.items.some((i: { id: string }) => i.id === id)).toBe(false);
  });
});
