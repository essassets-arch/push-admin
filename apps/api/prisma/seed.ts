import 'dotenv/config';
import crypto from 'node:crypto';
import argon2 from 'argon2';
import { AdminRoleCode, AppPlatform, GameStatus, PrismaClient } from '@prisma/client';
import { PERMISSION_CODES, ROLE_PERMISSION_MATRIX } from '@ess-push/shared';

const prisma = new PrismaClient();

const VERIFIED_18_GAMES = [
  {
    slug: 'block_grid_zen',
    name: 'Block Grid Zen',
    packageId: 'com.emperorsmartsolutions.block_grid_zen_offline',
    firebaseAppId: '1:403886749307:android:84e86a26eebf5b0a96d4de',
    currentVersion: '1.1.1',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_block_grid_alerts',
    deepLinkScheme: 'blockgrid',
  },
  {
    slug: 'inkclash',
    name: 'InkClash: Nonogram Duel',
    packageId: 'com.emperorsmartsolutions.nonogramduelstudio',
    firebaseAppId: '1:403886749307:android:23ab97e7aa02b11c96d4de',
    currentVersion: '2.2.2',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'emperor_duel_alerts',
    deepLinkScheme: 'inkclash',
  },
  {
    slug: 'snack_and_ladder',
    name: 'The Snack & Ladder Multiplayer',
    packageId: 'com.emperorsmartsolutions.snackandladdermultiplayer',
    firebaseAppId: '1:403886749307:android:1efc5c0c0117d12e96d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_snack_ladder_alerts',
    deepLinkScheme: 'snackladder',
  },
  {
    slug: 'slinkbyte',
    name: 'SlinkByte',
    packageId: 'com.emperorsmartsolutions.slinkbyte',
    firebaseAppId: '1:403886749307:android:7bfa85e55b0c276e96d4de',
    currentVersion: '1.0.0',
    status: GameStatus.DRAFT,
    targetingEnabled: false,
    defaultChannelId: 'ess_slinkbyte_alerts',
    deepLinkScheme: 'slinkbyte',
  },
  {
    slug: 'flipora',
    name: 'FLIPORA - Classic Card Game',
    packageId: 'com.aviralshukla.flipora',
    firebaseAppId: '1:403886749307:android:2131a7b50011b61796d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_flipora_alerts',
    deepLinkScheme: 'flipora',
  },
  {
    slug: 'carrom_clash',
    name: 'Carrom Clash',
    packageId: 'com.emperorsmartsolutions.carromclash',
    firebaseAppId: '1:403886749307:android:ee1e52da3229272296d4de',
    currentVersion: '1.0.16',
    status: GameStatus.PAUSED,
    targetingEnabled: false,
    defaultChannelId: 'ess_carrom_alerts',
    deepLinkScheme: 'carromclash',
  },
  {
    slug: 'obsidrop',
    name: 'Obsidrop: Tower Smash 3D',
    packageId: 'com.obsidrop.game',
    firebaseAppId: '1:403886749307:android:d1ef977f7ab863a996d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_obsidrop_alerts',
    deepLinkScheme: 'obsidrop',
  },
  {
    slug: 'tic_tac_toe',
    name: 'Tic Tac Toe',
    packageId: 'com.emperorsmartsolutions.com.tictalctoe',
    firebaseAppId: '1:403886749307:android:16a2b18306e4620796d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_tictactoe_alerts',
    deepLinkScheme: 'esstictactoe',
  },
  {
    slug: 'chess_arena',
    name: 'Chess Arena',
    packageId: 'com.emperorsmartsolutions.com',
    firebaseAppId: '1:403886749307:android:73ddd2fa3420a93996d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_chess_alerts',
    deepLinkScheme: 'chessarena',
  },
  {
    slug: 'smack_sprint',
    name: 'Smack Sprint',
    packageId: 'com.smacksprint.runner',
    firebaseAppId: '1:403886749307:android:a85543acf553842596d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_smacksprint_alerts',
    deepLinkScheme: 'smacksprint',
  },
  {
    slug: 'twist_and_timber',
    name: 'Twist & Timber',
    packageId: 'com.emperorsmartsolution.com',
    firebaseAppId: '1:403886749307:android:b481cc152a09bf6796d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_twisttimber_alerts',
    deepLinkScheme: 'twisttimber',
  },
  {
    slug: 'fruit_slash',
    name: 'Fruit Slash',
    packageId: 'com.emperorsmartsolutions.fruitslash',
    firebaseAppId: '1:403886749307:android:c8543460fc942eee96d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_fruitslash_alerts',
    deepLinkScheme: 'fruitslash',
  },
  {
    slug: 'neon_ball_runner',
    name: 'Neon Ball Runner 3D',
    packageId: 'com.emperorsmartsolutions.neonballrunner',
    firebaseAppId: '1:403886749307:android:d2788a196ded220696d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_neonball_alerts',
    deepLinkScheme: 'neonballrunner',
  },
  {
    slug: 'brick_glide',
    name: 'Brick Glide',
    packageId: 'com.brickrush.game',
    firebaseAppId: '1:403886749307:android:c55a7f0774f7afe596d4de',
    currentVersion: '1.0.0',
    status: GameStatus.ACTIVE,
    targetingEnabled: true,
    defaultChannelId: 'ess_brickglide_alerts',
    deepLinkScheme: 'brickglide',
  },
  {
    slug: 'playzo_bowling',
    name: 'Playzo Bowling',
    packageId: 'com.emperorsmartsolutions.playzobowling',
    firebaseAppId: '1:403886749307:android:aa0a857e2af1a4d796d4de',
    currentVersion: '1.0.0',
    status: GameStatus.DRAFT,
    targetingEnabled: false,
    defaultChannelId: 'ess_playzobowling_alerts',
    deepLinkScheme: 'playzobowling',
  },
  {
    slug: 'apex_trail',
    name: 'Apex Trail',
    packageId: 'com.emperorsmartsolutions.apextrail',
    firebaseAppId: '1:403886749307:android:e720b21da1eb415696d4de',
    currentVersion: '1.0.0',
    status: GameStatus.DRAFT,
    targetingEnabled: false,
    defaultChannelId: 'ess_apextrail_alerts',
    deepLinkScheme: 'apextrail',
  },
  {
    slug: 'squad_breach',
    name: 'Squad Breach: Bridge War 3D',
    packageId: 'com.emperorsmartsolutions.squadbreach',
    firebaseAppId: '1:403886749307:android:7ff000f4ecd7318496d4de',
    currentVersion: '1.0.0',
    status: GameStatus.DRAFT,
    targetingEnabled: false,
    defaultChannelId: 'ess_squadbreach_alerts',
    deepLinkScheme: 'squadbreach',
  },
  {
    slug: 'sniper_shadow_protocol',
    name: 'Sniper: Shadow Protocol',
    packageId: 'com.emperorsmartsolutions.shadowprotocol',
    firebaseAppId: '1:403886749307:android:9e849c067004847296d4de',
    currentVersion: '1.0.0',
    status: GameStatus.PAUSED,
    targetingEnabled: false,
    defaultChannelId: 'ess_shadowprotocol_alerts',
    deepLinkScheme: 'shadowprotocol',
  },
] as const;

