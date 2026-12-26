import { BadRequestException, Injectable } from '@nestjs/common';
import { CampaignTargetMode, Prisma } from '@prisma/client';
import { isValidGameTopicForSlug } from '@ess-push/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface SegmentFilterInput {
  platform?: 'ANDROID' | 'IOS';
  appVersion?: string;
  locale?: string;
  countryCode?: string;
  activeWithinDays?: number;
  inactiveAtLeastDays?: number;
  permissionStatus?: 'GRANTED' | 'PROVISIONAL' | 'DENIED' | 'NOT_DETERMINED' | 'UNKNOWN';
}

export interface TargetResolutionInput {
  targetMode: CampaignTargetMode;
  gameIds?: string[];
  targetInstallationIds?: string[];
  topicName?: string;
  segmentFilter?: SegmentFilterInput | null;
}

export interface ResolvedGameTarget {
  gameId: string;
  slug: string;
  name: string;
  packageId: string;
  firebaseAndroidAppId: string;
  firebaseAndroidAppIds: string[];
  defaultChannelId: string;
  topicName: string | null;
  estimatedInstallations: number;
}

export interface TargetEstimationResult {
  targetMode: CampaignTargetMode;
  totalEstimatedInstallations: number;
  affectedGames: ResolvedGameTarget[];
}

@Injectable()
export class TargetingService {
  constructor(private readonly prisma: PrismaService) {}

  private buildInstallationWhere(
    gameId: string,
    firebaseAndroidAppIds: string | string[],
    segment?: SegmentFilterInput | null,
    onlyInstallationIds?: string[] | null,
  ): Prisma.DeviceInstallationWhereInput {
    const appIds = Array.isArray(firebaseAndroidAppIds)
      ? firebaseAndroidAppIds
      : [firebaseAndroidAppIds];
    const where: Prisma.DeviceInstallationWhereInput = {
      gameId,
      firebaseAndroidAppId: { in: appIds }, // Strictly verifies installation belongs to game's registered Firebase App(s) (Android & iOS)!
      deletedAt: null,
      status: 'ACTIVE',
      tokenStatus: 'VALID',
      permissionStatus: { not: 'DENIED' }, // Respect users who explicitly revoked OS notification permission
    };

    if (onlyInstallationIds && onlyInstallationIds.length > 0) {
      where.id = { in: onlyInstallationIds };
    }

    if (segment) {
      if (segment.platform) where.platform = segment.platform;
      if (segment.appVersion) where.appVersion = segment.appVersion;
      if (segment.locale) where.locale = segment.locale;
      if (segment.countryCode) where.countryCode = segment.countryCode.toUpperCase();
      if (segment.permissionStatus) where.permissionStatus = segment.permissionStatus;
      if (segment.activeWithinDays && segment.activeWithinDays > 0) {
        where.lastActivityAt = { gte: new Date(Date.now() - segment.activeWithinDays * 86400_000) };
      }
      if (segment.inactiveAtLeastDays && segment.inactiveAtLeastDays > 0) {
        where.lastActivityAt = { lte: new Date(Date.now() - segment.inactiveAtLeastDays * 86400_000) };
      }
    }

    return where;
  }

