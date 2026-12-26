import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AppPlatform, GameStatus, Prisma } from '@prisma/client';
import crypto from 'node:crypto';
import { CryptoService } from '../../common/crypto/crypto.service';
import { resolveOptionalIstDateRange } from '../../common/date/date-range.util';
import { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateGameDto, LinkGameFirebaseAppDto, UpdateGameDto } from './games.dto';

const ALLOWED_GAME_SORTS: Record<string, Prisma.GameOrderByWithRelationInput> = {
  name_asc: { name: 'asc' },
  name_desc: { name: 'desc' },
  created_desc: { createdAt: 'desc' },
  created_asc: { createdAt: 'asc' },
  activity_desc: { lastActivityAt: 'desc' },
};

@Injectable()
export class GamesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly auditService: AuditService,
  ) {}

  async list(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: GameStatus;
    targetingEnabled?: string;
    sort?: string;
    preset?: string;
    from?: string;
    to?: string;
  }) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const range = resolveOptionalIstDateRange({
      preset: params.preset,
      from: params.from,
      to: params.to,
    });
    const where: Prisma.GameWhereInput = { deletedAt: null };
    if (params.status) where.status = params.status;
    if (params.targetingEnabled === 'true') where.targetingEnabled = true;
    if (params.targetingEnabled === 'false') where.targetingEnabled = false;
    if (params.search) {
      where.OR = [
        { name: { contains: params.search, mode: 'insensitive' } },
        { slug: { contains: params.search, mode: 'insensitive' } },
        { packageId: { contains: params.search, mode: 'insensitive' } },
      ];
    }

    const orderBy = ALLOWED_GAME_SORTS[params.sort || 'name_asc'] || { name: 'asc' };

    const [total, games] = await this.prisma.$transaction([
      this.prisma.game.count({ where }),
      this.prisma.game.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          firebaseLinks: {
            where: { isPrimary: true },
            include: {
              firebaseAndroidApp: {
                include: {
                  firebaseProject: { select: { id: true, projectId: true, displayName: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    const gameIds = games.map((g) => g.id);
    const [installCounts, activeByPlatformRows, latestSyncRows] = gameIds.length
      ? await Promise.all([
          this.prisma.deviceInstallation.groupBy({
            by: ['gameId'],
            where: {
              gameId: { in: gameIds },
              deletedAt: null,
              ...(range ? { createdAt: { gte: range.from, lte: range.to } } : {}),
            },
            _count: { _all: true },
          }),
          this.prisma.deviceInstallation.groupBy({
            by: ['gameId', 'platform'],
            where: {
              gameId: { in: gameIds },
              deletedAt: null,
              status: 'ACTIVE',
              tokenStatus: 'VALID',
              permissionStatus: { not: 'DENIED' },
              ...(range ? { lastActivityAt: { gte: range.from, lte: range.to } } : {}),
            },
            _count: { _all: true },
          }),
          this.prisma.deviceInstallation.groupBy({
            by: ['gameId'],
            where: { gameId: { in: gameIds }, deletedAt: null },
            _max: { lastActivityAt: true },
          }),
        ])
      : [[], [], []];

    const totalByGame = new Map(installCounts.map((r) => [r.gameId, r._count._all]));
    const activeByGame = new Map<string, { total: number; android: number; ios: number }>();
    for (const r of activeByPlatformRows) {
      const entry = activeByGame.get(r.gameId) ?? { total: 0, android: 0, ios: 0 };
      entry.total += r._count._all;
      if (r.platform === AppPlatform.ANDROID) entry.android += r._count._all;
      else if (r.platform === AppPlatform.IOS) entry.ios += r._count._all;
      activeByGame.set(r.gameId, entry);
    }
    const latestSyncByGame = new Map(
      latestSyncRows.map((r) => [r.gameId, r._max.lastActivityAt ?? null]),
    );

    const items = games.map((g) => {
      const androidLink =
        g.firebaseLinks.find((l) => l.firebaseAndroidApp.platform === AppPlatform.ANDROID) ??
        g.firebaseLinks[0];
      const iosLink = g.firebaseLinks.find(
        (l) => l.firebaseAndroidApp.platform === AppPlatform.IOS && l.firebaseAndroidApp.active,
      );
      const platforms = Array.from(
        new Set(
          g.firebaseLinks
            .filter((l) => l.firebaseAndroidApp.active)
            .map((l) => l.firebaseAndroidApp.platform),
        ),
      );
      const activeStats = activeByGame.get(g.id) ?? { total: 0, android: 0, ios: 0 };
      const lastSubscriberSyncAt = latestSyncByGame.get(g.id) ?? g.lastActivityAt;
      return {
        id: g.id,
        slug: g.slug,
        name: g.name,
        packageId: g.packageId,
        platform: g.platform,
        platforms: platforms.length > 0 ? platforms : [g.platform],
        currentVersion: g.currentVersion,
        status: g.status,
        targetingEnabled: g.targetingEnabled,
        defaultChannelId: g.defaultChannelId,
        deepLinkScheme: g.deepLinkScheme,
        firebaseProjectId:
          androidLink?.firebaseAndroidApp.firebaseProject.projectId ??
          iosLink?.firebaseAndroidApp.firebaseProject.projectId ??
          null,
        firebaseAppId: androidLink?.firebaseAndroidApp.firebaseAppId ?? null,
        iosFirebaseAppId: iosLink?.firebaseAndroidApp.firebaseAppId ?? null,
        registeredInstallations: totalByGame.get(g.id) ?? 0,
        activeTokens: activeStats.total,
        androidEligibleCount: activeStats.android,
        iosEligibleCount: activeStats.ios,
        lastSubscriberSyncAt,
        lastActivityAt: g.lastActivityAt,
        createdAt: g.createdAt,
      };
    });

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async getById(id: string) {
    const game = await this.prisma.game.findFirst({
      where: { id, deletedAt: null },
      include: {
        firebaseLinks: {
          include: {
            firebaseAndroidApp: {
              include: { firebaseProject: true },
            },
          },
        },
        sdkKeys: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, keyId: true, keyVersion: true, status: true, lastUsedAt: true, expiresAt: true, createdAt: true },
        },
      },
    });
    if (!game) {
      throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Game not found.' });
    }
    const [stats] = await Promise.all([this.getStatistics(id)]);
    return { game, statistics: stats };
  }

  async create(dto: CreateGameDto, admin: AuthenticatedAdmin, meta: { ip?: string; ua?: string; requestId?: string }) {
    const targetProject = dto.firebaseProjectId
      ? await this.prisma.firebaseProject.findUnique({ where: { id: dto.firebaseProjectId } })
      : await this.prisma.firebaseProject.findFirst({ where: { isDefault: true, active: true } });

    if (dto.firebaseAppId && !targetProject) {
      throw new BadRequestException({ code: 'FIREBASE_PROJECT_MISSING', message: 'No active Firebase project found.' });
    }

    const rawSecret = crypto.randomBytes(32).toString('hex');
    const keyId = `essgk_${dto.slug.slice(0, 12)}_${crypto.randomBytes(4).toString('hex')}`;
    const secretCiphertext = this.cryptoService.encryptAes256Gcm(rawSecret);

    const created = await this.prisma.$transaction(async (tx) => {
      const game = await tx.game.create({
        data: {
          slug: dto.slug.trim().toLowerCase(),
          name: dto.name.trim(),
          packageId: dto.packageId.trim(),
          platform: dto.platform ?? AppPlatform.ANDROID,
          currentVersion: dto.currentVersion?.trim() || '1.0.0',
          status: dto.status ?? GameStatus.DRAFT,
          targetingEnabled: dto.targetingEnabled ?? false,
          defaultChannelId: dto.defaultChannelId?.trim() || `ess_${dto.slug.slice(0, 24)}_alerts`,
          deepLinkScheme: dto.deepLinkScheme?.trim() || null,
        },
      });

      if (dto.firebaseAppId && targetProject) {
        const linkPlatform = dto.platform ?? AppPlatform.ANDROID;
        const fbApp = await tx.firebaseAndroidApp.upsert({
          where: { firebaseAppId: dto.firebaseAppId.trim() },
          update: { packageName: game.packageId, displayName: game.name, platform: linkPlatform, active: true },
          create: {
            firebaseProjectId: targetProject.id,
            firebaseAppId: dto.firebaseAppId.trim(),
            packageName: game.packageId,
            platform: linkPlatform,
            displayName: game.name,
            active: true,
          },
        });
        await tx.gameFirebaseApp.create({
          data: { gameId: game.id, firebaseAndroidAppId: fbApp.id, platform: linkPlatform, isPrimary: true },
        });
      }

      await tx.gameSdkKey.create({
        data: { gameId: game.id, keyId, secretCiphertext, keyVersion: 1, status: 'ACTIVE' },
      });

      return game;
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'GAME_CREATED',
      resourceType: 'game',
      resourceId: created.id,
      afterJson: { slug: created.slug, name: created.name, packageId: created.packageId, targetingEnabled: created.targetingEnabled },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return {
      game: created,
      initialSdkCredential: {
        keyId,
        secretPlaintext: rawSecret,
        notice: 'Store this key securely in your build environment. It will not be shown again.',
      },
    };
  }

  async update(
    id: string,
    dto: UpdateGameDto,
    admin: AuthenticatedAdmin,
    meta: { ip?: string; ua?: string; requestId?: string },
  ) {
    const existing = await this.prisma.game.findFirst({ where: { id, deletedAt: null } });
    if (!existing) {
      throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Game not found.' });
    }

    const updated = await this.prisma.game.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.currentVersion !== undefined ? { currentVersion: dto.currentVersion.trim() } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.targetingEnabled !== undefined ? { targetingEnabled: dto.targetingEnabled } : {}),
        ...(dto.defaultChannelId !== undefined ? { defaultChannelId: dto.defaultChannelId.trim() } : {}),
        ...(dto.deepLinkScheme !== undefined ? { deepLinkScheme: dto.deepLinkScheme.trim() } : {}),
      },
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'GAME_UPDATED',
      resourceType: 'game',
      resourceId: id,
      beforeJson: existing,
      afterJson: updated,
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return { game: updated };
  }

  async linkFirebaseApp(
    gameId: string,
    dto: LinkGameFirebaseAppDto,
    admin: AuthenticatedAdmin,
    meta: { ip?: string; ua?: string; requestId?: string },
  ) {
    const game = await this.prisma.game.findFirst({
      where: { id: gameId, deletedAt: null },
      include: {
        firebaseLinks: { include: { firebaseAndroidApp: true } },
      },
    });
    if (!game) {
      throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Game not found.' });
    }

    const fbAppId = dto.firebaseAppId.trim();
    if (dto.platform === AppPlatform.IOS && !fbAppId.includes(':ios:')) {
      throw new BadRequestException({
        code: 'INVALID_IOS_FIREBASE_APP_ID',
        message: 'iOS Firebase App ID must use the format 1:<projectNumber>:ios:<appHash>.',
      });
    }
    if (dto.platform === AppPlatform.ANDROID && !fbAppId.includes(':android:')) {
      throw new BadRequestException({
        code: 'INVALID_ANDROID_FIREBASE_APP_ID',
        message: 'Android Firebase App ID must use the format 1:<projectNumber>:android:<appHash>.',
      });
    }

    const project = dto.firebaseProjectId
      ? await this.prisma.firebaseProject.findUnique({ where: { id: dto.firebaseProjectId } })
      : await this.prisma.firebaseProject.findFirst({ where: { isDefault: true, active: true } });

    if (!project) {
      throw new BadRequestException({
        code: 'FIREBASE_PROJECT_MISSING',
        message: 'No active central Firebase project found.',
      });
    }

    const bundleOrPkg = dto.packageName?.trim() || game.packageId;
    const teamId = dto.appleTeamId?.trim() || null;

    const linked = await this.prisma.$transaction(async (tx) => {
      // Prevent hijacking a Firebase App ID already linked to a different game
      const existingByAppId = await tx.firebaseAndroidApp.findUnique({
        where: { firebaseAppId: fbAppId },
        include: { gameLinks: true },
      });
      if (
        existingByAppId &&
        existingByAppId.gameLinks.some((l) => l.gameId !== gameId)
      ) {
        throw new BadRequestException({
          code: 'FIREBASE_APP_ALREADY_LINKED',
          message: 'This Firebase App ID is already linked to another game.',
        });
      }

      const fbApp = await tx.firebaseAndroidApp.upsert({
        where: { firebaseAppId: fbAppId },
        update: {
          packageName: bundleOrPkg,
          platform: dto.platform,
          appleTeamId: teamId,
          displayName: `${game.name}${dto.platform === AppPlatform.IOS ? ' (iOS)' : ''}`,
          active: true,
        },
        create: {
          firebaseProjectId: project.id,
          firebaseAppId: fbAppId,
          packageName: bundleOrPkg,
          platform: dto.platform,
          appleTeamId: teamId,
          displayName: `${game.name}${dto.platform === AppPlatform.IOS ? ' (iOS)' : ''}`,
          active: true,
        },
      });

      // Demote any older link for the SAME platform on this game so each platform has 1 primary link
      const samePlatformLinkIds = game.firebaseLinks
        .filter((l) => l.firebaseAndroidApp.platform === dto.platform && l.firebaseAndroidAppId !== fbApp.id)
        .map((l) => l.id);
      if (samePlatformLinkIds.length > 0) {
        await tx.gameFirebaseApp.updateMany({
          where: { id: { in: samePlatformLinkIds } },
          data: { isPrimary: false },
        });
      }

      await tx.gameFirebaseApp.upsert({
        where: {
          gameId_firebaseAndroidAppId: {
            gameId,
            firebaseAndroidAppId: fbApp.id,
          },
        },
        update: { platform: dto.platform, isPrimary: true, verifiedAt: new Date() },
        create: {
          gameId,
          firebaseAndroidAppId: fbApp.id,
          platform: dto.platform,
          isPrimary: true,
        },
      });

      return fbApp;
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: dto.platform === AppPlatform.IOS ? 'GAME_IOS_FIREBASE_LINKED' : 'GAME_ANDROID_FIREBASE_LINKED',
      resourceType: 'game',
      resourceId: gameId,
      afterJson: {
        platform: linked.platform,
        firebaseAppId: linked.firebaseAppId,
        packageName: linked.packageName,
        appleTeamId: linked.appleTeamId,
      },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return this.getById(gameId);
  }

  async rotateSdkKey(id: string, admin: AuthenticatedAdmin, meta: { ip?: string; ua?: string; requestId?: string }) {
    const game = await this.prisma.game.findFirst({ where: { id, deletedAt: null } });
    if (!game) throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Game not found.' });

    const rawSecret = crypto.randomBytes(32).toString('hex');
    const keyId = `essgk_${game.slug.slice(0, 12)}_${crypto.randomBytes(4).toString('hex')}`;
    const secretCiphertext = this.cryptoService.encryptAes256Gcm(rawSecret);
    const graceExpiresAt = new Date(Date.now() + 14 * 86400_000);

    const key = await this.prisma.$transaction(async (tx) => {
      const prevMax = await tx.gameSdkKey.aggregate({ where: { gameId: id }, _max: { keyVersion: true } });
      await tx.gameSdkKey.updateMany({
        where: { gameId: id, status: 'ACTIVE' },
        data: { status: 'ROTATING', expiresAt: graceExpiresAt },
      });
      return tx.gameSdkKey.create({
        data: {
          gameId: id,
          keyId,
          secretCiphertext,
          keyVersion: (prevMax._max.keyVersion ?? 0) + 1,
          status: 'ACTIVE',
        },
      });
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'GAME_SDK_KEY_ROTATED',
      resourceType: 'game',
      resourceId: id,
      afterJson: { keyId: key.keyId, keyVersion: key.keyVersion },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return {
      keyId: key.keyId,
      keyVersion: key.keyVersion,
      secretPlaintext: rawSecret,
      previousKeyGraceUntil: graceExpiresAt.toISOString(),
    };
  }

  async getStatistics(gameId: string) {
    const game = await this.prisma.game.findFirst({ where: { id: gameId, deletedAt: null } });
    if (!game) throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Game not found.' });

    const [
      totalInstallations,
      activeTokens,
      staleTokens,
      invalidTokens,
      permissionGranted,
      deliveryCounts,
      eventCounts,
      campaignCount,
    ] = await Promise.all([
      this.prisma.deviceInstallation.count({ where: { gameId, deletedAt: null } }),
      this.prisma.deviceInstallation.count({ where: { gameId, deletedAt: null, status: 'ACTIVE', tokenStatus: 'VALID' } }),
      this.prisma.deviceInstallation.count({ where: { gameId, deletedAt: null, tokenStatus: 'STALE' } }),
      this.prisma.deviceInstallation.count({
        where: { gameId, deletedAt: null, tokenStatus: { in: ['INVALID', 'UNREGISTERED'] } },
      }),
      this.prisma.deviceInstallation.count({
        where: { gameId, deletedAt: null, status: 'ACTIVE', permissionStatus: 'GRANTED' },
      }),
      this.prisma.notificationDelivery.groupBy({
        by: ['status'],
        where: { gameId },
        _count: { _all: true },
      }),
      this.prisma.notificationEvent.groupBy({
        by: ['eventType'],
        where: { gameId },
        _count: { _all: true },
      }),
      this.prisma.notificationTarget.count({ where: { gameId } }),
    ]);

    const delMap = new Map(deliveryCounts.map((d) => [d.status, d._count._all]));
    const evMap = new Map(eventCounts.map((e) => [e.eventType, e._count._all]));
    const fcmAccepted = delMap.get('FCM_ACCEPTED') ?? 0;
    const failedPermanent = delMap.get('FAILED_PERMANENT') ?? 0;
    const failedTransient = delMap.get('FAILED_TRANSIENT') ?? 0;
    const submitted = fcmAccepted + failedPermanent + failedTransient + (delMap.get('SUBMITTED') ?? 0);
    const opened = evMap.get('notification_opened') ?? 0;

    return {
      gameId,
      totalInstallations,
      activeTokens,
      staleTokens,
      invalidTokens,
      permissionGranted,
      campaignsTargetingGame: campaignCount,
      deliveries: {
        submitted,
        fcmAccepted,
        failedPermanent,
        failedTransient,
        fcmAcceptanceRatePct: submitted > 0 ? Number(((fcmAccepted / submitted) * 100).toFixed(2)) : 0,
      },
      telemetry: {
        received: evMap.get('notification_received') ?? 0,
        displayed: evMap.get('notification_displayed') ?? 0,
        opened,
        actionClicked: evMap.get('notification_action_clicked') ?? 0,
        openRateVsFcmAcceptedPct: fcmAccepted > 0 ? Number(((opened / fcmAccepted) * 100).toFixed(2)) : 0,
      },
    };
  }
}
