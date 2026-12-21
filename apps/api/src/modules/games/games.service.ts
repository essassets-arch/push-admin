import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AppPlatform, GameStatus, Prisma } from '@prisma/client';
import crypto from 'node:crypto';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateGameDto, UpdateGameDto } from './games.dto';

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
  }) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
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
    const [installCounts, activeTokenCounts] = gameIds.length
      ? await Promise.all([
          this.prisma.deviceInstallation.groupBy({
            by: ['gameId'],
            where: { gameId: { in: gameIds }, deletedAt: null },
            _count: { _all: true },
          }),
          this.prisma.deviceInstallation.groupBy({
            by: ['gameId'],
            where: { gameId: { in: gameIds }, deletedAt: null, status: 'ACTIVE', tokenStatus: 'VALID' },
            _count: { _all: true },
          }),
        ])
      : [[], []];

    const totalByGame = new Map(installCounts.map((r) => [r.gameId, r._count._all]));
    const activeByGame = new Map(activeTokenCounts.map((r) => [r.gameId, r._count._all]));

    const items = games.map((g) => {
      const link = g.firebaseLinks[0];
      return {
        id: g.id,
        slug: g.slug,
        name: g.name,
        packageId: g.packageId,
        platform: g.platform,
        currentVersion: g.currentVersion,
        status: g.status,
        targetingEnabled: g.targetingEnabled,
        defaultChannelId: g.defaultChannelId,
        deepLinkScheme: g.deepLinkScheme,
        firebaseProjectId: link?.firebaseAndroidApp.firebaseProject.projectId ?? null,
        firebaseAppId: link?.firebaseAndroidApp.firebaseAppId ?? null,
        registeredInstallations: totalByGame.get(g.id) ?? 0,
        activeTokens: activeByGame.get(g.id) ?? 0,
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
        const fbApp = await tx.firebaseAndroidApp.upsert({
          where: { firebaseAppId: dto.firebaseAppId.trim() },
          update: { packageName: game.packageId, displayName: game.name, active: true },
          create: {
            firebaseProjectId: targetProject.id,
            firebaseAppId: dto.firebaseAppId.trim(),
            packageName: game.packageId,
            displayName: game.name,
            active: true,
          },
        });
        await tx.gameFirebaseApp.create({
          data: { gameId: game.id, firebaseAndroidAppId: fbApp.id, isPrimary: true },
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
