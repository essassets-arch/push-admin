import { BadRequestException, Injectable } from '@nestjs/common';
import { CampaignTargetMode, Prisma } from '@prisma/client';
import { isValidGameTopicForSlug } from '@ess-push/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface SegmentFilterInput {
  appVersion?: string;
  locale?: string;
  countryCode?: string;
  activeWithinDays?: number;
  inactiveAtLeastDays?: number;
  permissionStatus?: 'GRANTED' | 'DENIED' | 'NOT_DETERMINED' | 'UNKNOWN';
}

export interface TargetResolutionInput {
  targetMode: CampaignTargetMode;
  gameIds?: string[];
  topicName?: string;
  segmentFilter?: SegmentFilterInput | null;
}

export interface ResolvedGameTarget {
  gameId: string;
  slug: string;
  name: string;
  packageId: string;
  firebaseAndroidAppId: string;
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
    firebaseAndroidAppId: string,
    segment?: SegmentFilterInput | null,
  ): Prisma.DeviceInstallationWhereInput {
    const where: Prisma.DeviceInstallationWhereInput = {
      gameId,
      firebaseAndroidAppId, // Strictly verifies installation belongs to game's registered Firebase Android App!
      deletedAt: null,
      status: 'ACTIVE',
      tokenStatus: 'VALID',
    };

    if (segment) {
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
      const link = g.firebaseLinks[0];
      if (!link || !link.firebaseAndroidApp.active) {
        if (input.targetMode === CampaignTargetMode.ALL_GAMES) {
          continue; // Skip unlinked games cleanly in ALL_GAMES snapshot
        }
        throw new BadRequestException({
          code: 'GAME_FIREBASE_UNLINKED',
          message: `Game '${g.name}' does not have an active Firebase Android app registration.`,
        });
      }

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
            installation: { status: 'ACTIVE', tokenStatus: 'VALID', deletedAt: null },
          },
        });
      } else {
        const where = this.buildInstallationWhere(
          g.id,
          link.firebaseAndroidAppId,
          input.targetMode === CampaignTargetMode.SEGMENT ? input.segmentFilter : null,
        );
        count = await this.prisma.deviceInstallation.count({ where });
      }

      resolved.push({
        gameId: g.id,
        slug: g.slug,
        name: g.name,
        packageId: g.packageId,
        firebaseAndroidAppId: link.firebaseAndroidAppId,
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
    firebaseAndroidAppId: string,
    segmentFilter?: SegmentFilterInput | null,
    batchSize = 500,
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
    const where = this.buildInstallationWhere(gameId, firebaseAndroidAppId, segmentFilter);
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