  /**
   * Resolves & strictly validates campaign target games via Game -> GameFirebaseApp -> DeviceInstallation.
   * NEVER selects tokens by unverified package-name strings!
   */
  async resolveAndEstimate(input: TargetResolutionInput): Promise<TargetEstimationResult> {
    const uniqueGameIds = Array.from(new Set(input.gameIds || []));
    const uniqueInstallIds = Array.from(new Set(input.targetInstallationIds || []));

    if (input.targetMode === CampaignTargetMode.SPECIFIC_DEVICES) {
      if (uniqueInstallIds.length === 0 || uniqueInstallIds.length > 500) {
        throw new BadRequestException({
          code: 'TARGET_INSTALLATIONS_REQUIRED',
          message: 'Select between 1 and 500 active registered devices for Specific Users targeting.',
        });
      }

      const installations = await this.prisma.deviceInstallation.findMany({
        where: {
          id: { in: uniqueInstallIds },
          deletedAt: null,
          status: 'ACTIVE',
          tokenStatus: 'VALID',
          permissionStatus: { not: 'DENIED' },
          game: {
            deletedAt: null,
            targetingEnabled: true,
            status: { not: 'ARCHIVED' },
          },
        },
        include: {
          game: {
            include: {
              firebaseLinks: {
                where: { isPrimary: true },
                include: { firebaseAndroidApp: true },
              },
            },
          },
        },
      });

      const validInstallations = installations.filter((inst) =>
        inst.game.firebaseLinks.some(
          (link) =>
            link.firebaseAndroidApp.active &&
            link.firebaseAndroidAppId === inst.firebaseAndroidAppId,
        ),
      );

      if (validInstallations.length !== uniqueInstallIds.length) {
        throw new BadRequestException({
          code: 'TARGET_INSTALLATIONS_INELIGIBLE',
          message:
            'One or more selected devices are inactive, invalid, unlinked, or belong to a game with targeting disabled.',
        });
      }

      const byGame = new Map<string, { game: (typeof validInstallations)[number]['game']; count: number }>();
      for (const inst of validInstallations) {
        const bucket = byGame.get(inst.gameId);
        if (bucket) {
          bucket.count += 1;
        } else {
          byGame.set(inst.gameId, { game: inst.game, count: 1 });
        }
      }

      const affectedGames: ResolvedGameTarget[] = Array.from(byGame.values())
        .sort((a, b) => a.game.name.localeCompare(b.game.name))
        .map(({ game, count }) => {
          const activeIds = game.firebaseLinks
            .filter((l) => l.firebaseAndroidApp.active)
            .map((l) => l.firebaseAndroidAppId);
          return {
            gameId: game.id,
            slug: game.slug,
            name: game.name,
            packageId: game.packageId,
            firebaseAndroidAppId: activeIds[0],
            firebaseAndroidAppIds: activeIds,
            defaultChannelId: game.defaultChannelId,
            topicName: null,
            estimatedInstallations: count,
          };
        });

      return {
        targetMode: CampaignTargetMode.SPECIFIC_DEVICES,
        totalEstimatedInstallations: validInstallations.length,
        affectedGames,
      };
    }

    if (input.targetMode === CampaignTargetMode.SINGLE_GAME && uniqueGameIds.length !== 1) {
      throw new BadRequestException({
        code: 'TARGET_SINGLE_GAME_REQUIRED',
        message: 'Single-game targeting requires exactly one game ID.',
      });
    }
    if (input.targetMode === CampaignTargetMode.SELECTED_GAMES && uniqueGameIds.length === 0) {
      throw new BadRequestException({
        code: 'TARGET_GAMES_REQUIRED',
        message: 'Select at least one game to target.',
      });
    }
    if (input.targetMode === CampaignTargetMode.TOPIC) {
      if (uniqueGameIds.length !== 1 || !input.topicName?.trim()) {
        throw new BadRequestException({
          code: 'TARGET_TOPIC_INVALID',
          message: 'Topic targeting requires exactly one game and a game-namespaced topic.',
        });
      }
    }
    if (input.targetMode === CampaignTargetMode.SEGMENT && uniqueGameIds.length === 0) {
      throw new BadRequestException({
        code: 'TARGET_SEGMENT_GAME_REQUIRED',
        message: 'Audience segment targeting requires at least one explicit game selection.',
      });
    }

    const games = await this.prisma.game.findMany({
      where: {
        deletedAt: null,
        targetingEnabled: true,
        status: { not: 'ARCHIVED' },
        ...(input.targetMode === CampaignTargetMode.ALL_GAMES ? {} : { id: { in: uniqueGameIds } }),
      },
      orderBy: { name: 'asc' },
      include: {
        firebaseLinks: {
          where: { isPrimary: true },
          include: { firebaseAndroidApp: true },
        },
      },
    });

    if (input.targetMode !== CampaignTargetMode.ALL_GAMES && games.length !== uniqueGameIds.length) {
      throw new BadRequestException({
        code: 'TARGET_GAME_INELIGIBLE',
        message: 'One or more selected games do not exist or have targeting disabled.',
      });
    }

    if (games.length === 0) {
      throw new BadRequestException({
        code: 'NO_ELIGIBLE_GAMES',
        message: 'No active games with targeting enabled match this selection.',
      });
    }

    const resolved: ResolvedGameTarget[] = [];
    for (const g of games) {
      const activeLinks = g.firebaseLinks.filter((l) => l.firebaseAndroidApp.active);
      if (activeLinks.length === 0) {
        if (input.targetMode === CampaignTargetMode.ALL_GAMES) {
          continue; // Skip unlinked games cleanly in ALL_GAMES snapshot
        }
        throw new BadRequestException({
          code: 'GAME_FIREBASE_UNLINKED',
          message: `Game '${g.name}' does not have an active Firebase app registration.`,
        });
      }
      const activeAppIds = activeLinks.map((l) => l.firebaseAndroidAppId);

      let topicName: string | null = null;
      let count = 0;

      if (input.targetMode === CampaignTargetMode.TOPIC) {
        topicName = input.topicName!.trim().toLowerCase();
        if (!isValidGameTopicForSlug(topicName, g.slug)) {
          throw new BadRequestException({
            code: 'INVALID_TOPIC_NAMESPACE',
            message: `Topic '${topicName}' must start with 'ess_game_${g.slug}_' to prevent cross-game leakage.`,
          });
        }
        count = await this.prisma.gameTopicSubscription.count({
          where: {
            gameId: g.id,
            topicName,
            subscribed: true,
            installation: {
              status: 'ACTIVE',
              tokenStatus: 'VALID',
              permissionStatus: { not: 'DENIED' },
              deletedAt: null,
            },
          },
        });
      } else {
        const where = this.buildInstallationWhere(
          g.id,
          activeAppIds,
          input.targetMode === CampaignTargetMode.SEGMENT ? input.segmentFilter : null,
        );
        count = await this.prisma.deviceInstallation.count({ where });
      }

      resolved.push({
        gameId: g.id,
        slug: g.slug,
        name: g.name,
        packageId: g.packageId,
        firebaseAndroidAppId: activeAppIds[0],
        firebaseAndroidAppIds: activeAppIds,
        defaultChannelId: g.defaultChannelId,
        topicName,
        estimatedInstallations: count,
      });
    }

    if (resolved.length === 0) {
      throw new BadRequestException({
        code: 'NO_LINKED_TARGET_GAMES',
        message: 'No eligible Firebase-linked games were resolved for this target.',
      });
    }

    const totalEstimatedInstallations = resolved.reduce((acc, item) => acc + item.estimatedInstallations, 0);
    return {
      targetMode: input.targetMode,
      totalEstimatedInstallations,
      affectedGames: resolved,
    };
  }

