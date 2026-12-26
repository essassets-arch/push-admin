import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CampaignPriority,
  CampaignStatus,
  CampaignTargetMode,
  DeliveryStatus,
  NotificationType,
  Prisma,
  ScheduleStatus,
} from '@prisma/client';
import type { Response } from 'express';
import crypto from 'node:crypto';
import {
  CustomDataPayloadSchema,
  isSafeClickUrl,
  isSafeDeepLink,
  isSafePublicHttpsUrl,
} from '@ess-push/shared';
import type { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { RedisService } from '../../common/redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { DeliveryService } from '../delivery/delivery.service';
import { FirebaseMessagingService } from '../firebase/firebase-messaging.service';
import { SegmentFilterInput, TargetingService } from '../targeting/targeting.service';
import {
  CreateCampaignDto,
  EstimateTargetDto,
  SendCampaignDto,
  TestCampaignDto,
  UpdateCampaignDto,
} from './campaigns.dto';

interface RequestMeta {
  ip?: string;
  ua?: string;
  requestId?: string;
}

const ALLOWED_SORT_FIELDS = new Set(['createdAt', 'submittedAt', 'name', 'status']);

@Injectable()
export class CampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly targetingService: TargetingService,
    private readonly deliveryService: DeliveryService,
    private readonly firebaseMessaging: FirebaseMessagingService,
    private readonly rateLimitService: RateLimitService,
    private readonly redisService: RedisService,
    private readonly auditService: AuditService,
  ) {}

  private validateContentFields(input: {
    notificationType?: NotificationType;
    imageUrl?: string | null;
    deepLink?: string | null;
    clickUrl?: string | null;
    customData?: Record<string, string>;
  }): {
    notificationType: NotificationType;
    imageUrl: string | null;
    clickUrl: string | null;
    deepLink: string | null;
    customData: Record<string, string>;
  } {
    const rawImage = input.imageUrl?.trim() || null;
    const rawClick = input.clickUrl?.trim() || input.deepLink?.trim() || null;

    if (rawImage && !isSafePublicHttpsUrl(rawImage)) {
      throw new BadRequestException({
        code: 'INVALID_IMAGE_URL',
        message: 'Image URL must be a valid public HTTPS URL.',
      });
    }

    if (rawClick && !isSafeClickUrl(rawClick)) {
      const isClickField = Boolean(input.clickUrl?.trim());
      throw new BadRequestException({
        code: isClickField ? 'INVALID_CLICK_URL' : 'INVALID_DEEP_LINK',
        message: isClickField
          ? 'Click URL or deep link uses an unsupported or unsafe URI scheme.'
          : 'Deep link uses an unsupported or unsafe URI scheme.',
      });
    }

    let customData: Record<string, string> = {};
    if (input.customData !== undefined) {
      const parsed = CustomDataPayloadSchema.safeParse(input.customData);
      if (!parsed.success) {
        throw new BadRequestException({
          code: 'INVALID_CUSTOM_DATA',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        });
      }
      customData = parsed.data;
    }

    if (input.notificationType) {
      if (input.notificationType === NotificationType.TEXT) {
        return {
          notificationType: NotificationType.TEXT,
          imageUrl: null,
          clickUrl: null,
          deepLink: null,
          customData,
        };
      }
      if (input.notificationType === NotificationType.IMAGE) {
        if (!rawImage) {
          throw new BadRequestException({
            code: 'IMAGE_URL_REQUIRED',
            message: 'Promotional Image URL is required for Image notifications.',
          });
        }
        return {
          notificationType: NotificationType.IMAGE,
          imageUrl: rawImage,
          clickUrl: null,
          deepLink: null,
          customData,
        };
      }
      if (input.notificationType === NotificationType.IMAGE_URL) {
        if (!rawImage) {
          throw new BadRequestException({
            code: 'IMAGE_URL_REQUIRED',
            message: 'Promotional Image URL is required for Image + Clickable URL notifications.',
          });
        }
        if (!rawClick) {
          throw new BadRequestException({
            code: 'CLICK_URL_REQUIRED',
            message: 'Click URL or deep link is required for Image + Clickable URL notifications.',
          });
        }
        return {
          notificationType: NotificationType.IMAGE_URL,
          imageUrl: rawImage,
          clickUrl: rawClick,
          deepLink: rawClick,
          customData,
        };
      }
    }

    // Legacy caller fallback (notificationType omitted): infer cleanly while preserving fields
    const inferredType =
      rawImage && rawClick
        ? NotificationType.IMAGE_URL
        : rawImage
          ? NotificationType.IMAGE
          : NotificationType.TEXT;

    if (input.deepLink && input.deepLink.trim() !== '' && !isSafeDeepLink(input.deepLink)) {
      throw new BadRequestException({
        code: 'INVALID_DEEP_LINK',
        message: 'Deep link uses an unsupported or unsafe URI scheme.',
      });
    }

    return {
      notificationType: inferredType,
      imageUrl: rawImage,
      clickUrl: rawClick,
      deepLink: rawClick,
      customData,
    };
  }

  private extractStoredInstallationIds(val: Prisma.JsonValue | null | undefined): string[] | undefined {
    if (!Array.isArray(val)) return undefined;
    const ids = val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    return ids.length > 0 ? ids : undefined;
  }

  async estimate(dto: EstimateTargetDto) {
    return this.targetingService.resolveAndEstimate({
      targetMode: dto.targetMode ?? CampaignTargetMode.ALL_GAMES,
      gameIds: dto.gameIds,
      targetInstallationIds: dto.targetInstallationIds,
      topicName: dto.topicName,
      segmentFilter: dto.segmentFilter ?? null,
    });
  }

  async create(
    dto: CreateCampaignDto,
    admin: AuthenticatedAdmin,
    meta: RequestMeta,
    headerIdempotencyKey?: string,
  ) {
    const validated = this.validateContentFields({
      notificationType: dto.notificationType,
      imageUrl: dto.imageUrl,
      deepLink: dto.deepLink,
      clickUrl: dto.clickUrl,
      customData: dto.customData,
    });

    const idempotencyKey = (
      headerIdempotencyKey?.trim() ||
      dto.idempotencyKey?.trim() ||
      `camp_${crypto.randomUUID()}`
    ).slice(0, 128);

    const existing = await this.prisma.notificationCampaign.findUnique({
      where: { idempotencyKey },
      include: { targets: { include: { game: { select: { id: true, name: true, slug: true, packageId: true } } } } },
    });
    if (existing) {
      return existing;
    }

    if (dto.templateId) {
      const tpl = await this.prisma.notificationTemplate.findFirst({
        where: { id: dto.templateId, deletedAt: null },
      });
      if (!tpl) {
        throw new BadRequestException({
          code: 'TEMPLATE_NOT_FOUND',
          message: 'Referenced notification template was not found.',
        });
      }
    }

    const effectiveTargetMode = dto.targetMode ?? CampaignTargetMode.ALL_GAMES;
    const uniqueInstallIds =
      effectiveTargetMode === CampaignTargetMode.SPECIFIC_DEVICES
        ? Array.from(new Set(dto.targetInstallationIds || []))
        : undefined;

    const resolvedTarget = await this.targetingService.resolveAndEstimate({
      targetMode: effectiveTargetMode,
      gameIds: dto.gameIds,
      targetInstallationIds: uniqueInstallIds,
      topicName: dto.topicName,
      segmentFilter: dto.segmentFilter ?? null,
    });

    const campaign = await this.prisma.$transaction(async (tx) => {
      const created = await tx.notificationCampaign.create({
        data: {
          name: dto.name.trim(),
          templateId: dto.templateId ?? null,
          notificationType: validated.notificationType,
          title: dto.title.trim(),
          body: dto.body.trim(),
          imageUrl: validated.imageUrl,
          iconConfigJson: dto.iconConfig
            ? (dto.iconConfig as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          category: dto.category?.trim() || 'general',
          deepLink: validated.deepLink,
          clickUrl: validated.clickUrl,
          customDataJson: validated.customData as Prisma.InputJsonValue,
          language: dto.language?.trim() || 'en',
          priority: dto.priority ?? CampaignPriority.HIGH,
          targetMode: effectiveTargetMode,
          segmentFilterJson: dto.segmentFilter
            ? (dto.segmentFilter as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          targetInstallationIdsJson: uniqueInstallIds
            ? (uniqueInstallIds as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          status: CampaignStatus.DRAFT,
          idempotencyKey,
          estimatedTargetCount: resolvedTarget.totalEstimatedInstallations,
          createdById: admin.id,
        },
      });

      await tx.notificationTarget.createMany({
        data: resolvedTarget.affectedGames.map((g) => ({
          campaignId: created.id,
          gameId: g.gameId,
          topicName: g.topicName,
          segmentFilterJson: dto.segmentFilter
            ? (dto.segmentFilter as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          estimatedInstallations: g.estimatedInstallations,
        })),
      });

      return tx.notificationCampaign.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          targets: {
            include: {
              game: { select: { id: true, name: true, slug: true, packageId: true } },
            },
          },
        },
      });
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'CAMPAIGN_CREATED',
      resourceType: 'campaign',
      resourceId: campaign.id,
      afterJson: {
        name: campaign.name,
        notificationType: campaign.notificationType,
        targetMode: campaign.targetMode,
        affectedGameCount: campaign.targets.length,
        estimatedTargetCount: campaign.estimatedTargetCount,
      },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return campaign;
  }

  async list(params: {
    page?: number;
    limit?: number;
    status?: string;
    notificationType?: string;
    targetMode?: string;
    gameId?: string;
    search?: string;
    sortBy?: string;
    sortDir?: string;
    from?: string;
    to?: string;
  }) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const sortBy = ALLOWED_SORT_FIELDS.has(params.sortBy || '')
      ? (params.sortBy as 'createdAt' | 'submittedAt' | 'name' | 'status')
      : 'createdAt';
    const sortDir: Prisma.SortOrder = params.sortDir === 'asc' ? 'asc' : 'desc';

    const where: Prisma.NotificationCampaignWhereInput = { deletedAt: null };
    if (params.status && Object.values(CampaignStatus).includes(params.status as CampaignStatus)) {
      where.status = params.status as CampaignStatus;
    }
    if (
      params.notificationType &&
      Object.values(NotificationType).includes(params.notificationType as NotificationType)
    ) {
      where.notificationType = params.notificationType as NotificationType;
    }
    if (
      params.targetMode &&
      Object.values(CampaignTargetMode).includes(params.targetMode as CampaignTargetMode)
    ) {
      where.targetMode = params.targetMode as CampaignTargetMode;
    }
    if (params.gameId) {
      where.targets = { some: { gameId: params.gameId } };
    }
    if (params.search?.trim()) {
      where.OR = [
        { name: { contains: params.search.trim(), mode: 'insensitive' } },
        { title: { contains: params.search.trim(), mode: 'insensitive' } },
      ];
    }
    if (params.from || params.to) {
      where.createdAt = {};
      if (params.from) {
        const d = new Date(params.from);
        if (!Number.isNaN(d.getTime())) where.createdAt.gte = d;
      }
      if (params.to) {
        const d = new Date(params.to);
        if (!Number.isNaN(d.getTime())) where.createdAt.lte = d;
      }
    }

    const [total, campaigns] = await this.prisma.$transaction([
      this.prisma.notificationCampaign.count({ where }),
      this.prisma.notificationCampaign.findMany({
        where,
        orderBy: { [sortBy]: sortDir },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          targets: {
            include: {
              game: { select: { id: true, name: true, slug: true, packageId: true } },
            },
          },
          schedule: true,
          createdBy: { select: { id: true, fullName: true, email: true } },
        },
      }),
    ]);

    const campaignIds = campaigns.map((c) => c.id);
    const eventGroups = campaignIds.length
      ? await this.prisma.notificationEvent.groupBy({
          by: ['campaignId', 'eventType'],
          where: { campaignId: { in: campaignIds } },
          _count: { _all: true },
        })
      : [];

    const eventsByCampaign = new Map<
      string,
      { received: number; displayed: number; opened: number; actionClicked: number }
    >();
    for (const row of eventGroups) {
      const bucket = eventsByCampaign.get(row.campaignId) ?? {
        received: 0,
        displayed: 0,
        opened: 0,
        actionClicked: 0,
      };
      if (row.eventType === 'notification_received') bucket.received = row._count._all;
      if (row.eventType === 'notification_displayed') bucket.displayed = row._count._all;
      if (row.eventType === 'notification_opened') bucket.opened = row._count._all;
      if (row.eventType === 'notification_action_clicked') bucket.actionClicked = row._count._all;
      eventsByCampaign.set(row.campaignId, bucket);
    }

    const items = campaigns.map((c) => ({
      ...c,
      telemetry: eventsByCampaign.get(c.id) ?? {
        received: 0,
        displayed: 0,
        opened: 0,
        actionClicked: 0,
      },
    }));

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async findById(id: string) {
    const campaign = await this.prisma.notificationCampaign.findFirst({
      where: { id, deletedAt: null },
      include: {
        targets: {
          include: {
            game: {
              select: {
                id: true,
                name: true,
                slug: true,
                packageId: true,
                targetingEnabled: true,
              },
            },
          },
        },
        schedule: true,
        template: { select: { id: true, name: true, language: true } },
        createdBy: { select: { id: true, fullName: true, email: true } },
      },
    });
    if (!campaign) {
      throw new NotFoundException({
        code: 'CAMPAIGN_NOT_FOUND',
        message: 'Campaign was not found.',
      });
    }

    const [
      deliveryBreakdownRows,
      perGameDeliveryRows,
      perGameEventRows,
      eventBreakdown,
      uniqueEventCounts,
      recentClicksRaw,
    ] = await Promise.all([
      this.prisma.$queryRaw<Array<{ status: string; cnt: bigint }>>(Prisma.sql`
        SELECT d.status::text AS status, COUNT(*) AS cnt
        FROM notification_deliveries d
        WHERE d.campaign_id = ${id}::uuid
          AND NOT EXISTS (
            SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
          )
        GROUP BY d.status
      `),
      this.prisma.$queryRaw<
        Array<{
          game_id: string;
          submitted: bigint;
          accepted: bigint;
          failed: bigint;
          invalid_tokens: bigint;
          pending: bigint;
        }>
      >(Prisma.sql`
        SELECT
          d.game_id::text AS game_id,
          COUNT(*) FILTER (WHERE d.status NOT IN ('QUEUED', 'CANCELLED')) AS submitted,
          COUNT(*) FILTER (WHERE d.status = 'FCM_ACCEPTED') AS accepted,
          COUNT(*) FILTER (WHERE d.status IN ('FAILED_PERMANENT', 'FAILED_TRANSIENT')) AS failed,
          COUNT(*) FILTER (
            WHERE d.status = 'FAILED_PERMANENT'
              AND (
                LOWER(COALESCE(d.error_code, '')) LIKE '%not-registered%'
                OR LOWER(COALESCE(d.error_code, '')) LIKE '%unregistered%'
                OR LOWER(COALESCE(d.error_code, '')) LIKE '%not-found%'
                OR LOWER(COALESCE(d.error_code, '')) LIKE '%invalid-registration-token%'
                OR LOWER(COALESCE(d.error_code, '')) LIKE '%invalid-fid%'
              )
          ) AS invalid_tokens,
          COUNT(*) FILTER (WHERE d.status IN ('QUEUED', 'SUBMITTED')) AS pending
        FROM notification_deliveries d
        WHERE d.campaign_id = ${id}::uuid
          AND NOT EXISTS (
            SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
          )
        GROUP BY d.game_id
      `),
      this.prisma.$queryRaw<
        Array<{
          game_id: string;
          confirmed_delivered: bigint;
          unique_clicks: bigint;
          total_clicks: bigint;
        }>
      >(Prisma.sql`
        SELECT
          e.game_id::text AS game_id,
          COUNT(DISTINCT e.installation_id) FILTER (
            WHERE e.event_type IN ('notification_received', 'notification_displayed', 'notification_opened', 'notification_action_clicked')
          ) AS confirmed_delivered,
          COUNT(DISTINCT e.installation_id) FILTER (
            WHERE e.event_type IN ('notification_opened', 'notification_action_clicked')
          ) AS unique_clicks,
          COUNT(*) FILTER (
            WHERE e.event_type IN ('notification_opened', 'notification_action_clicked')
          ) AS total_clicks
        FROM notification_events e
        WHERE e.campaign_id = ${id}::uuid
        GROUP BY e.game_id
      `),
      this.prisma.notificationEvent.groupBy({
        by: ['eventType'],
        where: { campaignId: id },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<
        Array<{
          confirmed_delivered: bigint;
          impressions: bigint;
          unique_clicks: bigint;
          total_clicks: bigint;
        }>
      >(Prisma.sql`
        SELECT
          COUNT(DISTINCT installation_id) FILTER (
            WHERE event_type IN ('notification_received', 'notification_displayed', 'notification_opened', 'notification_action_clicked')
          ) AS confirmed_delivered,
          COUNT(DISTINCT installation_id) FILTER (
            WHERE event_type = 'notification_displayed'
          ) AS impressions,
          COUNT(DISTINCT installation_id) FILTER (
            WHERE event_type IN ('notification_opened', 'notification_action_clicked')
          ) AS unique_clicks,
          COUNT(*) FILTER (
            WHERE event_type IN ('notification_opened', 'notification_action_clicked')
          ) AS total_clicks
        FROM notification_events
        WHERE campaign_id = ${id}::uuid
      `),
      this.prisma.notificationEvent.findMany({
        where: {
          campaignId: id,
          eventType: { in: ['notification_opened', 'notification_action_clicked'] },
        },
        orderBy: { occurredAtUtc: 'desc' },
        take: 25,
        select: {
          id: true,
          eventType: true,
          occurredAtUtc: true,
          game: { select: { id: true, name: true } },
          installation: {
            select: {
              id: true,
              platform: true,
              deviceModel: true,
              appVersion: true,
              fcmTokenMasked: true,
            },
          },
        },
      }),
    ]);

    const deliveriesByStatus: Record<string, number> = {
      QUEUED: 0,
      SUBMITTED: 0,
      FCM_ACCEPTED: 0,
      FAILED_TRANSIENT: 0,
      FAILED_PERMANENT: 0,
      CANCELLED: 0,
    };
    for (const row of deliveryBreakdownRows) {
      deliveriesByStatus[row.status] = Number(row.cnt);
    }

    const perGameDelMap = new Map(perGameDeliveryRows.map((r) => [r.game_id, r]));
    const perGameEvtMap = new Map(perGameEventRows.map((r) => [r.game_id, r]));

    const telemetry = {
      received: 0,
      displayed: 0,
      opened: 0,
      actionClicked: 0,
    };
    for (const row of eventBreakdown) {
      if (row.eventType === 'notification_received') telemetry.received = row._count._all;
      if (row.eventType === 'notification_displayed') telemetry.displayed = row._count._all;
      if (row.eventType === 'notification_opened') telemetry.opened = row._count._all;
      if (row.eventType === 'notification_action_clicked') telemetry.actionClicked = row._count._all;
    }

    const ue = uniqueEventCounts[0];
    const confirmedDelivered = ue ? Number(ue.confirmed_delivered) : 0;
    const impressions = ue ? Number(ue.impressions) : 0;
    const uniqueClicks = ue ? Number(ue.unique_clicks) : 0;
    const totalClicks = ue ? Number(ue.total_clicks) : 0;
    const pendingCount = (deliveriesByStatus.QUEUED || 0) + (deliveriesByStatus.SUBMITTED || 0);
    const notClickedCount = Math.max(0, campaign.fcmAcceptedCount - uniqueClicks);
    const pct2 = (num: number, den: number) =>
      den > 0 ? Math.round((num / den) * 10000) / 100 : null;

    const perApplicationBreakdown = campaign.targets.map((t) => {
      const del = perGameDelMap.get(t.gameId);
      const evt = perGameEvtMap.get(t.gameId);
      const submitted = del ? Number(del.submitted) : 0;
      const accepted = del ? Number(del.accepted) : 0;
      const failed = del ? Number(del.failed) : 0;
      const invalidTokens = del ? Number(del.invalid_tokens) : 0;
      const pending = del ? Number(del.pending) : 0;
      const appDelivered = evt ? Number(evt.confirmed_delivered) : 0;
      const appClicks = evt ? Number(evt.unique_clicks) : 0;
      const appTotalClicks = evt ? Number(evt.total_clicks) : 0;
      return {
        gameId: t.game.id,
        gameName: t.game.name,
        packageId: t.game.packageId,
        targetedRecipients: t.estimatedInstallations,
        submitted,
        accepted,
        confirmedDelivered: appDelivered > 0 ? appDelivered : null,
        uniqueClicks: appClicks,
        totalClicks: appTotalClicks,
        notClicked: Math.max(0, accepted - appClicks),
        failed,
        invalidTokens,
        pending,
        acceptanceRatePct: pct2(accepted, submitted),
        ctrPct: pct2(appClicks, accepted),
      };
    });

    return {
      ...campaign,
      deliveriesByStatus,
      telemetry,
      perApplicationBreakdown,
      metrics: {
        targetedRecipients: campaign.estimatedTargetCount,
        submitted: campaign.submittedCount,
        successfullySent: campaign.fcmAcceptedCount,
        confirmedDelivered: confirmedDelivered > 0 ? confirmedDelivered : null,
        impressions: impressions > 0 ? impressions : null,
        uniqueClicks,
        totalClicks,
        notClicked: notClickedCount,
        pendingCount,
        failedCount: campaign.failedCount,
        retryableFailedCount: deliveriesByStatus.FAILED_TRANSIENT || 0,
        permanentFailedCount: deliveriesByStatus.FAILED_PERMANENT || 0,
        acceptanceRatePct: pct2(campaign.fcmAcceptedCount, campaign.submittedCount),
        confirmedDeliveryRatePct:
          confirmedDelivered > 0 ? pct2(confirmedDelivered, campaign.fcmAcceptedCount) : null,
        ctrPct: pct2(uniqueClicks, campaign.fcmAcceptedCount),
        ctrVsConfirmedDeliveredPct:
          confirmedDelivered > 0 ? pct2(uniqueClicks, confirmedDelivered) : null,
      },
      recentClicks: recentClicksRaw.map((ev) => ({
        id: ev.id,
        eventType: ev.eventType,
        occurredAtUtc: ev.occurredAtUtc.toISOString(),
        gameName: ev.game.name,
        installationId: ev.installation.id,
        platform: ev.installation.platform,
        deviceModel: ev.installation.deviceModel,
        appVersion: ev.installation.appVersion,
        fcmTokenMasked: ev.installation.fcmTokenMasked,
      })),
    };
  }

  async listDeliveries(
    campaignId: string,
    params: {
      page?: number;
      limit?: number;
      status?: string;
      gameId?: string;
      engagement?: string;
    },
  ) {
    const exists = await this.prisma.notificationCampaign.findFirst({
      where: { id: campaignId, deletedAt: null },
      select: { id: true },
    });
    if (!exists) {
      throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found.' });
    }

    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const where: Prisma.NotificationDeliveryWhereInput = { campaignId };
    if (params.status && Object.values(DeliveryStatus).includes(params.status as DeliveryStatus)) {
      where.status = params.status as DeliveryStatus;
    }
    if (params.gameId) {
      where.gameId = params.gameId;
    }

    const engagement = (params.engagement || 'all').toLowerCase();
    if (engagement === 'clicked' || engagement === 'not_clicked') {
      const clickedRows = await this.prisma.notificationEvent.findMany({
        where: {
          campaignId,
          eventType: { in: ['notification_opened', 'notification_action_clicked'] },
        },
        select: { installationId: true },
        distinct: ['installationId'],
      });
      const clickedIds = clickedRows.map((r) => r.installationId);

      if (engagement === 'clicked') {
        if (clickedIds.length === 0) {
          return { items: [], pagination: { page, limit, total: 0, totalPages: 1 } };
        }
        where.installationId = { in: clickedIds };
      } else {
        // Remaining users: accepted deliveries whose installation has not clicked
        where.status = DeliveryStatus.FCM_ACCEPTED;
        where.installationId = clickedIds.length > 0 ? { notIn: clickedIds } : { not: null };
      }
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.notificationDelivery.count({ where }),
      this.prisma.notificationDelivery.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          game: { select: { id: true, name: true, slug: true, packageId: true } },
          installation: {
            select: {
              id: true,
              installationUuid: true,
              platform: true,
              deviceModel: true,
              appVersion: true,
              fcmTokenMasked: true, // NEVER raw fcmToken!
              tokenStatus: true,
              status: true,
            },
          },
        },
      }),
    ]);

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async exportCampaignCsv(campaignId: string): Promise<{ filename: string; csv: string }> {
    const campaign = await this.findById(campaignId);
    const [deliveries, clickRows] = await Promise.all([
      this.prisma.notificationDelivery.findMany({
        where: { campaignId },
        orderBy: { createdAt: 'desc' },
        take: 5000,
        include: {
          game: { select: { name: true, packageId: true } },
          installation: {
            select: {
              id: true,
              platform: true,
              deviceModel: true,
              appVersion: true,
              fcmTokenMasked: true,
            },
          },
        },
      }),
      this.prisma.notificationEvent.findMany({
        where: {
          campaignId,
          eventType: { in: ['notification_opened', 'notification_action_clicked'] },
        },
        select: { installationId: true, occurredAtUtc: true },
      }),
    ]);

    const clickedAtMap = new Map<string, string>();
    for (const c of clickRows) {
      if (!clickedAtMap.has(c.installationId)) {
        clickedAtMap.set(c.installationId, c.occurredAtUtc.toISOString());
      }
    }

    const esc = (v: unknown): string => {
      if (v === null || v === undefined) return '';
      let s = String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const headers = [
      'Campaign ID',
      'Campaign Name',
      'Application',
      'Platform',
      'Device',
      'Masked Token',
      'Delivery Status',
      'Attempt',
      'Clicked',
      'Clicked At (UTC)',
      'Error Code',
      'Sent At (UTC)',
    ];

    const lines = [
      headers.map(esc).join(','),
      ...deliveries.map((d) => {
        const clickedAt = d.installation?.id ? clickedAtMap.get(d.installation.id) || '' : '';
        return [
          campaign.id,
          campaign.name,
          d.game.name,
          d.installation?.platform || d.deliveryChannel,
          d.installation?.deviceModel || '',
          d.installation?.fcmTokenMasked || d.topicName || '',
          d.status,
          d.attemptCount,
          clickedAt ? 'YES' : 'NO',
          clickedAt,
          d.errorCode || '',
          (d.sentAt || d.createdAt).toISOString(),
        ]
          .map(esc)
          .join(',');
      }),
    ];

    const slugSafe = campaign.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'campaign';

    return {
      filename: `ess-campaign-${slugSafe}-${campaign.id.slice(0, 8)}.csv`,
      csv: `\uFEFF${lines.join('\r\n')}\r\n`,
    };
  }

  async update(
    id: string,
    dto: UpdateCampaignDto,
    admin: AuthenticatedAdmin,
    meta: RequestMeta,
  ) {
    const existing = await this.prisma.notificationCampaign.findFirst({
      where: { id, deletedAt: null },
      include: { targets: true },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found.' });
    }
    if (
      existing.status !== CampaignStatus.DRAFT &&
      existing.status !== CampaignStatus.SCHEDULED
    ) {
      throw new ConflictException({
        code: 'CAMPAIGN_IMMUTABLE',
        message: 'Only Draft or Scheduled campaigns can be edited.',
      });
    }

    const nextNotificationType = dto.notificationType ?? existing.notificationType;
    const nextImageCandidate = dto.imageUrl !== undefined ? dto.imageUrl : existing.imageUrl;
    const nextClickCandidate =
      dto.clickUrl !== undefined
        ? dto.clickUrl
        : dto.deepLink !== undefined
          ? dto.deepLink
          : existing.clickUrl ?? existing.deepLink;

    const contentChanged =
      dto.notificationType !== undefined ||
      dto.imageUrl !== undefined ||
      dto.clickUrl !== undefined ||
      dto.deepLink !== undefined ||
      dto.customData !== undefined;

    const validatedContent = contentChanged
      ? this.validateContentFields({
          notificationType: nextNotificationType,
          imageUrl: nextImageCandidate,
          clickUrl: nextClickCandidate,
          deepLink: nextClickCandidate,
          customData: dto.customData,
        })
      : null;

    const targetChanged =
      dto.targetMode !== undefined ||
      dto.gameIds !== undefined ||
      dto.targetInstallationIds !== undefined ||
      dto.topicName !== undefined ||
      dto.segmentFilter !== undefined;

    const nextTargetMode = dto.targetMode ?? existing.targetMode;
    const nextGameIds = dto.gameIds ?? existing.targets.map((t) => t.gameId);
    const nextInstallIds =
      nextTargetMode === CampaignTargetMode.SPECIFIC_DEVICES
        ? Array.from(
            new Set(
              dto.targetInstallationIds ??
                this.extractStoredInstallationIds(existing.targetInstallationIdsJson) ??
                [],
            ),
          )
        : undefined;
    const nextTopicName = dto.topicName ?? existing.targets[0]?.topicName ?? undefined;
    const nextSegmentFilter =
      dto.segmentFilter !== undefined
        ? dto.segmentFilter
        : ((existing.segmentFilterJson as SegmentFilterInput | null) ?? null);

    const resolvedTarget = targetChanged
      ? await this.targetingService.resolveAndEstimate({
          targetMode: nextTargetMode,
          gameIds: nextGameIds,
          targetInstallationIds: nextInstallIds,
          topicName: nextTopicName,
          segmentFilter: nextSegmentFilter,
        })
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.notificationCampaign.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.body !== undefined ? { body: dto.body.trim() } : {}),
          ...(validatedContent
            ? {
                notificationType: validatedContent.notificationType,
                imageUrl: validatedContent.imageUrl,
                clickUrl: validatedContent.clickUrl,
                deepLink: validatedContent.deepLink,
              }
            : {}),
          ...(dto.iconConfig !== undefined
            ? {
                iconConfigJson: dto.iconConfig
                  ? (dto.iconConfig as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
              }
            : {}),
          ...(dto.category !== undefined ? { category: dto.category.trim() } : {}),
          ...(dto.customData !== undefined && validatedContent
            ? { customDataJson: validatedContent.customData as Prisma.InputJsonValue }
            : {}),
          ...(dto.language !== undefined ? { language: dto.language.trim() } : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(resolvedTarget
            ? {
                targetMode: nextTargetMode,
                segmentFilterJson: nextSegmentFilter
                  ? (nextSegmentFilter as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
                targetInstallationIdsJson: nextInstallIds
                  ? (nextInstallIds as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
                estimatedTargetCount: resolvedTarget.totalEstimatedInstallations,
              }
            : {}),
        },
      });

      if (resolvedTarget) {
        await tx.notificationTarget.deleteMany({ where: { campaignId: id } });
        await tx.notificationTarget.createMany({
          data: resolvedTarget.affectedGames.map((g) => ({
            campaignId: id,
            gameId: g.gameId,
            topicName: g.topicName,
            segmentFilterJson: nextSegmentFilter
              ? (nextSegmentFilter as unknown as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            estimatedInstallations: g.estimatedInstallations,
          })),
        });
      }

      return tx.notificationCampaign.findUniqueOrThrow({
        where: { id },
        include: {
          targets: {
            include: {
              game: { select: { id: true, name: true, slug: true, packageId: true } },
            },
          },
          schedule: true,
        },
      });
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'CAMPAIGN_UPDATED',
      resourceType: 'campaign',
      resourceId: id,
      beforeJson: { name: existing.name, title: existing.title, targetMode: existing.targetMode },
      afterJson: { name: updated.name, title: updated.title, targetMode: updated.targetMode },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return updated;
  }

  async sendNow(
    id: string,
    dto: SendCampaignDto,
    admin: AuthenticatedAdmin,
    meta: RequestMeta,
    res?: Response,
  ) {
    const allowed = await this.rateLimitService.consumeCampaignSend(admin.id, res);
    if (!allowed) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'Campaign send rate limit reached. Please wait a moment and try again.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const lockKey = `campaign:send:${id}`;
    const locked = await this.redisService.acquireLock(lockKey, 30);
    if (!locked) {
      throw new ConflictException({
        code: 'CAMPAIGN_SEND_IN_PROGRESS',
        message: 'This campaign is already being submitted.',
      });
    }

    try {
      const campaign = await this.prisma.notificationCampaign.findFirst({
        where: { id, deletedAt: null },
        include: { targets: true, schedule: true },
      });
      if (!campaign) {
        throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found.' });
      }
      if (
        campaign.status !== CampaignStatus.DRAFT &&
        campaign.status !== CampaignStatus.SCHEDULED
      ) {
        throw new ConflictException({
          code: 'CAMPAIGN_NOT_SENDABLE',
          message: `Campaign in status '${campaign.status}' cannot be sent immediately.`,
        });
      }

      if (campaign.targetMode === CampaignTargetMode.ALL_GAMES && !dto.confirmAllGames) {
        throw new BadRequestException({
          code: 'ALL_GAMES_CONFIRMATION_REQUIRED',
          message: 'All-games campaigns require explicit confirmation (confirmAllGames: true) after reviewing affected games.',
        });
      }

      // Live target validation right before sending (prevents stale target drift)
      const freshTarget = await this.targetingService.resolveAndEstimate({
        targetMode: campaign.targetMode,
        gameIds:
          campaign.targetMode === CampaignTargetMode.ALL_GAMES ||
          campaign.targetMode === CampaignTargetMode.SPECIFIC_DEVICES
            ? undefined
            : campaign.targets.map((t) => t.gameId),
        targetInstallationIds:
          campaign.targetMode === CampaignTargetMode.SPECIFIC_DEVICES
            ? this.extractStoredInstallationIds(campaign.targetInstallationIdsJson)
            : undefined,
        topicName: campaign.targets[0]?.topicName ?? undefined,
        segmentFilter: (campaign.segmentFilterJson as SegmentFilterInput | null) ?? null,
      });

      await this.prisma.$transaction(async (tx) => {
        await tx.notificationTarget.deleteMany({ where: { campaignId: id } });
        await tx.notificationTarget.createMany({
          data: freshTarget.affectedGames.map((g) => ({
            campaignId: id,
            gameId: g.gameId,
            topicName: g.topicName,
            segmentFilterJson: campaign.segmentFilterJson ?? Prisma.JsonNull,
            estimatedInstallations: g.estimatedInstallations,
          })),
        });
        await tx.notificationCampaign.update({
          where: { id },
          data: {
            status: CampaignStatus.QUEUED,
            submittedAt: new Date(),
            estimatedTargetCount: freshTarget.totalEstimatedInstallations,
          },
        });
        if (campaign.schedule && campaign.schedule.status === ScheduleStatus.SCHEDULED) {
          await tx.scheduledNotification.update({
            where: { id: campaign.schedule.id },
            data: { status: ScheduleStatus.ENQUEUED },
          });
        }
      });

      if (campaign.schedule?.bullmqJobId) {
        await this.deliveryService.removeScheduledJob(campaign.schedule.bullmqJobId);
      }

      const dispatch = await this.deliveryService.enqueueCampaignFanout(id);

      await this.auditService.log({
        actorAdminId: admin.id,
        actorEmail: admin.email,
        actorRole: admin.role,
        action: 'CAMPAIGN_SENT',
        resourceType: 'campaign',
        resourceId: id,
        afterJson: {
          targetMode: campaign.targetMode,
          affectedGameIds: freshTarget.affectedGames.map((g) => g.gameId),
          estimatedTargetCount: freshTarget.totalEstimatedInstallations,
          dispatchMode: dispatch.mode,
        },
        ip: meta.ip,
        userAgent: meta.ua,
        requestId: meta.requestId,
      });

      return this.findById(id);
    } finally {
      await this.redisService.releaseLock(lockKey);
    }
  }

  async sendTest(
    id: string,
    dto: TestCampaignDto,
    admin: AuthenticatedAdmin,
    meta: RequestMeta,
  ) {
    const campaign = await this.prisma.notificationCampaign.findFirst({
      where: { id, deletedAt: null },
      include: { targets: true },
    });
    if (!campaign) {
      throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found.' });
    }

    const installation = await this.prisma.deviceInstallation.findFirst({
      where: {
        id: dto.installationId,
        deletedAt: null,
        status: 'ACTIVE',
        tokenStatus: 'VALID',
      },
      include: { game: true },
    });
    if (!installation) {
      throw new BadRequestException({
        code: 'TEST_INSTALLATION_INELIGIBLE',
        message: 'Selected test installation does not exist or does not have an active valid token.',
      });
    }

    const customData: Record<string, string> = {};
    if (
      campaign.customDataJson &&
      typeof campaign.customDataJson === 'object' &&
      !Array.isArray(campaign.customDataJson)
    ) {
      for (const [k, v] of Object.entries(campaign.customDataJson as Record<string, unknown>)) {
        if (v !== null && v !== undefined) customData[k] = String(v);
      }
    }
    const effectiveType = campaign.notificationType || NotificationType.TEXT;
    const effectiveImageUrl =
      effectiveType === NotificationType.TEXT ? null : campaign.imageUrl || null;
    const effectiveClickUrl =
      effectiveType === NotificationType.IMAGE_URL
        ? campaign.clickUrl || campaign.deepLink || null
        : effectiveType === NotificationType.TEXT
          ? campaign.deepLink || null
          : null;

    customData.campaign_id = campaign.id;
    customData.campaignId = campaign.id;
    customData.game_id = installation.gameId;
    customData.gameId = installation.gameId;
    customData.game_slug = installation.game.slug;
    customData.category = campaign.category;
    customData.notificationType = effectiveType;
    customData.notification_type = effectiveType;
    customData.payload_version = '1';
    customData.schemaVersion = '1';
    customData.is_test = 'true';
    if (effectiveImageUrl) {
      customData.image_url = effectiveImageUrl;
      customData.imageUrl = effectiveImageUrl;
    }
    if (effectiveClickUrl) {
      customData.click_url = effectiveClickUrl;
      customData.clickUrl = effectiveClickUrl;
      customData.deep_link = effectiveClickUrl;
      customData.deepLink = effectiveClickUrl;
    }

    const pushTarget = this.deliveryService.resolveDecryptedPushTarget(installation);
    if (!pushTarget) {
      throw new BadRequestException({
        code: 'TEST_INSTALLATION_IDENTIFIER_MISSING',
        message: 'Selected test installation has no valid encrypted FID or FCM token.',
      });
    }

    const msgPayload = {
      notificationType: effectiveType,
      title: campaign.title,
      body: campaign.body,
      imageUrl: effectiveImageUrl,
      clickUrl: effectiveClickUrl,
      channelId: installation.game.defaultChannelId,
      priority: campaign.priority,
      data: customData,
    };

    const [result] =
      pushTarget.identifierType === 'FID'
        ? await this.firebaseMessaging.sendFidMulticast([pushTarget.identifier], msgPayload)
        : await this.firebaseMessaging.sendMulticast([pushTarget.identifier], msgPayload);

    if (
      result &&
      !result.success &&
      result.failureClass === 'PERMANENT_TOKEN' &&
      result.tokenInvalidationStatus
    ) {
      await this.prisma.deviceInstallation.update({
        where: { id: installation.id },
        data: { tokenStatus: result.tokenInvalidationStatus },
      });
    }

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'CAMPAIGN_TEST_SENT',
      resourceType: 'campaign',
      resourceId: id,
      afterJson: {
        installationId: installation.id,
        gameId: installation.gameId,
        success: Boolean(result?.success),
        errorCode: result?.errorCode ?? null,
      },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return {
      campaignId: id,
      installationId: installation.id,
      gameName: installation.game.name,
      identifierType: pushTarget.identifierType,
      tokenMasked: installation.fcmTokenMasked,
      acceptedByFcm: Boolean(result?.success),
      fcmMessageId: result?.messageId ?? null,
      errorCode: result?.errorCode ?? null,
      errorMessage: result?.errorMessage ?? null,
    };
  }

  async cancel(id: string, admin: AuthenticatedAdmin, meta: RequestMeta) {
    const campaign = await this.prisma.notificationCampaign.findFirst({
      where: { id, deletedAt: null },
      include: { schedule: true },
    });
    if (!campaign) {
      throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found.' });
    }
    if (
      campaign.status === CampaignStatus.COMPLETED ||
      campaign.status === CampaignStatus.FAILED ||
      campaign.status === CampaignStatus.PARTIALLY_FAILED ||
      campaign.status === CampaignStatus.CANCELLED
    ) {
      throw new ConflictException({
        code: 'CAMPAIGN_NOT_CANCELLABLE',
        message: `Campaign in status '${campaign.status}' cannot be cancelled.`,
      });
    }

    if (campaign.schedule?.bullmqJobId) {
      await this.deliveryService.removeScheduledJob(campaign.schedule.bullmqJobId);
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.notificationCampaign.update({
        where: { id },
        data: { status: CampaignStatus.CANCELLED, cancelledAt: now },
      });
      if (campaign.schedule && campaign.schedule.status !== ScheduleStatus.EXECUTED) {
        await tx.scheduledNotification.update({
          where: { id: campaign.schedule.id },
          data: { status: ScheduleStatus.CANCELLED, cancelledAt: now },
        });
      }
      await tx.notificationDelivery.updateMany({
        where: { campaignId: id, status: DeliveryStatus.QUEUED },
        data: { status: DeliveryStatus.CANCELLED },
      });
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'CAMPAIGN_CANCELLED',
      resourceType: 'campaign',
      resourceId: id,
      beforeJson: { status: campaign.status },
      afterJson: { status: CampaignStatus.CANCELLED },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return this.findById(id);
  }

  async retry(id: string, admin: AuthenticatedAdmin, meta: RequestMeta) {
    const campaign = await this.prisma.notificationCampaign.findFirst({
      where: { id, deletedAt: null },
    });
    if (!campaign) {
      throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found.' });
    }
    if (
      campaign.status !== CampaignStatus.PARTIALLY_FAILED &&
      campaign.status !== CampaignStatus.FAILED
    ) {
      throw new ConflictException({
        code: 'CAMPAIGN_NOT_RETRYABLE',
        message: 'Only Failed or Partially Failed campaigns can retry eligible deliveries.',
      });
    }

    let result: {
      retriedCount: number;
      skippedPermanentOrIneligible: number;
      campaignStatus: CampaignStatus;
    };
    try {
      result = await this.deliveryService.retryFailedDeliveries(id);
    } catch (err) {
      if (err instanceof Error && err.message === 'RETRY_ALREADY_IN_PROGRESS') {
        throw new ConflictException({
          code: 'RETRY_IN_PROGRESS',
          message: 'A retry run for this campaign is already in progress.',
        });
      }
      throw err;
    }

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'CAMPAIGN_RETRIED',
      resourceType: 'campaign',
      resourceId: id,
      afterJson: result,
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return {
      ...result,
      campaign: await this.findById(id),
    };
  }

  async runHygieneSweep(admin: AuthenticatedAdmin, meta: RequestMeta) {
    const result = await this.deliveryService.sweepStaleInstallations();
    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'SUBSCRIPTION_HYGIENE_SWEEP',
      resourceType: 'device_installation',
      resourceId: 'global-hygiene-sweep',
      afterJson: result,
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });
    return result;
  }
}
