import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AppPlatform,
  CampaignTargetMode,
  InstallationStatus,
  PermissionStatus,
  Prisma,
  TokenStatus,
} from '@prisma/client';
import { isValidGameTopicForSlug } from '@ess-push/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface EligibilityExclusionBreakdown {
  /** Permission GRANTED/PROVISIONAL, ACTIVE status, but push token is UNREGISTERED */
  grantedButUnregisteredToken: number;
  /** Permission GRANTED/PROVISIONAL, ACTIVE status, but push token is INVALID or STALE */
  grantedButInvalidOrStaleToken: number;
  /** Permission DENIED with a VALID token (OS blocked alerts) */
  permissionDeniedValidToken: number;
  /** Permission DENIED and token is also UNREGISTERED/INVALID/STALE or status inactive */
  permissionDeniedInactiveToken: number;
  /** Non-denied device whose installation status is DISABLED or REVOKED */
  deviceDisabledOrRevoked: number;
  /** Active + valid + non-denied device whose parent game has targeting paused or is archived */
  gameTargetingPaused: number;
  /** Any remaining ineligible bucket (e.g., permission UNKNOWN/NOT_DETERMINED with inactive token or unlinked app) */
  otherIneligible: number;
  /** Convenience sum of all GRANTED/PROVISIONAL devices that cannot currently receive push */
  grantedButIneligibleTotal: number;
}

export interface GameEligibilitySnapshot {
  totalRegistered: number;
  androidRegistered: number;
  iosRegistered: number;
  eligibleDevices: number;
  androidEligible: number;
  iosEligible: number;
  ineligibleDevices: number;
  permissions: {
    granted: number;
    provisional: number;
    denied: number;
    notDetermined: number;
    unknown: number;
  };
  tokens: {
    valid: number;
    stale: number;
    invalid: number;
    unregistered: number;
  };
  statuses: {
    active: number;
    disabled: number;
    revoked: number;
  };
  exclusionBreakdown: EligibilityExclusionBreakdown;
}

export interface AudienceEligibilityResult {
  global: GameEligibilitySnapshot;
  byGame: Map<string, GameEligibilitySnapshot>;
}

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
  androidEligible: number;
  iosEligible: number;
}

export interface AudienceSummaryBreakdown {
  selectedApplications: number;
  totalRegisteredDevices: number;
  eligibleSubscribers: number;
  androidSubscribers: number;
  iosSubscribers: number;
  excludedSubscribers: number;
  invalidSubscriptions: number;
  estimatedRecipients: number;
  geographicCoverage: string;
  appliedFilters: string[];
  calculatedAt: string;
}

export interface TargetEstimationResult {
  targetMode: CampaignTargetMode;
  totalEstimatedInstallations: number;
  affectedGames: ResolvedGameTarget[];
  audienceSummary: AudienceSummaryBreakdown;
}

@Injectable()
export class TargetingService {
  constructor(private readonly prisma: PrismaService) { }

  private emptyEligibilitySnapshot(): GameEligibilitySnapshot {
    return {
      totalRegistered: 0,
      androidRegistered: 0,
      iosRegistered: 0,
      eligibleDevices: 0,
      androidEligible: 0,
      iosEligible: 0,
      ineligibleDevices: 0,
      permissions: {
        granted: 0,
        provisional: 0,
        denied: 0,
        notDetermined: 0,
        unknown: 0,
      },
      tokens: {
        valid: 0,
        stale: 0,
        invalid: 0,
        unregistered: 0,
      },
      statuses: {
        active: 0,
        disabled: 0,
        revoked: 0,
      },
      exclusionBreakdown: {
        grantedButUnregisteredToken: 0,
        grantedButInvalidOrStaleToken: 0,
        permissionDeniedValidToken: 0,
        permissionDeniedInactiveToken: 0,
        deviceDisabledOrRevoked: 0,
        gameTargetingPaused: 0,
        otherIneligible: 0,
        grantedButIneligibleTotal: 0,
      },
    };
  }

