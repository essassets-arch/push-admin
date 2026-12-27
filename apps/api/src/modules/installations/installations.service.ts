import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AppPlatform,
  AttestationStatus,
  InstallationStatus,
  PermissionStatus,
  Prisma,
  RegistrationIdentifierType,
  TokenStatus,
} from '@prisma/client';
import { isValidGameTopicForSlug, maskFcmToken } from '@ess-push/shared';
import { CryptoService } from '../../common/crypto/crypto.service';
import { resolveOptionalIstDateRange } from '../../common/date/date-range.util';
import {
  AuthenticatedAdmin,
  AuthenticatedGameContext,
} from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RealtimeAnalyticsService } from '../../common/realtime/realtime-analytics.service';
import { getAppEnv } from '../../config/env';
import { AuditService } from '../audit/audit.service';
import { TargetingService } from '../targeting/targeting.service';
import {
  HeartbeatInstallationDto,
  RefreshTokenDto,
  RegisterInstallationDto,
  RevokeInstallationDto,
  SyncTopicsDto,
} from './installations.dto';

const STALE_TOKEN_DAYS = 60;
const ENCRYPTED_PLACEHOLDER = '[ENCRYPTED]';
const SCOPED_CREDENTIAL_PREFIX = 'ess_inst_';

@Injectable()
export class InstallationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly auditService: AuditService,
    private readonly realtimeAnalytics: RealtimeAnalyticsService,
    private readonly targetingService: TargetingService,
  ) {}

  private assertInstallationScope(game: AuthenticatedGameContext, installationUuid: string): void {
    if (game.boundInstallationUuid && game.boundInstallationUuid !== installationUuid.trim()) {
      throw new ForbiddenException({
        code: 'INSTALLATION_SCOPE_VIOLATION',
        message: 'Scoped installation credential does not match the requested installationUuid.',
      });
    }
  }

  /**
   * Resolves & strictly validates the registration identifier (FID vs FCM_TOKEN).
   * Prevents accidental or malicious confusion between Firebase Installation IDs and legacy FCM tokens.
   */
  private resolveValidatedIdentifier(input: {
    registrationType?: RegistrationIdentifierType;
    identifierType?: RegistrationIdentifierType;
    installationId?: string;
    fcmToken?: string;
    fallbackType?: RegistrationIdentifierType;
  }): { identifierType: RegistrationIdentifierType; rawIdentifier: string } {
    const requestedType = input.registrationType ?? input.identifierType;
    const hasInstallationId = Boolean(input.installationId?.trim());
    const hasLegacyToken = Boolean(input.fcmToken?.trim());

    if (hasInstallationId && hasLegacyToken) {
      throw new BadRequestException({
        code: 'AMBIGUOUS_REGISTRATION_IDENTIFIER',
        message: 'Supply either installationId or fcmToken, not both in the same payload.',
      });
    }

    const rawIdentifier = (input.installationId ?? input.fcmToken ?? '').trim();
    if (!rawIdentifier || rawIdentifier.length < 16 || rawIdentifier.length > 512) {
      throw new BadRequestException({
        code: 'INVALID_REGISTRATION_IDENTIFIER',
        message: 'A valid FID or FCM registration token (16-512 chars) is required.',
      });
    }

    // Legacy fcmToken field can never be declared as FID
    if (hasLegacyToken && requestedType === RegistrationIdentifierType.FID) {
      throw new BadRequestException({
        code: 'IDENTIFIER_TYPE_MISMATCH',
        message: 'Legacy fcmToken field cannot be submitted with registrationType=FID.',
      });
    }

    const resolvedType =
      requestedType ??
      (hasLegacyToken
        ? RegistrationIdentifierType.FCM_TOKEN
        : input.fallbackType ?? RegistrationIdentifierType.FCM_TOKEN);

    if (resolvedType === RegistrationIdentifierType.FID) {
      // Genuine Firebase Installation IDs are compact base64url strings (typically 22 chars, <= 64 chars)
      // and NEVER contain legacy FCM token ':APA91b' prefixes!
      if (
        rawIdentifier.length > 64 ||
        rawIdentifier.includes(':') ||
        !/^[A-Za-z0-9_-]{16,64}$/.test(rawIdentifier)
      ) {
        throw new BadRequestException({
          code: 'INVALID_FID_FORMAT',
          message:
            'Identifier does not match Firebase Installation ID (FID) format; do not submit a legacy FCM token as an FID.',
        });
      }
    }

    return { identifierType: resolvedType, rawIdentifier };
  }

  private issueScopedCredential(): {
    rawCredential: string;
    credentialHash: string;
    expiresAt: Date;
  } {
    const ttlSec = getAppEnv().INSTALLATION_CREDENTIAL_TTL_SEC;
    const rawCredential = `${SCOPED_CREDENTIAL_PREFIX}${this.cryptoService.generateRandomToken(32)}`;
    const credentialHash = this.cryptoService.sha256Hex(rawCredential);
    const expiresAt = new Date(Date.now() + ttlSec * 1000);
    return { rawCredential, credentialHash, expiresAt };
  }

  private buildEncryptedIdentifierFields(
    identifierType: RegistrationIdentifierType,
    rawIdentifier: string,
  ): {
    identifierType: RegistrationIdentifierType;
    fcmToken: string;
    fcmTokenCiphertext: string | null;
    fcmTokenHash: string;
    fcmTokenMasked: string;
    firebaseInstallationIdCiphertext: string | null;
    firebaseInstallationIdHash: string | null;
  } {
    const hash = this.cryptoService.sha256Hex(rawIdentifier);
    const ciphertext = this.cryptoService.encryptAes256Gcm(rawIdentifier);
    const masked = maskFcmToken(rawIdentifier);

    if (identifierType === RegistrationIdentifierType.FID) {
      return {
        identifierType,
        fcmToken: ENCRYPTED_PLACEHOLDER,
        fcmTokenCiphertext: null,
        fcmTokenHash: hash,
        fcmTokenMasked: masked,
        firebaseInstallationIdCiphertext: ciphertext,
        firebaseInstallationIdHash: hash,
      };
    }

    return {
      identifierType,
      fcmToken: ENCRYPTED_PLACEHOLDER,
      fcmTokenCiphertext: ciphertext,
      fcmTokenHash: hash,
      fcmTokenMasked: masked,
      firebaseInstallationIdCiphertext: null,
      firebaseInstallationIdHash: null,
    };
  }

  async register(game: AuthenticatedGameContext, dto: RegisterInstallationDto) {
    this.assertInstallationScope(game, dto.installationUuid);

    const suppliedPackage = (dto.packageName ?? dto.packageId ?? '').trim();
    if (!suppliedPackage || suppliedPackage !== game.packageId) {
      throw new ForbiddenException({
        code: 'PACKAGE_ID_MISMATCH',
        message: 'Package identifier does not match the authenticated game credential.',
      });
    }

    if (dto.firebaseAppId && dto.firebaseAppId.trim() !== game.firebaseAppId) {
      throw new ForbiddenException({
        code: 'FIREBASE_APP_ID_MISMATCH',
        message: 'Firebase Android App ID does not match the authenticated game registration.',
      });
    }

    if (dto.firebaseProjectId && dto.firebaseProjectId.trim() !== game.firebaseProjectId) {
      throw new ForbiddenException({
        code: 'FIREBASE_PROJECT_MISMATCH',
        message: 'Firebase Project ID does not match the central project.',
      });
    }

    const effectivePlatform: AppPlatform =
      dto.platform ??
      (game.appPlatform === 'IOS' ? AppPlatform.IOS : AppPlatform.ANDROID);

    if (
      game.appPlatform &&
      dto.platform &&
      dto.platform !== game.appPlatform
    ) {
      throw new ForbiddenException({
        code: 'PLATFORM_APP_MISMATCH',
        message: `Declared platform '${dto.platform}' does not match the attested ${game.appPlatform} Firebase app.`,
      });
    }

    const { identifierType, rawIdentifier } = this.resolveValidatedIdentifier(dto);
    const encryptedFields = this.buildEncryptedIdentifierFields(identifierType, rawIdentifier);
    const permission = dto.notificationPermission ?? dto.permissionStatus;
    const sdkVersion = dto.sdkVersion?.trim() || '1.0.0';
    const { rawCredential, credentialHash, expiresAt } = this.issueScopedCredential();
    const now = new Date();
    const attestationStatus = game.attestationStatus as AttestationStatus;

    const installation = await this.prisma.$transaction(async (tx) => {
      const upserted = await tx.deviceInstallation.upsert({
        where: {
          gameId_installationUuid: {
            gameId: game.id,
            installationUuid: dto.installationUuid.trim(),
          },
        },
        update: {
          firebaseAndroidAppId: game.firebaseAndroidAppId,
          platform: effectivePlatform,
          appVersion: dto.appVersion.trim(),
          sdkVersion,
          osVersion: dto.osVersion?.trim().slice(0, 32) || undefined,
          deviceModel: dto.deviceModel?.trim() || undefined,
          locale: dto.locale?.trim() || 'en',
          timezone: dto.timezone?.trim() || 'Asia/Kolkata',
          countryCode: dto.countryCode?.toUpperCase() || undefined,
          ...encryptedFields,
          attestationStatus,
          attestationVerifiedAt: now,
          installationCredentialHash: credentialHash,
          installationCredentialExpiresAt: expiresAt,
          tokenStatus: TokenStatus.VALID,
          permissionStatus: permission ?? undefined,
          status: InstallationStatus.ACTIVE,
          disabledAt: null,
          revokedAt: null,
          deletedAt: null,
          lastTokenUpdatedAt: now,
          lastActivityAt: now,
        },
        create: {
          gameId: game.id,
          firebaseAndroidAppId: game.firebaseAndroidAppId,
          installationUuid: dto.installationUuid.trim(),
          platform: effectivePlatform,
          appVersion: dto.appVersion.trim(),
          sdkVersion,
          osVersion: dto.osVersion?.trim().slice(0, 32) || null,
          deviceModel: dto.deviceModel?.trim() || null,
          locale: dto.locale?.trim() || 'en',
          timezone: dto.timezone?.trim() || 'Asia/Kolkata',
          countryCode: dto.countryCode?.toUpperCase() || null,
          ...encryptedFields,
          attestationStatus,
          attestationVerifiedAt: now,
          installationCredentialHash: credentialHash,
          installationCredentialExpiresAt: expiresAt,
          tokenStatus: TokenStatus.VALID,
          permissionStatus: permission ?? PermissionStatus.UNKNOWN,
          status: InstallationStatus.ACTIVE,
          lastTokenUpdatedAt: now,
          lastActivityAt: now,
        },
      });

      // Mark older installations within the SAME game holding the exact same identifier hash as STALE
      await tx.deviceInstallation.updateMany({
        where: {
          gameId: game.id,
          id: { not: upserted.id },
          tokenStatus: TokenStatus.VALID,
          ...(identifierType === RegistrationIdentifierType.FID
            ? { firebaseInstallationIdHash: encryptedFields.firebaseInstallationIdHash! }
            : { fcmTokenHash: encryptedFields.fcmTokenHash }),
        },
        data: { tokenStatus: TokenStatus.STALE },
      });

      await tx.game.update({ where: { id: game.id }, data: { lastActivityAt: now } });
      return upserted;
    });

    this.realtimeAnalytics.publish({
      eventType: 'installation.registered',
      gameId: installation.gameId,
      platform: installation.platform,
      summary: `Device registered (${installation.platform === 'IOS' ? 'iOS' : 'Android'})`,
    });

    return {
      id: installation.id,
      gameId: installation.gameId,
      installationUuid: installation.installationUuid,
      identifierType: installation.identifierType,
      tokenStatus: installation.tokenStatus,
      fcmTokenMasked: installation.fcmTokenMasked,
      maskedIdentifier: installation.fcmTokenMasked,
      attestationStatus: installation.attestationStatus,
      status: installation.status,
      registeredAt: installation.lastTokenUpdatedAt,
      installationCredential: rawCredential,
      credentialExpiresAt: expiresAt.toISOString(),
    };
  }

  async refreshToken(game: AuthenticatedGameContext, dto: RefreshTokenDto) {
    this.assertInstallationScope(game, dto.installationUuid);

    const existing = await this.prisma.deviceInstallation.findUnique({
      where: {
        gameId_installationUuid: {
          gameId: game.id,
          installationUuid: dto.installationUuid.trim(),
        },
      },
    });
    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundException({
        code: 'INSTALLATION_NOT_FOUND',
        message: 'Installation is not registered.',
      });
    }
    if (existing.status === InstallationStatus.REVOKED) {
      throw new ForbiddenException({
        code: 'INSTALLATION_REVOKED',
        message: 'Installation registration has been revoked.',
      });
    }

    const { identifierType, rawIdentifier } = this.resolveValidatedIdentifier({
      ...dto,
      fallbackType: existing.identifierType,
    });
    const encryptedFields = this.buildEncryptedIdentifierFields(identifierType, rawIdentifier);
    const permission = dto.notificationPermission ?? dto.permissionStatus;
    const { rawCredential, credentialHash, expiresAt } = this.issueScopedCredential();
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.deviceInstallation.update({
        where: { id: existing.id },
        data: {
          ...encryptedFields,
          tokenStatus: TokenStatus.VALID,
          installationCredentialHash: credentialHash,
          installationCredentialExpiresAt: expiresAt,
          ...(dto.appVersion ? { appVersion: dto.appVersion.trim() } : {}),
          ...(dto.sdkVersion ? { sdkVersion: dto.sdkVersion.trim() } : {}),
          ...(permission ? { permissionStatus: permission } : {}),
          lastTokenUpdatedAt: now,
          lastActivityAt: now,
        },
      });

      await tx.deviceInstallation.updateMany({
        where: {
          gameId: game.id,
          id: { not: existing.id },
          tokenStatus: TokenStatus.VALID,
          ...(identifierType === RegistrationIdentifierType.FID
            ? { firebaseInstallationIdHash: encryptedFields.firebaseInstallationIdHash! }
            : { fcmTokenHash: encryptedFields.fcmTokenHash }),
        },
        data: { tokenStatus: TokenStatus.STALE },
      });

      await tx.game.update({ where: { id: game.id }, data: { lastActivityAt: now } });
      return row;
    });

    this.realtimeAnalytics.publish({
      eventType: 'installation.updated',
      gameId: game.id,
      platform: updated.platform,
      summary: 'Device token or permission updated',
    });

    return {
      id: updated.id,
      installationUuid: updated.installationUuid,
      identifierType: updated.identifierType,
      fcmTokenMasked: updated.fcmTokenMasked,
      maskedIdentifier: updated.fcmTokenMasked,
      tokenStatus: updated.tokenStatus,
      lastTokenUpdatedAt: updated.lastTokenUpdatedAt,
      installationCredential: rawCredential,
      credentialExpiresAt: expiresAt.toISOString(),
    };
  }

  async heartbeat(game: AuthenticatedGameContext, dto: HeartbeatInstallationDto) {
    this.assertInstallationScope(game, dto.installationUuid);

    const existing = await this.prisma.deviceInstallation.findUnique({
      where: {
        gameId_installationUuid: {
          gameId: game.id,
          installationUuid: dto.installationUuid.trim(),
        },
      },
    });
    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundException({
        code: 'INSTALLATION_NOT_FOUND',
        message: 'Installation not found.',
      });
    }

    const permission = dto.notificationPermission ?? dto.permissionStatus;
    const now = new Date();
    const updated = await this.prisma.$transaction([
      this.prisma.deviceInstallation.update({
        where: { id: existing.id },
        data: {
          ...(dto.appVersion ? { appVersion: dto.appVersion.trim() } : {}),
          ...(dto.sdkVersion ? { sdkVersion: dto.sdkVersion.trim() } : {}),
          ...(permission ? { permissionStatus: permission } : {}),
          ...(dto.timezone ? { timezone: dto.timezone.trim() } : {}),
          lastHeartbeatAt: now,
          lastActivityAt: now,
        },
      }),
      this.prisma.game.update({ where: { id: game.id }, data: { lastActivityAt: now } }),
    ]);

    if (permission) {
      this.realtimeAnalytics.publish({
        eventType: 'installation.updated',
        gameId: game.id,
        platform: updated[0].platform,
        summary: `Notification permission updated (${permission.toLowerCase()})`,
      });
    }

    return {
      id: updated[0].id,
      status: updated[0].status,
      identifierType: updated[0].identifierType,
      permissionStatus: updated[0].permissionStatus,
      lastHeartbeatAt: updated[0].lastHeartbeatAt,
    };
  }

  async getClientStatus(game: AuthenticatedGameContext, installationUuid?: string) {
    const targetUuid = (installationUuid || game.boundInstallationUuid || '').trim();
    if (!targetUuid) {
      throw new BadRequestException({
        code: 'INSTALLATION_UUID_REQUIRED',
        message: 'installationUuid query parameter or scoped installation credential is required.',
      });
    }
    this.assertInstallationScope(game, targetUuid);

    const existing = await this.prisma.deviceInstallation.findUnique({
      where: {
        gameId_installationUuid: {
          gameId: game.id,
          installationUuid: targetUuid,
        },
      },
      select: {
        id: true,
        installationUuid: true,
        gameId: true,
        identifierType: true,
        fcmTokenMasked: true,
        tokenStatus: true,
        permissionStatus: true,
        attestationStatus: true,
        status: true,
        appVersion: true,
        sdkVersion: true,
        lastTokenUpdatedAt: true,
        lastHeartbeatAt: true,
        lastActivityAt: true,
        deletedAt: true,
      },
    });

    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundException({
        code: 'INSTALLATION_NOT_FOUND',
        message: 'Installation not found.',
      });
    }

    return {
      id: existing.id,
      installationUuid: existing.installationUuid,
      gameId: existing.gameId,
      packageId: game.packageId,
      identifierType: existing.identifierType,
      maskedIdentifier: existing.fcmTokenMasked,
      tokenStatus: existing.tokenStatus,
      permissionStatus: existing.permissionStatus,
      attestationStatus: existing.attestationStatus,
      status: existing.status,
      appVersion: existing.appVersion,
      sdkVersion: existing.sdkVersion,
      lastTokenUpdatedAt: existing.lastTokenUpdatedAt,
      lastHeartbeatAt: existing.lastHeartbeatAt,
      lastActivityAt: existing.lastActivityAt,
    };
  }

  async revokeByClient(game: AuthenticatedGameContext, dto: RevokeInstallationDto) {
    this.assertInstallationScope(game, dto.installationUuid);

    const existing = await this.prisma.deviceInstallation.findUnique({
      where: {
        gameId_installationUuid: {
          gameId: game.id,
          installationUuid: dto.installationUuid.trim(),
        },
      },
    });
    if (!existing) {
      throw new NotFoundException({
        code: 'INSTALLATION_NOT_FOUND',
        message: 'Installation not found.',
      });
    }

    await this.prisma.deviceInstallation.update({
      where: { id: existing.id },
      data: {
        status: InstallationStatus.REVOKED,
        tokenStatus: TokenStatus.UNREGISTERED,
        revokedAt: new Date(),
        installationCredentialHash: null,
        installationCredentialExpiresAt: null,
      },
    });

    this.realtimeAnalytics.publish({
      eventType: 'installation.unregistered',
      gameId: game.id,
      platform: existing.platform,
      summary: 'Device unregistered from notifications',
    });

    return { revoked: true, unregistered: true, id: existing.id };
  }

  async syncTopics(game: AuthenticatedGameContext, dto: SyncTopicsDto) {
    this.assertInstallationScope(game, dto.installationUuid);

    const existing = await this.prisma.deviceInstallation.findUnique({
      where: {
        gameId_installationUuid: {
          gameId: game.id,
          installationUuid: dto.installationUuid.trim(),
        },
      },
    });
    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundException({
        code: 'INSTALLATION_NOT_FOUND',
        message: 'Installation not found.',
      });
    }

    const uniqueTopics = Array.from(new Set(dto.subscribedTopics.map((t) => t.trim().toLowerCase())));
    for (const topic of uniqueTopics) {
      if (!isValidGameTopicForSlug(topic, game.slug)) {
        throw new BadRequestException({
          code: 'INVALID_TOPIC_NAMESPACE',
          message: `Topic '${topic}' must use this game's dedicated namespace (ess_game_${game.slug}_*).`,
        });
      }
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.gameTopicSubscription.updateMany({
        where: { installationId: existing.id, topicName: { notIn: uniqueTopics } },
        data: { subscribed: false, syncedAt: now },
      });
      for (const topicName of uniqueTopics) {
        await tx.gameTopicSubscription.upsert({
          where: { installationId_topicName: { installationId: existing.id, topicName } },
          update: { subscribed: true, syncedAt: now },
          create: {
            gameId: game.id,
            installationId: existing.id,
            topicName,
            subscribed: true,
            syncedAt: now,
          },
        });
      }
    });

    return { synced: true, topics: uniqueTopics };
  }

  async listForAdmin(params: {
    page?: number;
    limit?: number;
    search?: string;
    gameId?: string;
    platform?: AppPlatform;
    appVersion?: string;
    status?: InstallationStatus;
    tokenStatus?: TokenStatus;
    permissionStatus?: PermissionStatus;
    eligibility?: string;
    identifierType?: RegistrationIdentifierType;
    attestationStatus?: AttestationStatus;
    onlyStale?: boolean;
    onlyDuplicates?: boolean;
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
    const where: Prisma.DeviceInstallationWhereInput = { deletedAt: null };
    const andClauses: Prisma.DeviceInstallationWhereInput[] = [];

    if (range) {
      where.createdAt = { gte: range.from, lte: range.to };
    }
    if (params.gameId) where.gameId = params.gameId;
    if (params.platform) where.platform = params.platform;
    if (params.appVersion) where.appVersion = params.appVersion;
    if (params.status) where.status = params.status;
    if (params.tokenStatus) where.tokenStatus = params.tokenStatus;
    if (params.permissionStatus) where.permissionStatus = params.permissionStatus;
    if (params.identifierType) where.identifierType = params.identifierType;
    if (params.attestationStatus) where.attestationStatus = params.attestationStatus;

    // Exact centralized eligibility filter matching TargetingService / Analytics / Send
    const eligFilter = (params.eligibility || '').trim().toUpperCase();
    if (
      eligFilter === 'ELIGIBLE' ||
      eligFilter === 'INELIGIBLE' ||
      eligFilter === 'GRANTED_INELIGIBLE'
    ) {
      const targetableGames = await this.prisma.game.findMany({
        where: {
          deletedAt: null,
          targetingEnabled: true,
          status: { not: 'ARCHIVED' },
          ...(params.gameId ? { id: params.gameId } : {}),
        },
        select: {
          id: true,
          firebaseLinks: {
            where: { isPrimary: true },
            select: {
              firebaseAndroidAppId: true,
              firebaseAndroidApp: { select: { active: true } },
            },
          },
        },
      });
      const eligibleGameClauses: Prisma.DeviceInstallationWhereInput[] = targetableGames
        .map((g) => {
          const activeAppIds = g.firebaseLinks
            .filter((l) => l.firebaseAndroidApp.active)
            .map((l) => l.firebaseAndroidAppId);
          if (activeAppIds.length === 0) return null;
          return {
            gameId: g.id,
            firebaseAndroidAppId: { in: activeAppIds },
            status: InstallationStatus.ACTIVE,
            tokenStatus: TokenStatus.VALID,
            permissionStatus: { not: PermissionStatus.DENIED },
          } as Prisma.DeviceInstallationWhereInput;
        })
        .filter((v): v is Prisma.DeviceInstallationWhereInput => v !== null);

      const eligiblePredicate: Prisma.DeviceInstallationWhereInput =
        eligibleGameClauses.length > 0 ? { OR: eligibleGameClauses } : { id: { in: [] } };

      if (eligFilter === 'ELIGIBLE') {
        andClauses.push(eligiblePredicate);
      } else if (eligFilter === 'INELIGIBLE') {
        andClauses.push({ NOT: eligiblePredicate });
      } else if (eligFilter === 'GRANTED_INELIGIBLE') {
        andClauses.push({
          permissionStatus: { in: [PermissionStatus.GRANTED, PermissionStatus.PROVISIONAL] },
        });
        andClauses.push({ NOT: eligiblePredicate });
      }
    }

    if (params.search) {
      andClauses.push({
        OR: [
          { installationUuid: { contains: params.search, mode: 'insensitive' } },
          { appVersion: { contains: params.search, mode: 'insensitive' } },
          { deviceModel: { contains: params.search, mode: 'insensitive' } },
        ],
      });
    }

    if (params.onlyStale) {
      const cutoff = new Date(Date.now() - STALE_TOKEN_DAYS * 86400_000);
      andClauses.push({
        OR: [
          { tokenStatus: { in: ['STALE', 'INVALID', 'UNREGISTERED'] } },
          { lastTokenUpdatedAt: { lt: cutoff } },
        ],
      });
    }

    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    if (params.onlyDuplicates) {
      const dups = await this.prisma.deviceInstallation.groupBy({
        by: ['gameId', 'fcmTokenHash'],
        where: { deletedAt: null, ...(params.gameId ? { gameId: params.gameId } : {}) },
        _count: { _all: true },
        having: { fcmTokenHash: { _count: { gt: 1 } } },
      });
      const dupHashes = dups.map((d) => d.fcmTokenHash);
      where.fcmTokenHash = { in: dupHashes.length > 0 ? dupHashes : ['__none__'] };
    }

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.deviceInstallation.count({ where }),
      this.prisma.deviceInstallation.findMany({
        where,
        orderBy: { lastActivityAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          installationUuid: true,
          gameId: true,
          platform: true,
          appVersion: true,
          sdkVersion: true,
          osVersion: true,
          deviceModel: true,
          locale: true,
          timezone: true,
          countryCode: true,
          identifierType: true,
          fcmTokenMasked: true, // NEVER return raw fcmToken or encrypted FID/token!
          tokenStatus: true,
          permissionStatus: true,
          attestationStatus: true,
          attestationVerifiedAt: true,
          status: true,
          lastTokenUpdatedAt: true,
          lastHeartbeatAt: true,
          lastActivityAt: true,
          disabledAt: true,
          revokedAt: true,
          createdAt: true,
          game: { select: { id: true, name: true, slug: true, packageId: true } },
        },
      }),
    ]);

    return {
      items: rows,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async getSummaryForAdmin(params: {
    gameId?: string;
    platform?: AppPlatform;
    appVersion?: string;
    preset?: string;
    from?: string;
    to?: string;
  }) {
    const range = resolveOptionalIstDateRange({
      preset: params.preset,
      from: params.from,
      to: params.to,
    });
    const where: Prisma.DeviceInstallationWhereInput = { deletedAt: null };
    if (range) {
      where.createdAt = { gte: range.from, lte: range.to };
    }
    if (params.gameId) where.gameId = params.gameId;
    if (params.platform) where.platform = params.platform;
    if (params.appVersion) where.appVersion = params.appVersion;

    const activeCutoff = range ? range.from : new Date(Date.now() - 30 * 86_400_000);
    const activeEnd = range ? range.to : new Date();
    const gameSql = params.gameId ? Prisma.sql`AND i.game_id = ${params.gameId}::uuid` : Prisma.empty;
    const platSql = params.platform
      ? Prisma.sql`AND i.platform = ${params.platform}::"AppPlatform"`
      : Prisma.empty;
    const verSql = params.appVersion ? Prisma.sql`AND i.app_version = ${params.appVersion}` : Prisma.empty;
    const createdSql = range
      ? Prisma.sql`AND i.created_at >= ${range.from} AND i.created_at <= ${range.to}`
      : Prisma.empty;

    const [eligibilityReport, attestationMatrix, verifiedActiveRows] = await Promise.all([
      this.targetingService.getAudienceEligibilityBreakdown({
        gameIds: params.gameId ? [params.gameId] : undefined,
        platform: params.platform,
        appVersion: params.appVersion,
        createdRange: range ? { from: range.from, to: range.to } : null,
      }),
      this.prisma.deviceInstallation.groupBy({
        by: ['attestationStatus'],
        where,
        _count: { _all: true },
      }),
      // Verified repeat-session / heartbeat activity across ALL installations (never treating initial registration as active gameplay!)
      this.prisma.$queryRaw<Array<{ cnt: bigint }>>(Prisma.sql`
        SELECT COUNT(*) AS cnt
        FROM device_installations i
        WHERE i.deleted_at IS NULL
          AND (
            (i.last_heartbeat_at >= ${activeCutoff} AND i.last_heartbeat_at <= ${activeEnd})
            OR (
              i.last_activity_at >= ${activeCutoff}
              AND i.last_activity_at <= ${activeEnd}
              AND i.last_activity_at > i.created_at + interval '1 minute'
            )
          )
          ${gameSql}
          ${platSql}
          ${verSql}
          ${createdSql}
      `),
    ]);

    const attestations = { verified: 0, signedKey: 0, devTest: 0, unverified: 0, failed: 0 };
    for (const row of attestationMatrix) {
      const c = row._count._all;
      if (
        row.attestationStatus === AttestationStatus.APP_CHECK_VERIFIED ||
        row.attestationStatus === AttestationStatus.PLAY_INTEGRITY_VERIFIED
      ) {
        attestations.verified += c;
      } else if (row.attestationStatus === AttestationStatus.HMAC_VERIFIED) {
        attestations.signedKey += c;
      } else if (row.attestationStatus === AttestationStatus.DEV_BYPASS) {
        attestations.devTest += c;
      } else if (row.attestationStatus === AttestationStatus.FAILED) {
        attestations.failed += c;
      } else {
        attestations.unverified += c;
      }
    }

    const snap = eligibilityReport.global;

    return {
      totalRegistered: snap.totalRegistered,
      activeDevices: Number(verifiedActiveRows[0]?.cnt ?? 0),
      eligibleDevices: snap.eligibleDevices,
      ineligibleDevices: snap.ineligibleDevices,
      androidCount: snap.androidRegistered,
      iosCount: snap.iosRegistered,
      permissions: snap.permissions,
      tokens: snap.tokens,
      statuses: snap.statuses,
      exclusionBreakdown: snap.exclusionBreakdown,
      attestations,
    };
  }

  async getByIdForAdmin(id: string) {
    const row = await this.prisma.deviceInstallation.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        installationUuid: true,
        gameId: true,
        firebaseAndroidAppId: true,
        platform: true,
        appVersion: true,
        sdkVersion: true,
        osVersion: true,
        deviceModel: true,
        locale: true,
        timezone: true,
        countryCode: true,
        identifierType: true,
        fcmTokenMasked: true, // NEVER expose raw FID or FCM token
        tokenStatus: true,
        permissionStatus: true,
        attestationStatus: true,
        attestationVerifiedAt: true,
        status: true,
        lastTokenUpdatedAt: true,
        lastHeartbeatAt: true,
        lastActivityAt: true,
        disabledAt: true,
        revokedAt: true,
        createdAt: true,
        game: { select: { id: true, name: true, slug: true, packageId: true } },
        firebaseAndroidApp: { select: { id: true, firebaseAppId: true, packageName: true } },
        topicSubscriptions: { where: { subscribed: true }, select: { topicName: true, syncedAt: true } },
        deliveries: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            campaignId: true,
            deliveryChannel: true,
            status: true,
            errorCode: true,
            sentAt: true,
            createdAt: true,
            campaign: { select: { id: true, name: true, title: true } },
          },
        },
      },
    });
    if (!row) {
      throw new NotFoundException({
        code: 'INSTALLATION_NOT_FOUND',
        message: 'Device installation not found.',
      });
    }
    return { installation: row, recentDeliveries: row.deliveries };
  }

  async adminSetStatus(
    id: string,
    nextStatus: InstallationStatus,
    admin: AuthenticatedAdmin,
    meta: { ip?: string; ua?: string; requestId?: string },
  ) {
    const existing = await this.prisma.deviceInstallation.findFirst({ where: { id, deletedAt: null } });
    if (!existing) {
      throw new NotFoundException({
        code: 'INSTALLATION_NOT_FOUND',
        message: 'Device installation not found.',
      });
    }

    const now = new Date();
    const updated = await this.prisma.deviceInstallation.update({
      where: { id },
      data: {
        status: nextStatus,
        ...(nextStatus === InstallationStatus.DISABLED ? { disabledAt: now } : {}),
        ...(nextStatus === InstallationStatus.ACTIVE ? { disabledAt: null } : {}),
        ...(nextStatus === InstallationStatus.REVOKED
          ? {
              tokenStatus: TokenStatus.UNREGISTERED,
              revokedAt: now,
              installationCredentialHash: null,
              installationCredentialExpiresAt: null,
            }
          : {}),
      },
      select: {
        id: true,
        gameId: true,
        installationUuid: true,
        identifierType: true,
        fcmTokenMasked: true,
        status: true,
        tokenStatus: true,
        disabledAt: true,
        revokedAt: true,
      },
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action:
        nextStatus === InstallationStatus.REVOKED
          ? 'INSTALLATION_REVOKED'
          : 'INSTALLATION_STATUS_UPDATED',
      resourceType: 'device_installation',
      resourceId: id,
      beforeJson: { status: existing.status, tokenStatus: existing.tokenStatus },
      afterJson: { status: updated.status, tokenStatus: updated.tokenStatus },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return { installation: updated };
  }
}