  /**
   * Cursor-paginated iterator yielding strictly bounded batches of <= 500 verified installations for ONE game.
   * Never loads unlimited tokens into RAM!
   */
  async *iterateGameInstallationsInBatches(
    gameId: string,
    firebaseAndroidAppIds: string | string[],
    segmentFilter?: SegmentFilterInput | null,
    batchSize = 500,
    onlyInstallationIds?: string[] | null,
  ): AsyncGenerator<
    Array<{
      id: string;
      installationUuid: string;
      identifierType: 'FID' | 'FCM_TOKEN';
      fcmToken: string;
      fcmTokenCiphertext: string | null;
      fcmTokenHash: string;
      firebaseInstallationIdCiphertext: string | null;
      firebaseInstallationIdHash: string | null;
    }>
  > {
    const safeBatchSize = Math.min(500, Math.max(1, batchSize));
    const where = this.buildInstallationWhere(
      gameId,
      firebaseAndroidAppIds,
      segmentFilter,
      onlyInstallationIds,
    );
    let cursorId: string | undefined;

    while (true) {
      const batch = await this.prisma.deviceInstallation.findMany({
        where,
        orderBy: { id: 'asc' },
        take: safeBatchSize,
        ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
        select: {
          id: true,
          installationUuid: true,
          identifierType: true,
          fcmToken: true,
          fcmTokenCiphertext: true,
          fcmTokenHash: true,
          firebaseInstallationIdCiphertext: true,
          firebaseInstallationIdHash: true,
        },
      });
      if (batch.length === 0) break;
      yield batch;
      if (batch.length < safeBatchSize) break;
      cursorId = batch[batch.length - 1].id;
    }
  }
}