  /**
   * SINGLE CENTRALIZED SOURCE OF TRUTH for device permissions, token health, eligibility,
   * and mutually-exclusive exclusion reasons — shared across /analytics, /send, /devices, and /history.
   * Guarantees ZERO double-counting: eligibleDevices + ineligibleDevices === totalRegistered,
   * and sum(exclusionBreakdown mutually-exclusive buckets) === ineligibleDevices.
   */
  async getAudienceEligibilityBreakdown(params: {
    gameIds?: string[];
    platform?: AppPlatform;
    appVersion?: string;
    createdRange?: { from: Date; to: Date } | null;
  } = {}): Promise<AudienceEligibilityResult> {
    const gameWhere: Prisma.GameWhereInput = {
      deletedAt: null,
      ...(params.gameIds && params.gameIds.length > 0 ? { id: { in: params.gameIds } } : {}),
    };
    const instWhere: Prisma.DeviceInstallationWhereInput = {
      deletedAt: null,
      ...(params.gameIds && params.gameIds.length > 0 ? { gameId: { in: params.gameIds } } : {}),
      ...(params.platform ? { platform: params.platform } : {}),
      ...(params.appVersion ? { appVersion: params.appVersion } : {}),
      ...(params.createdRange
        ? { createdAt: { gte: params.createdRange.from, lte: params.createdRange.to } }
        : {}),
    };

    const [games, matrix] = await Promise.all([
      this.prisma.game.findMany({
        where: gameWhere,
        select: {
          id: true,
          status: true,
          targetingEnabled: true,
          firebaseLinks: {
            where: { isPrimary: true },
            select: {
              firebaseAndroidAppId: true,
              firebaseAndroidApp: { select: { active: true } },
            },
          },
        },
      }),
      this.prisma.deviceInstallation.groupBy({
        by: ['gameId', 'firebaseAndroidAppId', 'platform', 'status', 'tokenStatus', 'permissionStatus'],
        where: instWhere,
        _count: { _all: true },
      }),
    ]);

    const gameMeta = new Map<string, { targetable: boolean; activeAppIds: Set<string> }>();
    for (const g of games) {
      const activeAppIds = new Set(
        g.firebaseLinks.filter((l) => l.firebaseAndroidApp.active).map((l) => l.firebaseAndroidAppId),
      );
      gameMeta.set(g.id, {
        targetable: g.targetingEnabled && g.status !== 'ARCHIVED',
        activeAppIds,
      });
    }

    const global = this.emptyEligibilitySnapshot();
    const byGame = new Map<string, GameEligibilitySnapshot>();

    const applyRow = (
      bucket: GameEligibilitySnapshot,
      row: (typeof matrix)[number],
      meta: { targetable: boolean; activeAppIds: Set<string> } | undefined,
    ) => {
      const c = row._count._all;
      bucket.totalRegistered += c;
      if (row.platform === AppPlatform.ANDROID) bucket.androidRegistered += c;
      else bucket.iosRegistered += c;

      if (row.permissionStatus === PermissionStatus.GRANTED) bucket.permissions.granted += c;
      else if (row.permissionStatus === PermissionStatus.PROVISIONAL) bucket.permissions.provisional += c;
      else if (row.permissionStatus === PermissionStatus.DENIED) bucket.permissions.denied += c;
      else if (row.permissionStatus === PermissionStatus.NOT_DETERMINED) bucket.permissions.notDetermined += c;
      else bucket.permissions.unknown += c;

      if (row.tokenStatus === TokenStatus.VALID) bucket.tokens.valid += c;
      else if (row.tokenStatus === TokenStatus.STALE) bucket.tokens.stale += c;
      else if (row.tokenStatus === TokenStatus.INVALID) bucket.tokens.invalid += c;
      else bucket.tokens.unregistered += c;

      if (row.status === InstallationStatus.ACTIVE) bucket.statuses.active += c;
      else if (row.status === InstallationStatus.DISABLED) bucket.statuses.disabled += c;
      else bucket.statuses.revoked += c;

      const gameTargetable = meta?.targetable ?? false;
      const appLinked = meta?.activeAppIds.has(row.firebaseAndroidAppId) ?? false;
      const isGranted =
        row.permissionStatus === PermissionStatus.GRANTED ||
        row.permissionStatus === PermissionStatus.PROVISIONAL;
      const isDenied = row.permissionStatus === PermissionStatus.DENIED;

      const isEligible =
        gameTargetable &&
        appLinked &&
        row.status === InstallationStatus.ACTIVE &&
        row.tokenStatus === TokenStatus.VALID &&
        !isDenied;

      if (isEligible) {
        bucket.eligibleDevices += c;
        if (row.platform === AppPlatform.ANDROID) bucket.androidEligible += c;
        else bucket.iosEligible += c;
        return;
      }

      // Mutually exclusive exclusion assignment (priority order guarantees ZERO double-counting!)
      bucket.ineligibleDevices += c;
      if (isGranted) {
        bucket.exclusionBreakdown.grantedButIneligibleTotal += c;
      }

      if (isDenied) {
        if (row.status === InstallationStatus.ACTIVE && row.tokenStatus === TokenStatus.VALID) {
          bucket.exclusionBreakdown.permissionDeniedValidToken += c;
        } else {
          bucket.exclusionBreakdown.permissionDeniedInactiveToken += c;
        }
      } else if (row.status !== InstallationStatus.ACTIVE) {
        bucket.exclusionBreakdown.deviceDisabledOrRevoked += c;
      } else if (isGranted && row.tokenStatus === TokenStatus.UNREGISTERED) {
        bucket.exclusionBreakdown.grantedButUnregisteredToken += c;
      } else if (
        isGranted &&
        (row.tokenStatus === TokenStatus.INVALID || row.tokenStatus === TokenStatus.STALE)
      ) {
        bucket.exclusionBreakdown.grantedButInvalidOrStaleToken += c;
      } else if (row.tokenStatus === TokenStatus.VALID && !gameTargetable) {
        bucket.exclusionBreakdown.gameTargetingPaused += c;
      } else {
        bucket.exclusionBreakdown.otherIneligible += c;
      }
    };

    for (const row of matrix) {
      const meta = gameMeta.get(row.gameId);
      const gBucket = byGame.get(row.gameId) ?? this.emptyEligibilitySnapshot();
      applyRow(gBucket, row, meta);
      byGame.set(row.gameId, gBucket);
      applyRow(global, row, meta);
    }

    return { global, byGame };
  }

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