function encryptSecret(plaintext: string): string {
  const keyHex = process.env.APP_ENCRYPTION_KEY;
  if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error('APP_ENCRYPTION_KEY must be a 64-char hex string (32 bytes) for AES-256-GCM');
  }
  const key = Buffer.from(keyHex, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

async function main() {
  // 1. Seed Roles & Permissions
  const roleDescriptions: Record<AdminRoleCode, { name: string; description: string }> = {
    SUPER_ADMIN: { name: 'Super Admin', description: 'Full access to all games, campaigns, Firebase settings, and team accounts.' },
    ADMIN: { name: 'Admin', description: 'Manage games, devices, campaigns, schedules, templates, and view activity logs.' },
    CAMPAIGN_MANAGER: { name: 'Campaign Manager', description: 'Create, schedule, test, and send notifications and manage templates.' },
    VIEWER: { name: 'Viewer', description: 'Read-only access to overview, games, devices, campaigns, and analytics.' },
  };

  const permMap = new Map<string, string>();
  for (const code of PERMISSION_CODES) {
    const [moduleName] = code.split(':');
    const perm = await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, module: moduleName, description: `Permission for ${code}` },
    });
    permMap.set(code, perm.id);
  }

  const roleMap = new Map<AdminRoleCode, string>();
  for (const roleCode of Object.keys(roleDescriptions) as AdminRoleCode[]) {
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      update: { name: roleDescriptions[roleCode].name, description: roleDescriptions[roleCode].description },
      create: { code: roleCode, ...roleDescriptions[roleCode] },
    });
    roleMap.set(roleCode, role.id);

    for (const permCode of ROLE_PERMISSION_MATRIX[roleCode]) {
      const permissionId = permMap.get(permCode)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }

  // 2. Seed Default Super Admin (only if email does not exist yet)
  const adminEmail = (process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@emperorsmartsolutions.com').trim().toLowerCase();
  const adminName = process.env.SEED_SUPER_ADMIN_NAME || 'ESS Studio Admin';
  const adminPass = process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  const existingAdmin = await prisma.adminUser.findUnique({ where: { email: adminEmail } });
  let superAdminId: string;
  if (!existingAdmin) {
    const passwordHash = await argon2.hash(adminPass, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    const created = await prisma.adminUser.create({
      data: {
        email: adminEmail,
        fullName: adminName,
        passwordHash,
        roleId: roleMap.get(AdminRoleCode.SUPER_ADMIN)!,
      },
    });
    superAdminId = created.id;
  } else {
    superAdminId = existingAdmin.id;
  }

  // 3. Seed ONE Unified Firebase Project (ESS-MULTIGAME-NOTIFICATIONS)
  const project = await prisma.firebaseProject.upsert({
    where: { projectId: 'ess-multigame-notifications' },
    update: {
      projectNumber: '403886749307',
      displayName: 'ESS-MULTIGAME-NOTIFICATIONS',
      fcmSenderId: '403886749307',
      serviceAccountEmail: 'firebase-adminsdk-fbsvc@ess-multigame-notifications.iam.gserviceaccount.com',
      credentialVaultRef: 'env:FIREBASE_SERVICE_ACCOUNT_PATH',
      isDefault: true,
      active: true,
    },
    create: {
      projectId: 'ess-multigame-notifications',
      projectNumber: '403886749307',
      displayName: 'ESS-MULTIGAME-NOTIFICATIONS',
      fcmSenderId: '403886749307',
      serviceAccountEmail: 'firebase-adminsdk-fbsvc@ess-multigame-notifications.iam.gserviceaccount.com',
      credentialVaultRef: 'env:FIREBASE_SERVICE_ACCOUNT_PATH',
      isDefault: true,
      active: true,
    },
  });

  // 4. Seed all 18 Verified Play Console Games + Firebase Android Apps + Mappings + Initial SDK Keys
  for (const g of VERIFIED_18_GAMES) {
    const game = await prisma.game.upsert({
      where: { slug: g.slug },
      update: {
        name: g.name,
        packageId: g.packageId,
        currentVersion: g.currentVersion,
        defaultChannelId: g.defaultChannelId,
        deepLinkScheme: g.deepLinkScheme,
      },
      create: {
        slug: g.slug,
        name: g.name,
        packageId: g.packageId,
        platform: AppPlatform.ANDROID,
        currentVersion: g.currentVersion,
        status: g.status,
        targetingEnabled: g.targetingEnabled,
        defaultChannelId: g.defaultChannelId,
        deepLinkScheme: g.deepLinkScheme,
      },
    });

    const fbApp = await prisma.firebaseAndroidApp.upsert({
      where: { firebaseAppId: g.firebaseAppId },
      update: {
        packageName: g.packageId,
        displayName: g.name,
        active: true,
      },
      create: {
        firebaseProjectId: project.id,
        firebaseAppId: g.firebaseAppId,
        packageName: g.packageId,
        displayName: g.name,
        active: true,
      },
    });

    await prisma.gameFirebaseApp.upsert({
      where: { gameId_firebaseAndroidAppId: { gameId: game.id, firebaseAndroidAppId: fbApp.id } },
      update: { isPrimary: true },
      create: { gameId: game.id, firebaseAndroidAppId: fbApp.id, isPrimary: true },
    });

    const existingKey = await prisma.gameSdkKey.findFirst({ where: { gameId: game.id, status: 'ACTIVE' } });
    if (!existingKey) {
      const keyId = `essgk_${g.slug.slice(0, 12)}_${crypto.randomBytes(4).toString('hex')}`;
      const rawSecret = crypto.randomBytes(32).toString('hex');
      await prisma.gameSdkKey.create({
        data: {
          gameId: game.id,
          keyId,
          secretCiphertext: encryptSecret(rawSecret),
          keyVersion: 1,
          status: 'ACTIVE',
        },
      });
    }
  }

  // 5. Seed Reusable Starter Templates (English + Hindi) if none exist
  const existingTemplates = await prisma.notificationTemplate.count();
  if (existingTemplates === 0) {
    await prisma.notificationTemplate.createMany({
      data: [
        {
          name: 'Daily Reward Ready (English)',
          language: 'en',
          title: 'Your Daily Bonus Is Ready, {{player_name}}!',
          body: 'Claim {{reward_coins}} bonus coins and keep your streak alive today.',
          deepLink: 'essgame://rewards',
          customPayloadJson: { screen: 'rewards', category: 'retention' },
          variablesSchemaJson: ['player_name', 'reward_coins'],
          createdById: superAdminId,
        },
        {
          name: 'Daily Reward Ready (Hindi)',
          language: 'hi',
          title: '{{player_name}}, आपका डेली रिवॉर्ड तैयार है!',
          body: 'आज के {{reward_coins}} बोनस कॉइन्स क्लेम करें और अपनी स्ट्रीक बचाएं।',
          deepLink: 'essgame://rewards',
          customPayloadJson: { screen: 'rewards', category: 'retention' },
          variablesSchemaJson: ['player_name', 'reward_coins'],
          createdById: superAdminId,
        },
        {
          name: 'Weekend Tournament Live (English)',
          language: 'en',
          title: '{{tournament_name}} Starts Now!',
          body: 'Join live tables and climb the leaderboard before {{end_time}}.',
          deepLink: 'essgame://tournament',
          customPayloadJson: { screen: 'tournament', category: 'event' },
          variablesSchemaJson: ['tournament_name', 'end_time'],
          createdById: superAdminId,
        },
        {
          name: 'Weekend Tournament Live (Hindi)',
          language: 'hi',
          title: '{{tournament_name}} शुरू हो गया है!',
          body: 'अभी जुड़ें और {{end_time}} से पहले लीडरबोर्ड पर टॉप रैंक हासिल करें।',
          deepLink: 'essgame://tournament',
          customPayloadJson: { screen: 'tournament', category: 'event' },
          variablesSchemaJson: ['tournament_name', 'end_time'],
          createdById: superAdminId,
        },
      ],
    });
  }

  console.log(
    `[SEED OK] Roles=4, Permissions=${PERMISSION_CODES.length}, FirebaseProject=${project.projectId}, Games=${VERIFIED_18_GAMES.length}, Admin=${adminEmail}`,
  );
}

main()
  .catch((err) => {
    console.error('[SEED ERROR]', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