      const byGame = new Map<
        string,
        { game: (typeof validInstallations)[number]['game']; count: number; android: number; ios: number }
      >();
      for (const inst of validInstallations) {
        const bucket = byGame.get(inst.gameId);
        const isIos = inst.platform === AppPlatform.IOS;
        if (bucket) {
          bucket.count += 1;
          if (isIos) bucket.ios += 1;
          else bucket.android += 1;
        } else {
          byGame.set(inst.gameId, {
            game: inst.game,
            count: 1,
            android: isIos ? 0 : 1,
            ios: isIos ? 1 : 0,
          });
        }
      }

      let totalAndroid = 0;
      let totalIos = 0;
      const affectedGames: ResolvedGameTarget[] = Array.from(byGame.values())
        .sort((a, b) => a.game.name.localeCompare(b.game.name))
        .map(({ game, count, android, ios }) => {
          totalAndroid += android;
          totalIos += ios;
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
            androidEligible: android,
            iosEligible: ios,
          };
        });

      return {
        targetMode: CampaignTargetMode.SPECIFIC_DEVICES,
        totalEstimatedInstallations: validInstallations.length,
        affectedGames,
        audienceSummary: {
          selectedApplications: affectedGames.length,
          totalRegisteredDevices: validInstallations.length,
          eligibleSubscribers: validInstallations.length,
          androidSubscribers: totalAndroid,
          iosSubscribers: totalIos,
          excludedSubscribers: 0,
          invalidSubscriptions: 0,
          estimatedRecipients: validInstallations.length,
          geographicCoverage: 'Worldwide',
          appliedFilters: [`Specific devices (${validInstallations.length})`],
          calculatedAt: new Date().toISOString(),
        },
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

    const activeFilter = input.segmentFilter ?? null;
    const resolved: ResolvedGameTarget[] = [];
    const gameAppIdScope: Array<{ gameId: string; appIds: string[] }> = [];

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
      gameAppIdScope.push({ gameId: g.id, appIds: activeAppIds });

      let topicName: string | null = null;
      let count = 0;
      let androidEligible = 0;
      let iosEligible = 0;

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
        androidEligible = count;
      } else {
        const where = this.buildInstallationWhere(g.id, activeAppIds, activeFilter);
        const byPlatform = await this.prisma.deviceInstallation.groupBy({
          by: ['platform'],
          where,
          _count: { _all: true },
        });
        for (const row of byPlatform) {
          count += row._count._all;
          if (row.platform === AppPlatform.ANDROID) androidEligible += row._count._all;
          else if (row.platform === AppPlatform.IOS) iosEligible += row._count._all;
        }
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
        androidEligible,
        iosEligible,
      });
    }

    if (resolved.length === 0) {
      throw new BadRequestException({
        code: 'NO_LINKED_TARGET_GAMES',
        message: 'No eligible Firebase-linked games were resolved for this target.',
      });
    }

    const totalEstimatedInstallations = resolved.reduce(
      (acc, item) => acc + item.estimatedInstallations,
      0,
    );
    const androidSubscribers = resolved.reduce((acc, item) => acc + item.androidEligible, 0);
    const iosSubscribers = resolved.reduce((acc, item) => acc + item.iosEligible, 0);

    // Reconciled audience inventory using the single centralized eligibility service
    const selectedGameIds = gameAppIdScope.map((s) => s.gameId);
    const eligibilityReport = await this.getAudienceEligibilityBreakdown({
      gameIds: selectedGameIds,
    });

    const totalRegisteredDevices = eligibilityReport.global.totalRegistered;
    const eligibleSubscribers = totalEstimatedInstallations;
    const invalidSubscriptions =
      eligibilityReport.global.tokens.unregistered +
      eligibilityReport.global.tokens.invalid +
      eligibilityReport.global.tokens.stale;
    const excludedSubscribers = Math.max(
      0,
      totalRegisteredDevices - totalEstimatedInstallations - invalidSubscriptions,
    );

    const appliedFilters: string[] = [];
    if (activeFilter?.platform) {
      appliedFilters.push(
        `Platform: ${activeFilter.platform === 'ANDROID' ? 'Android only' : 'iOS only'}`,
      );
    }
    if (activeFilter?.countryCode?.trim()) {
      appliedFilters.push(`Country: ${activeFilter.countryCode.trim().toUpperCase()}`);
    }
    if (activeFilter?.appVersion?.trim()) {
      appliedFilters.push(`App version: ${activeFilter.appVersion.trim()}`);
    }
    if (activeFilter?.locale?.trim()) {
      appliedFilters.push(`Locale: ${activeFilter.locale.trim()}`);
    }
    if (activeFilter?.permissionStatus) {
      appliedFilters.push(`Permission: ${activeFilter.permissionStatus}`);
    }
    if (activeFilter?.activeWithinDays && activeFilter.activeWithinDays > 0) {
      appliedFilters.push(`Active within ${activeFilter.activeWithinDays}d`);
    }
    if (activeFilter?.inactiveAtLeastDays && activeFilter.inactiveAtLeastDays > 0) {
      appliedFilters.push(`Inactive ≥ ${activeFilter.inactiveAtLeastDays}d`);
    }

    return {
      targetMode: input.targetMode,
      totalEstimatedInstallations,
      affectedGames: resolved,
      audienceSummary: {
        selectedApplications: resolved.length,
        totalRegisteredDevices,
        eligibleSubscribers,
        androidSubscribers,
        iosSubscribers,
        excludedSubscribers,
        invalidSubscriptions,
        estimatedRecipients: totalEstimatedInstallations,
        geographicCoverage: activeFilter?.countryCode?.trim()
          ? activeFilter.countryCode.trim().toUpperCase()
          : 'Worldwide',
        appliedFilters,
        calculatedAt: new Date().toISOString(),
      },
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
