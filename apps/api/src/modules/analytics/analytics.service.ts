import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AppPlatform,
  AttestationStatus,
  CampaignStatus,
  DeliveryStatus,
  InstallationStatus,
  NotificationEventType,
  NotificationType,
  PermissionStatus,
  Prisma,
  StoreDownloadSource,
  TokenStatus,
} from '@prisma/client';
import { ADMIN_DEFAULT_TIMEZONE } from '@ess-push/shared';
import { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RealtimeAnalyticsService } from '../../common/realtime/realtime-analytics.service';
import { AuditService } from '../audit/audit.service';
import { TargetingService } from '../targeting/targeting.service';
import { ImportStoreDownloadsDto } from './analytics.dto';

export interface DateRangeFilter {
  preset?: string;
  from?: string;
  to?: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const ACTIVE_DEVICE_WINDOW_DAYS = 30;

export const HONEST_METRIC_DEFINITIONS = {
  totalDownloads:
    'Store-reported downloads imported or synced from Google Play Console / Apple App Store Connect (shown as — when not yet connected/imported).',
  totalRegistered:
    'Unique per-game app installations registered with the central ESS notification backend.',
  activeDevices: `Active installations with confirmed app activity in the last ${ACTIVE_DEVICE_WINDOW_DAYS} days.`,
  permissionAllowed: 'Registered installations that explicitly granted OS notification permission.',
  permissionProvisional: 'iOS installations authorized for quiet provisional notifications.',
  permissionDenied: 'Registered installations that denied OS notification permission.',
  eligibleDevices:
    'Active installations with a valid token/FID, non-denied permission, and targeting enabled on their game.',
  messagesSubmitted: 'Total individual token, FID, or topic send attempts submitted to FCM.',
  fcmAccepted:
    'Messages accepted by FCM HTTP v1 API (does NOT guarantee handset delivery or display).',
  failedSends: 'Combined permanent and transient FCM rejections.',
  deliveryTelemetryReceived: 'Confirmed device receipts reported back by the game app.',
  notificationsDisplayed: 'Confirmed notification displays reported back by the game app.',
  notificationsOpened: 'Confirmed notification taps/opens reported back by the game app.',
  notificationsClicked:
    'Combined confirmed notification opens and action-button clicks reported by the game app.',
  fcmAcceptanceRatePct: '(fcmAccepted / messagesSubmitted) * 100',
  openRateVsFcmAcceptedPct: '(notificationsOpened / fcmAccepted) * 100',
  openRateVsDisplayedPct: '(notificationsOpened / notificationsDisplayed) * 100',
  clickRateVsAcceptedPct: '(notificationsClicked / fcmAccepted) * 100',
  clickRateVsDisplayedPct: '(notificationsClicked / notificationsDisplayed) * 100',
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return round2((numerator / denominator) * 100);
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertOptionalUuid(value?: string, fieldName = 'gameId'): string | undefined {
  if (!value || !value.trim()) return undefined;
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new BadRequestException({
      code: 'INVALID_UUID_FILTER',
      message: `Query parameter '${fieldName}' must be a valid UUID.`,
    });
  }
  return trimmed;
}

function assertOptionalPlatform(value?: string): AppPlatform | undefined {
  if (!value || !value.trim()) return undefined;
  const upper = value.trim().toUpperCase();
  if (upper === 'ANDROID') return AppPlatform.ANDROID;
  if (upper === 'IOS') return AppPlatform.IOS;
  throw new BadRequestException({
    code: 'INVALID_PLATFORM_FILTER',
    message: "Query parameter 'platform' must be ANDROID or IOS.",
  });
}

function toIstDateString(d: Date): string {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateOnlyUtc(dateStr: string): Date {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) {
    throw new BadRequestException({
      code: 'INVALID_REPORT_DATE',
      message: `Invalid calendar date '${dateStr}'. Expected YYYY-MM-DD.`,
    });
  }
  return d;
}

const HISTORY_SORT_FIELDS = new Set([
  'createdAt',
  'submittedAt',
  'name',
  'status',
  'estimatedTargetCount',
  'fcmAcceptedCount',
  'failedCount',
]);

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Prevent CSV / spreadsheet formula injection (OWASP)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeAnalytics: RealtimeAnalyticsService,
    private readonly targetingService: TargetingService,
  ) {}

  resolveDateRange(filter: DateRangeFilter): { from: Date; to: Date; preset: string } {
    const now = new Date();
    const preset = (filter.preset || '30d').toLowerCase();

    const istNowMs = now.getTime() + IST_OFFSET_MS;
    const istDate = new Date(istNowMs);
    const startOfIstTodayUtc = new Date(
      Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate()) -
        IST_OFFSET_MS,
    );

    if (preset === 'all') {
      return { from: new Date('2020-01-01T00:00:00.000Z'), to: now, preset: 'all' };
    }
    if (preset === 'today') {
      return { from: startOfIstTodayUtc, to: now, preset };
    }
    if (preset === 'yesterday') {
      const start = new Date(startOfIstTodayUtc.getTime() - 86_400_000);
      const end = new Date(startOfIstTodayUtc.getTime() - 1);
      return { from: start, to: end, preset };
    }
    if (preset === '7d') {
      const start = new Date(startOfIstTodayUtc.getTime() - 6 * 86_400_000);
      return { from: start, to: now, preset };
    }
    if (preset === '30d') {
      const start = new Date(startOfIstTodayUtc.getTime() - 29 * 86_400_000);
      return { from: start, to: now, preset };
    }
    if (preset === '90d') {
      const start = new Date(startOfIstTodayUtc.getTime() - 89 * 86_400_000);
      return { from: start, to: now, preset };
    }
    if (preset === 'custom') {
      if (!filter.from || !filter.to) {
        throw new BadRequestException({
          code: 'CUSTOM_DATE_REQUIRED',
          message: 'Custom date range requires both from and to dates.',
        });
      }
      const fromStr = filter.from.trim();
      const toStr = filter.to.trim();
      const from = /^\d{4}-\d{2}-\d{2}$/.test(fromStr)
        ? new Date(`${fromStr}T00:00:00.000+05:30`)
        : new Date(fromStr);
      const to = /^\d{4}-\d{2}-\d{2}$/.test(toStr)
        ? new Date(`${toStr}T23:59:59.999+05:30`)
        : new Date(toStr);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
        throw new BadRequestException({
          code: 'INVALID_DATE_RANGE',
          message: 'Invalid from/to date range.',
        });
      }
      if (to.getTime() - from.getTime() > 366 * 86_400_000) {
        throw new BadRequestException({
          code: 'DATE_RANGE_TOO_WIDE',
          message: 'Date range cannot exceed 366 days.',
        });
      }
      return { from, to, preset: 'custom' };
    }

    return { from: new Date(startOfIstTodayUtc.getTime() - 29 * 86_400_000), to: now, preset: '30d' };
  }

  async getOverview(filter: DateRangeFilter) {
    const range = this.resolveDateRange(filter);

    const [
      totalGames,
      activeGames,
      targetingEnabledGames,
      totalInstallations,
      activeInstallations,
      newInstallationsInRange,
      totalCampaigns,
      scheduledCampaigns,
      deliveryAggRows,
      eventGroups,
      recentCampaigns,
      dailySeries,
    ] = await Promise.all([
      this.prisma.game.count({ where: { deletedAt: null } }),
      this.prisma.game.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
      this.prisma.game.count({ where: { deletedAt: null, targetingEnabled: true } }),
      this.prisma.deviceInstallation.count({ where: { deletedAt: null } }),
      this.prisma.deviceInstallation.count({
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          tokenStatus: 'VALID',
          permissionStatus: { not: PermissionStatus.DENIED },
          game: { targetingEnabled: true, deletedAt: null },
        },
      }),
      this.prisma.deviceInstallation.count({
        where: {
          deletedAt: null,
          createdAt: { gte: range.from, lte: range.to },
        },
      }),
      this.prisma.notificationCampaign.count({
        where: { deletedAt: null, createdAt: { gte: range.from, lte: range.to } },
      }),
      this.prisma.scheduledNotification.count({
        where: { status: 'SCHEDULED' },
      }),
      this.prisma.$queryRaw<
        Array<{
          submitted: bigint;
          fcm_accepted: bigint;
          failed_permanent: bigint;
          failed_transient: bigint;
        }>
      >(Prisma.sql`
        SELECT
          COUNT(*) FILTER (WHERE d.status NOT IN ('QUEUED', 'CANCELLED')) AS submitted,
          COUNT(*) FILTER (WHERE d.status = 'FCM_ACCEPTED') AS fcm_accepted,
          COUNT(*) FILTER (WHERE d.status = 'FAILED_PERMANENT') AS failed_permanent,
          COUNT(*) FILTER (WHERE d.status = 'FAILED_TRANSIENT') AS failed_transient
        FROM notification_deliveries d
        WHERE d.created_at >= ${range.from}
          AND d.created_at <= ${range.to}
          AND NOT EXISTS (
            SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
          )
      `),
      this.prisma.notificationEvent.groupBy({
        by: ['eventType'],
        where: { occurredAtUtc: { gte: range.from, lte: range.to } },
        _count: { _all: true },
      }),
      this.prisma.notificationCampaign.findMany({
        where: { deletedAt: null, createdAt: { gte: range.from, lte: range.to } },
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: {
          targets: {
            include: { game: { select: { id: true, name: true, slug: true } } },
          },
          schedule: { select: { scheduledForUtc: true, displayTimezone: true, status: true } },
        },
      }),
      this.getDailySeries(range.from, range.to),
    ]);

    const delRow = deliveryAggRows[0];
    const messagesSubmitted = delRow ? Number(delRow.submitted) : 0;
    const fcmAccepted = delRow ? Number(delRow.fcm_accepted) : 0;
    const failedPermanent = delRow ? Number(delRow.failed_permanent) : 0;
    const failedTransient = delRow ? Number(delRow.failed_transient) : 0;
    const failedSends = failedPermanent + failedTransient;

    let deliveryTelemetryReceived = 0;
    let notificationsDisplayed = 0;
    let notificationsOpened = 0;
    let notificationActionsClicked = 0;
    for (const row of eventGroups) {
      if (row.eventType === 'notification_received') deliveryTelemetryReceived = row._count._all;
      if (row.eventType === 'notification_displayed') notificationsDisplayed = row._count._all;
      if (row.eventType === 'notification_opened') notificationsOpened = row._count._all;
      if (row.eventType === 'notification_action_clicked')
        notificationActionsClicked = row._count._all;
    }

    return {
      range: {
        preset: range.preset,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        fromDate: toIstDateString(range.from),
        toDate: toIstDateString(range.to),
        displayTimezone: ADMIN_DEFAULT_TIMEZONE,
      },
      summary: {
        totalGames,
        activeGames,
        targetingEnabledGames,
        totalInstallations,
        activeInstallations,
        newInstallationsInRange,
        totalCampaigns,
        scheduledCampaigns,
        messagesSubmitted,
        fcmAccepted,
        failedSends,
        failedPermanent,
        failedTransient,
        deliveryTelemetryReceived,
        notificationsDisplayed,
        notificationsOpened,
        notificationActionsClicked,
      },
      rates: {
        fcmAcceptanceRatePct: pct(fcmAccepted, messagesSubmitted),
        openRateVsFcmAcceptedPct: pct(notificationsOpened, fcmAccepted),
        openRateVsDisplayedPct: pct(notificationsOpened, notificationsDisplayed),
      },
      metricDefinitions: HONEST_METRIC_DEFINITIONS,
      dailySeries,
      recentCampaigns,
    };
  }

  /**
   * Complete Publisher Funnel Analytics:
   * Store Downloads → Registered Devices → Notification Permission → Eligible Devices →
   * Notifications Submitted → Accepted by Firebase → Received → Displayed → Clicked/Opened.
   * Never conflates separate funnel stages or fabricates missing store download figures.
   */
  async getPublisherAnalytics(filter: DateRangeFilter & { gameId?: string; platform?: string }) {
    const range = this.resolveDateRange(filter);
    const validGameId = assertOptionalUuid(filter.gameId, 'gameId');
    const validPlatform = assertOptionalPlatform(filter.platform);

    const fromDateStr = toIstDateString(range.from);
    const toDateStr = toIstDateString(range.to);
    const fromDateOnly = parseDateOnlyUtc(fromDateStr);
    const toDateOnly = parseDateOnlyUtc(toDateStr);
    const nowMs = Date.now();
    const cutoff24h = new Date(nowMs - 24 * 60 * 60 * 1000);
    const cutoff7d = new Date(nowMs - 7 * 86_400_000);
    const cutoff30d = new Date(nowMs - ACTIVE_DEVICE_WINDOW_DAYS * 86_400_000);

    const instScopeWhere: Prisma.DeviceInstallationWhereInput = {
      deletedAt: null,
      ...(validGameId ? { gameId: validGameId } : {}),
      ...(validPlatform ? { platform: validPlatform } : {}),
    };

    const eventScopeWhere: Prisma.NotificationEventWhereInput = {
      occurredAtUtc: { gte: range.from, lte: range.to },
      ...(validGameId ? { gameId: validGameId } : {}),
      ...(validPlatform ? { installation: { platform: validPlatform } } : {}),
    };

    const storeScopeWhere: Prisma.GameStoreDownloadWhereInput = {
      ...(validGameId ? { gameId: validGameId } : {}),
      ...(validPlatform ? { platform: validPlatform } : {}),
    };

    const storeWhere: Prisma.GameStoreDownloadWhereInput = {
      reportDate: { gte: fromDateOnly, lte: toDateOnly },
      ...storeScopeWhere,
    };

    const gameSqlFilter = validGameId ? Prisma.sql`AND i.game_id = ${validGameId}::uuid` : Prisma.empty;
    const platSqlFilter = validPlatform
      ? Prisma.sql`AND i.platform = ${validPlatform}::"AppPlatform"`
      : Prisma.empty;
    const delGameSqlFilter = validGameId ? Prisma.sql`AND d.game_id = ${validGameId}::uuid` : Prisma.empty;
    const evtGameSqlFilter = validGameId ? Prisma.sql`AND e.game_id = ${validGameId}::uuid` : Prisma.empty;

    const [
      games,
      eligibilityReport,
      verifiedActiveRows,
      registeredInRangeGroups,
      storeGroups,
      storeLatest,
      storeAllTimeBounds,
      campaignReconciliation,
      deliveryByGameRows,
      retryAttemptRows,
      eventByGameRows,
      uniqueGlobalEventRows,
      recentClicksRaw,
      dailySeries,
      errorBreakdownRows,
    ] = await Promise.all([
      this.prisma.game.findMany({
        where: { deletedAt: null, ...(validGameId ? { id: validGameId } : {}) },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          slug: true,
          name: true,
          packageId: true,
          status: true,
          targetingEnabled: true,
          currentVersion: true,
          lastActivityAt: true,
        },
      }),
      // SINGLE CENTRALIZED ELIGIBILITY SERVICE shared across /analytics, /send, /devices, /history
      this.targetingService.getAudienceEligibilityBreakdown({
        gameIds: validGameId ? [validGameId] : undefined,
        platform: validPlatform,
      }),
      // Verified active players across ALL installations (never restricted to valid tokens or notification-enabled devices!)
      this.prisma.$queryRaw<
        Array<{
          game_id: string;
          active_24h: bigint;
          active_7d: bigint;
          active_30d: bigint;
          active_in_range: bigint;
        }>
      >(Prisma.sql`
        SELECT
          i.game_id::text AS game_id,
          COUNT(*) FILTER (
            WHERE (i.last_heartbeat_at >= ${cutoff24h})
               OR (i.last_activity_at >= ${cutoff24h} AND i.last_activity_at > i.created_at + interval '1 minute')
          ) AS active_24h,
          COUNT(*) FILTER (
            WHERE (i.last_heartbeat_at >= ${cutoff7d})
               OR (i.last_activity_at >= ${cutoff7d} AND i.last_activity_at > i.created_at + interval '1 minute')
          ) AS active_7d,
          COUNT(*) FILTER (
            WHERE (i.last_heartbeat_at >= ${cutoff30d})
               OR (i.last_activity_at >= ${cutoff30d} AND i.last_activity_at > i.created_at + interval '1 minute')
          ) AS active_30d,
          COUNT(*) FILTER (
            WHERE (i.last_heartbeat_at >= ${range.from} AND i.last_heartbeat_at <= ${range.to})
               OR (i.last_activity_at >= ${range.from} AND i.last_activity_at <= ${range.to} AND i.last_activity_at > i.created_at + interval '1 minute')
          ) AS active_in_range
        FROM device_installations i
        WHERE i.deleted_at IS NULL
          ${gameSqlFilter}
          ${platSqlFilter}
        GROUP BY i.game_id
      `),
      this.prisma.deviceInstallation.groupBy({
        by: ['gameId'],
        where: {
          ...instScopeWhere,
          createdAt: { gte: range.from, lte: range.to },
        },
        _count: { _all: true },
      }),
      this.prisma.gameStoreDownload.groupBy({
        by: ['gameId', 'platform', 'source'],
        where: storeWhere,
        _sum: { downloads: true },
        _count: { _all: true },
      }),
      this.prisma.gameStoreDownload.findFirst({
        where: storeScopeWhere,
        orderBy: { updatedAt: 'desc' },
        select: { updatedAt: true },
      }),
      this.prisma.gameStoreDownload.aggregate({
        where: storeScopeWhere,
        _min: { reportDate: true },
        _max: { reportDate: true },
        _sum: { downloads: true },
        _count: { _all: true },
      }),
      // Executed campaign & game-scoped target snapshot reconciliation (strictly excludes DRAFT/SCHEDULED/CANCELLED from sent metrics!)
      validPlatform
        ? this.prisma.$queryRaw<Array<{ executed_campaigns: bigint }>>(Prisma.sql`
            SELECT COUNT(DISTINCT d.campaign_id) AS executed_campaigns
            FROM notification_deliveries d
            INNER JOIN notification_campaigns c ON c.id = d.campaign_id AND c.deleted_at IS NULL
            INNER JOIN device_installations i ON i.id = d.installation_id
            WHERE d.created_at >= ${range.from}
              AND d.created_at <= ${range.to}
              AND c.status NOT IN ('DRAFT', 'SCHEDULED', 'CANCELLED')
              AND NOT EXISTS (
                SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
              )
              ${delGameSqlFilter}
              ${platSqlFilter}
          `).then((rows) => ({
            executedCampaigns: Number(rows[0]?.executed_campaigns ?? 0),
            draftOrScheduledCampaigns: 0,
            snapshotTargeted: null as number | null,
          }))
        : this.prisma.$queryRaw<
            Array<{
              executed_campaigns: bigint;
              draft_or_scheduled: bigint;
              snapshot_targeted: bigint;
            }>
          >(Prisma.sql`
            SELECT
              COUNT(DISTINCT c.id) FILTER (WHERE c.status NOT IN ('DRAFT', 'SCHEDULED', 'CANCELLED')) AS executed_campaigns,
              COUNT(DISTINCT c.id) FILTER (WHERE c.status IN ('DRAFT', 'SCHEDULED')) AS draft_or_scheduled,
              COALESCE(
                SUM(nt.estimated_installations) FILTER (WHERE c.status NOT IN ('DRAFT', 'SCHEDULED', 'CANCELLED')),
                0
              ) AS snapshot_targeted
            FROM notification_campaigns c
            INNER JOIN notification_targets nt ON nt.campaign_id = c.id
            WHERE c.deleted_at IS NULL
              AND c.created_at >= ${range.from}
              AND c.created_at <= ${range.to}
              ${validGameId ? Prisma.sql`AND nt.game_id = ${validGameId}::uuid` : Prisma.empty}
          `).then((rows) => ({
            executedCampaigns: Number(rows[0]?.executed_campaigns ?? 0),
            draftOrScheduledCampaigns: Number(rows[0]?.draft_or_scheduled ?? 0),
            snapshotTargeted: Number(rows[0]?.snapshot_targeted ?? 0),
          })),
      // Mutually exclusive latest (non-superseded) recipient outcomes per game (excludes retry chains from unique recipient counts!)
      this.prisma.$queryRaw<
        Array<{
          game_id: string;
          submitted: bigint;
          fcm_accepted: bigint;
          failed_permanent: bigint;
          failed_transient: bigint;
          pending_queued: bigint;
          processing_submitted: bigint;
          skipped_preflight: bigint;
          cancelled_other: bigint;
        }>
      >(Prisma.sql`
        SELECT
          d.game_id::text AS game_id,
          COUNT(*) FILTER (WHERE d.status NOT IN ('QUEUED', 'CANCELLED')) AS submitted,
          COUNT(*) FILTER (WHERE d.status = 'FCM_ACCEPTED') AS fcm_accepted,
          COUNT(*) FILTER (WHERE d.status = 'FAILED_PERMANENT') AS failed_permanent,
          COUNT(*) FILTER (WHERE d.status = 'FAILED_TRANSIENT') AS failed_transient,
          COUNT(*) FILTER (WHERE d.status = 'QUEUED') AS pending_queued,
          COUNT(*) FILTER (WHERE d.status = 'SUBMITTED') AS processing_submitted,
          COUNT(*) FILTER (WHERE d.status = 'CANCELLED' AND d.error_code LIKE 'PREFLIGHT_PRUNED%') AS skipped_preflight,
          COUNT(*) FILTER (WHERE d.status = 'CANCELLED' AND (d.error_code IS NULL OR d.error_code NOT LIKE 'PREFLIGHT_PRUNED%')) AS cancelled_other
        FROM notification_deliveries d
        LEFT JOIN device_installations i ON i.id = d.installation_id
        WHERE d.created_at >= ${range.from}
          AND d.created_at <= ${range.to}
          AND NOT EXISTS (
            SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
          )
          ${delGameSqlFilter}
          ${platSqlFilter}
        GROUP BY d.game_id
      `),
      // Separate retry attempts count (never mixed with or subtracted from unique campaign recipients)
      this.prisma.$queryRaw<Array<{ retry_attempts: bigint }>>(Prisma.sql`
        SELECT COUNT(*) AS retry_attempts
        FROM notification_deliveries d
        LEFT JOIN device_installations i ON i.id = d.installation_id
        WHERE d.created_at >= ${range.from}
          AND d.created_at <= ${range.to}
          AND d.retry_of_delivery_id IS NOT NULL
          ${delGameSqlFilter}
          ${platSqlFilter}
      `),
      // Deduplicated recipient-level events per game
      this.prisma.$queryRaw<
        Array<{
          game_id: string;
          confirmed_delivered: bigint;
          received: bigint;
          displayed: bigint;
          opened: bigint;
          action_clicked: bigint;
          unique_clicks: bigint;
          total_clicks: bigint;
        }>
      >(Prisma.sql`
        SELECT
          e.game_id::text AS game_id,
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type IN ('notification_received', 'notification_displayed', 'notification_opened', 'notification_action_clicked')
          ) AS confirmed_delivered,
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type = 'notification_received'
          ) AS received,
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type = 'notification_displayed'
          ) AS displayed,
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type = 'notification_opened'
          ) AS opened,
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type = 'notification_action_clicked'
          ) AS action_clicked,
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type IN ('notification_opened', 'notification_action_clicked')
          ) AS unique_clicks,
          COUNT(*) FILTER (
            WHERE e.event_type IN ('notification_opened', 'notification_action_clicked')
          ) AS total_clicks
        FROM notification_events e
        INNER JOIN device_installations i ON i.id = e.installation_id
        WHERE e.occurred_at_utc >= ${range.from}
          AND e.occurred_at_utc <= ${range.to}
          ${evtGameSqlFilter}
          ${platSqlFilter}
        GROUP BY e.game_id
      `),
      this.prisma.$queryRaw<
        Array<{
          confirmed_delivered: bigint;
          impressions: bigint;
          unique_clicks: bigint;
          total_clicks: bigint;
        }>
      >(Prisma.sql`
        SELECT
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type IN ('notification_received', 'notification_displayed', 'notification_opened', 'notification_action_clicked')
          ) AS confirmed_delivered,
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type = 'notification_displayed'
          ) AS impressions,
          COUNT(DISTINCT (e.campaign_id, e.installation_id)) FILTER (
            WHERE e.event_type IN ('notification_opened', 'notification_action_clicked')
          ) AS unique_clicks,
          COUNT(*) FILTER (
            WHERE e.event_type IN ('notification_opened', 'notification_action_clicked')
          ) AS total_clicks
        FROM notification_events e
        INNER JOIN device_installations i ON i.id = e.installation_id
        WHERE e.occurred_at_utc >= ${range.from}
          AND e.occurred_at_utc <= ${range.to}
          ${evtGameSqlFilter}
          ${platSqlFilter}
      `),
      this.prisma.notificationEvent.findMany({
        where: {
          ...eventScopeWhere,
          eventType: {
            in: [
              NotificationEventType.notification_opened,
              NotificationEventType.notification_action_clicked,
            ],
          },
        },
        orderBy: { occurredAtUtc: 'desc' },
        take: 15,
        select: {
          id: true,
          campaignId: true,
          gameId: true,
          installationId: true,
          eventType: true,
          occurredAtUtc: true,
          metadataJson: true,
          campaign: { select: { id: true, name: true, title: true } },
          game: { select: { id: true, name: true } },
          installation: {
            select: {
              id: true,
              platform: true,
              deviceModel: true,
              fcmTokenMasked: true,
            },
          },
        },
      }),
      this.getDailySeries(range.from, range.to, validGameId, validPlatform),
      this.prisma.$queryRaw<Array<{ error_code: string | null; status: string; cnt: bigint }>>(
        Prisma.sql`
          SELECT d.error_code, d.status::text AS status, COUNT(*) AS cnt
          FROM notification_deliveries d
          LEFT JOIN device_installations i ON i.id = d.installation_id
          WHERE d.created_at >= ${range.from}
            AND d.created_at <= ${range.to}
            AND d.status IN ('FAILED_PERMANENT', 'FAILED_TRANSIENT')
            AND NOT EXISTS (
              SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
            )
            ${delGameSqlFilter}
            ${platSqlFilter}
          GROUP BY d.error_code, d.status
          ORDER BY cnt DESC
          LIMIT 20
        `,
      ),
    ]);

    const active24hByGame = new Map(verifiedActiveRows.map((r) => [r.game_id, Number(r.active_24h)]));
    const active7dByGame = new Map(verifiedActiveRows.map((r) => [r.game_id, Number(r.active_7d)]));
    const active30dByGame = new Map(verifiedActiveRows.map((r) => [r.game_id, Number(r.active_30d)]));
    const activeRangeByGame = new Map(
      verifiedActiveRows.map((r) => [r.game_id, Number(r.active_in_range)]),
    );
    const regRangeByGame = new Map(registeredInRangeGroups.map((r) => [r.gameId, r._count._all]));

    const globalDev = eligibilityReport.global;
    const devByGame = eligibilityReport.byGame;

    // Aggregate store downloads honestly (null when zero store rows exist)
    const storeByGame = new Map<
      string,
      { total: number; android: number | null; ios: number | null; rowCount: number }
    >();
    let totalStoreRows = 0;
    let totalDownloadsSum = 0;
    let androidDownloadsRows = 0;
    let androidDownloadsSum = 0;
    let iosDownloadsRows = 0;
    let iosDownloadsSum = 0;
    const sourcesSet = new Set<string>();

    for (const row of storeGroups) {
      const sum = row._sum.downloads ?? 0;
      const rc = row._count._all;
      totalStoreRows += rc;
      totalDownloadsSum += sum;
      sourcesSet.add(row.source);

      if (row.platform === AppPlatform.ANDROID) {
        androidDownloadsRows += rc;
        androidDownloadsSum += sum;
      } else {
        iosDownloadsRows += rc;
        iosDownloadsSum += sum;
      }

      const gStore = storeByGame.get(row.gameId) ?? {
        total: 0,
        android: null,
        ios: null,
        rowCount: 0,
      };
      gStore.total += sum;
      gStore.rowCount += rc;
      if (row.platform === AppPlatform.ANDROID) {
        gStore.android = (gStore.android ?? 0) + sum;
      } else {
        gStore.ios = (gStore.ios ?? 0) + sum;
      }
      storeByGame.set(row.gameId, gStore);
    }

    // Aggregate mutually-exclusive latest recipient deliveries per game and globally
    const delivByGame = new Map<
      string,
      {
        submitted: number;
        fcmAccepted: number;
        failedPermanent: number;
        failedTransient: number;
        pending: number;
        processing: number;
        skipped: number;
        cancelled: number;
      }
    >();
    let totalSubmitted = 0;
    let totalFcmAccepted = 0;
    let totalFailedPerm = 0;
    let totalFailedTrans = 0;
    let totalPendingQueued = 0;
    let totalProcessing = 0;
    let totalSkipped = 0;
    let totalCancelled = 0;

    for (const row of deliveryByGameRows) {
      const submitted = Number(row.submitted);
      const fcmAccepted = Number(row.fcm_accepted);
      const failedPermanent = Number(row.failed_permanent);
      const failedTransient = Number(row.failed_transient);
      const pending = Number(row.pending_queued);
      const processing = Number(row.processing_submitted);
      const skipped = Number(row.skipped_preflight);
      const cancelled = Number(row.cancelled_other);
      delivByGame.set(row.game_id, {
        submitted,
        fcmAccepted,
        failedPermanent,
        failedTransient,
        pending,
        processing,
        skipped,
        cancelled,
      });
      totalSubmitted += submitted;
      totalFcmAccepted += fcmAccepted;
      totalFailedPerm += failedPermanent;
      totalFailedTrans += failedTransient;
      totalPendingQueued += pending;
      totalProcessing += processing;
      totalSkipped += skipped;
      totalCancelled += cancelled;
    }

    const totalPending = totalPendingQueued + totalProcessing;
    const totalRetryAttempts = Number(retryAttemptRows[0]?.retry_attempts ?? 0);

    const evtByGame = new Map<
      string,
      {
        confirmedDelivered: number;
        received: number;
        displayed: number;
        opened: number;
        actionClicked: number;
        uniqueClicks: number;
        totalClicks: number;
      }
    >();
    let totalReceived = 0;
    let totalDisplayed = 0;
    let totalOpened = 0;
    let totalActionClicked = 0;

    for (const row of eventByGameRows) {
      const confirmedDelivered = Number(row.confirmed_delivered);
      const received = Number(row.received);
      const displayed = Number(row.displayed);
      const opened = Number(row.opened);
      const actionClicked = Number(row.action_clicked);
      const uniqueClicks = Number(row.unique_clicks);
      const totalClicks = Number(row.total_clicks);
      evtByGame.set(row.game_id, {
        confirmedDelivered,
        received,
        displayed,
        opened,
        actionClicked,
        uniqueClicks,
        totalClicks,
      });
      totalReceived += received;
      totalDisplayed += displayed;
      totalOpened += opened;
      totalActionClicked += actionClicked;
    }

    const globalUniqueEvt = uniqueGlobalEventRows[0];
    const confirmedDeliveredCount = globalUniqueEvt
      ? Number(globalUniqueEvt.confirmed_delivered)
      : 0;
    const impressionsCount = globalUniqueEvt ? Number(globalUniqueEvt.impressions) : 0;
    const uniqueClicksCount = globalUniqueEvt ? Number(globalUniqueEvt.unique_clicks) : 0;
    const totalClicksCount = globalUniqueEvt ? Number(globalUniqueEvt.total_clicks) : 0;
    const confirmedDeliveredNotClicked =
      confirmedDeliveredCount > 0
        ? Math.max(0, confirmedDeliveredCount - uniqueClicksCount)
        : null;
    const acceptedNotClicked = Math.max(0, totalFcmAccepted - uniqueClicksCount);
    const totalFailed = totalFailedPerm + totalFailedTrans;

    // Exact mutually-exclusive campaign recipient reconciliation
    const reconciledRecipientTotal =
      totalFcmAccepted +
      totalFailed +
      totalPendingQueued +
      totalProcessing +
      totalSkipped +
      totalCancelled;
    const totalCampaignsInRange = campaignReconciliation.executedCampaigns;
    const draftOrScheduledCampaigns = campaignReconciliation.draftOrScheduledCampaigns;
    const totalTargetedRecipientsInRange =
      campaignReconciliation.snapshotTargeted !== null
        ? Math.max(campaignReconciliation.snapshotTargeted, reconciledRecipientTotal)
        : reconciledRecipientTotal;
    const unreconciledRecipients = Math.max(
      0,
      totalTargetedRecipientsInRange - reconciledRecipientTotal,
    );

    // Honest delivery coverage & standardized CTR reliability gate
    const unconfirmedDeliveries = Math.max(0, totalFcmAccepted - confirmedDeliveredCount);
    const confirmedDeliveryRatePct =
      totalFcmAccepted > 0 && confirmedDeliveredCount > 0
        ? pct(confirmedDeliveredCount, totalFcmAccepted)
        : null;
    const deliveryCoverageReliable =
      confirmedDeliveredCount >= 10 &&
      totalFcmAccepted > 0 &&
      confirmedDeliveredCount / totalFcmAccepted >= 0.1;
    const deliveryTelemetryNote =
      totalFcmAccepted > 0 && !deliveryCoverageReliable
        ? `${unconfirmedDeliveries.toLocaleString('en-US')} of ${totalFcmAccepted.toLocaleString('en-US')} accepted sends have no device delivery receipt yet. Android & iOS display notifications do not report background/terminated receipts on older SDK builds — unconfirmed does not mean failed.`
        : null;

    const totalClicked = uniqueClicksCount;
    const totalActivePlayers24h = verifiedActiveRows.reduce(
      (acc, r) => acc + Number(r.active_24h),
      0,
    );
    const totalActivePlayers7d = verifiedActiveRows.reduce(
      (acc, r) => acc + Number(r.active_7d),
      0,
    );
    const totalActiveDevices30d = verifiedActiveRows.reduce(
      (acc, r) => acc + Number(r.active_30d),
      0,
    );
    const totalRegisteredInRange = registeredInRangeGroups.reduce((acc, r) => acc + r._count._all, 0);
    const totalActiveInRange = verifiedActiveRows.reduce(
      (acc, r) => acc + Number(r.active_in_range),
      0,
    );

    const hasAnyStoreData = (storeAllTimeBounds._count._all ?? 0) > 0;
    const earliestAvailableDate = storeAllTimeBounds._min.reportDate
      ? storeAllTimeBounds._min.reportDate.toISOString().slice(0, 10)
      : null;
    const latestAvailableDate = storeAllTimeBounds._max.reportDate
      ? storeAllTimeBounds._max.reportDate.toISOString().slice(0, 10)
      : null;
    const allTimeSyncedDownloads = storeAllTimeBounds._sum.downloads ?? 0;

    let latestAvailableDayDownloads: number | null = null;
    if (storeAllTimeBounds._max.reportDate) {
      const latestDayAgg = await this.prisma.gameStoreDownload.aggregate({
        where: {
          ...storeScopeWhere,
          reportDate: storeAllTimeBounds._max.reportDate,
        },
        _sum: { downloads: true },
      });
      latestAvailableDayDownloads = latestDayAgg._sum.downloads ?? 0;
    }

    const hasStoreData = totalStoreRows > 0;
    let rangeStatus: 'AVAILABLE' | 'PENDING_STORE_REPORT' | 'NO_DATA_IN_RANGE' | 'NOT_CONNECTED';
    let totalDownloads: number | null;

    if (!hasAnyStoreData) {
      rangeStatus = 'NOT_CONNECTED';
      totalDownloads = null;
    } else if (hasStoreData) {
      rangeStatus = 'AVAILABLE';
      totalDownloads = totalDownloadsSum;
    } else if (latestAvailableDate && fromDateStr > latestAvailableDate) {
      rangeStatus = 'PENDING_STORE_REPORT';
      totalDownloads = null;
    } else {
      rangeStatus = 'NO_DATA_IN_RANGE';
      totalDownloads = 0;
    }

    const perGame = games.map((g) => {
      const dev = devByGame.get(g.id) ?? {
        totalRegistered: 0,
        androidRegistered: 0,
        iosRegistered: 0,
        eligibleDevices: 0,
        androidEligible: 0,
        iosEligible: 0,
        ineligibleDevices: 0,
        permissions: { granted: 0, provisional: 0, denied: 0, notDetermined: 0, unknown: 0 },
        tokens: { valid: 0, stale: 0, invalid: 0, unregistered: 0 },
        statuses: { active: 0, disabled: 0, revoked: 0 },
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
      const st = storeByGame.get(g.id);
      const dlv = delivByGame.get(g.id) ?? {
        submitted: 0,
        fcmAccepted: 0,
        failedPermanent: 0,
        failedTransient: 0,
        pending: 0,
        processing: 0,
        skipped: 0,
        cancelled: 0,
      };
      const evt = evtByGame.get(g.id) ?? {
        confirmedDelivered: 0,
        received: 0,
        displayed: 0,
        opened: 0,
        actionClicked: 0,
        uniqueClicks: 0,
        totalClicks: 0,
      };
      const gFailed = dlv.failedPermanent + dlv.failedTransient;
      const gClicked = evt.uniqueClicks;
      const gDownloads = st && st.rowCount > 0 ? st.total : null;
      const gDeliveryReliable =
        evt.confirmedDelivered >= 10 &&
        dlv.fcmAccepted > 0 &&
        evt.confirmedDelivered / dlv.fcmAccepted >= 0.1;

      return {
        id: g.id,
        slug: g.slug,
        name: g.name,
        packageId: g.packageId,
        status: g.status,
        targetingEnabled: g.targetingEnabled,
        currentVersion: g.currentVersion,
        lastActivityAt: g.lastActivityAt,
        storeDownloads: gDownloads,
        androidDownloads: st?.android ?? null,
        iosDownloads: st?.ios ?? null,
        totalRegistered: dev.totalRegistered,
        uninstalledDevices: null, // Store-confirmed uninstalls unavailable; never conflate unregistered tokens with uninstalls
        unregisteredTokens: dev.tokens.unregistered,
        ineligibleDevices: dev.ineligibleDevices,
        registeredInRange: regRangeByGame.get(g.id) ?? 0,
        activeDevices: active30dByGame.get(g.id) ?? 0,
        activePlayers24h: active24hByGame.get(g.id) ?? 0,
        activePlayers7d: active7dByGame.get(g.id) ?? 0,
        activeInRange: activeRangeByGame.get(g.id) ?? 0,
        eligibleDevices: dev.eligibleDevices,
        androidRegistered: dev.androidRegistered,
        iosRegistered: dev.iosRegistered,
        permissions: dev.permissions,
        messagesSubmitted: dlv.submitted,
        fcmAccepted: dlv.fcmAccepted,
        confirmedDelivered: evt.confirmedDelivered > 0 ? evt.confirmedDelivered : null,
        failedSends: gFailed,
        failedPermanent: dlv.failedPermanent,
        failedTransient: dlv.failedTransient,
        received: evt.received,
        displayed: evt.displayed,
        opened: evt.opened,
        actionClicked: evt.actionClicked,
        clicked: gClicked,
        totalClicks: evt.totalClicks,
        rates: {
          allowedRatePct: pct(dev.permissions.granted, dev.totalRegistered),
          fcmAcceptanceRatePct: pct(dlv.fcmAccepted, dlv.submitted),
          clickRateVsConfirmedDeliveredPct: gDeliveryReliable
            ? pct(gClicked, evt.confirmedDelivered)
            : null,
          clickRateVsAcceptedPct: pct(gClicked, dlv.fcmAccepted),
          clickRateVsDisplayedPct: pct(gClicked, evt.displayed),
        },
      };
    });

    const recentClicks = recentClicksRaw.map((row) => {
      const meta =
        row.metadataJson && typeof row.metadataJson === 'object' && !Array.isArray(row.metadataJson)
          ? (row.metadataJson as Record<string, unknown>)
          : {};
      return {
        id: row.id,
        campaignId: row.campaignId,
        campaignName: row.campaign.name,
        notificationTitle: row.campaign.title,
        gameId: row.gameId,
        gameName: row.game.name,
        installationId: row.installationId,
        platform: row.installation.platform,
        deviceModel: row.installation.deviceModel,
        fcmTokenMasked: row.installation.fcmTokenMasked,
        notificationId:
          typeof meta.notificationId === 'string'
            ? meta.notificationId
            : typeof meta.fcmMessageId === 'string'
              ? meta.fcmMessageId
              : null,
        eventType: row.eventType,
        occurredAtUtc: row.occurredAtUtc.toISOString(),
      };
    });

    return {
      range: {
        preset: range.preset,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        displayTimezone: ADMIN_DEFAULT_TIMEZONE,
      },
      filters: {
        gameId: validGameId ?? null,
        platform: validPlatform ?? null,
      },
      storeDownloads: {
        hasStoreData,
        hasAnyStoreData,
        rangeStatus,
        totalDownloads,
        androidDownloads: androidDownloadsRows > 0 ? androidDownloadsSum : null,
        iosDownloads: iosDownloadsRows > 0 ? iosDownloadsSum : null,
        fromDate: fromDateStr,
        toDate: toDateStr,
        earliestAvailableDate,
        latestAvailableDate,
        latestAvailableDayDownloads,
        allTimeSyncedDownloads,
        lastUpdatedAt: storeLatest?.updatedAt.toISOString() ?? null,
        sources: Array.from(sourcesSet),
      },
      devices: {
        totalRegistered: globalDev.totalRegistered,
        confirmedUninstalls: null, // Store-confirmed uninstall tracking unavailable; never equate unregistered tokens with uninstalls
        uninstalledDevices: null,
        registeredInRange: totalRegisteredInRange,
        activeDevices: totalActiveDevices30d,
        activePlayers24h: totalActivePlayers24h,
        activePlayers7d: totalActivePlayers7d,
        activePlayers30d: totalActiveDevices30d,
        activeInRange: totalActiveInRange,
        eligibleDevices: globalDev.eligibleDevices,
        ineligibleDevices: globalDev.ineligibleDevices,
        androidRegistered: globalDev.androidRegistered,
        iosRegistered: globalDev.iosRegistered,
        androidEligible: globalDev.androidEligible,
        iosEligible: globalDev.iosEligible,
        permissions: {
          ...globalDev.permissions,
          optInRatePct: pct(globalDev.permissions.granted, globalDev.totalRegistered),
          deniedRatePct: pct(globalDev.permissions.denied, globalDev.totalRegistered),
        },
        tokenHealth: globalDev.tokens,
        statusBreakdown: globalDev.statuses,
        exclusionBreakdown: globalDev.exclusionBreakdown,
      },
      notifications: {
        totalCampaigns: totalCampaignsInRange,
        draftOrScheduledCampaigns,
        targetedRecipients: totalTargetedRecipientsInRange,
        submitted: totalSubmitted,
        fcmAccepted: totalFcmAccepted,
        confirmedDelivered: confirmedDeliveredCount > 0 ? confirmedDeliveredCount : null,
        confirmedDeliveredRaw: confirmedDeliveredCount,
        unconfirmedDeliveries,
        deliveryCoverageReliable,
        deliveryTelemetryNote,
        impressions: impressionsCount > 0 ? impressionsCount : null,
        pending: totalPending,
        processing: totalProcessing,
        skipped: totalSkipped,
        cancelled: totalCancelled,
        retryAttempts: totalRetryAttempts,
        unreconciledRecipients,
        failed: totalFailed,
        failedPermanent: totalFailedPerm,
        failedTransient: totalFailedTrans,
        received: totalReceived,
        displayed: totalDisplayed,
        opened: totalOpened,
        actionClicked: totalActionClicked,
        clicked: totalClicked,
        uniqueClicks: uniqueClicksCount,
        totalClicks: totalClicksCount,
        deliveredButNotClicked: confirmedDeliveredNotClicked,
        acceptedNotClicked,
        rates: {
          registeredVsDownloadsPct:
            totalDownloads !== null ? pct(globalDev.totalRegistered, totalDownloads) : null,
          allowedVsRegisteredPct: pct(globalDev.permissions.granted, globalDev.totalRegistered),
          deniedVsRegisteredPct: pct(globalDev.permissions.denied, globalDev.totalRegistered),
          eligibleVsRegisteredPct: pct(globalDev.eligibleDevices, globalDev.totalRegistered),
          fcmAcceptanceRatePct: pct(totalFcmAccepted, totalSubmitted),
          attemptFailureRatePct: pct(totalFailed, totalSubmitted),
          deliveryRatePct: confirmedDeliveryRatePct,
          receivedVsAcceptedPct: pct(totalReceived, totalFcmAccepted),
          displayedVsAcceptedPct: pct(totalDisplayed, totalFcmAccepted),
          sentBasedCtrPct: pct(uniqueClicksCount, totalFcmAccepted),
          clickRateVsConfirmedDeliveredPct: deliveryCoverageReliable
            ? pct(uniqueClicksCount, confirmedDeliveredCount)
            : null,
          clickRateVsAcceptedPct: pct(uniqueClicksCount, totalFcmAccepted),
          clickRateVsDisplayedPct: pct(uniqueClicksCount, totalDisplayed),
        },
      },
      dailySeries,
      errorBreakdown: errorBreakdownRows.map((row) => ({
        errorCode: row.error_code || 'unknown',
        status: row.status,
        count: Number(row.cnt),
      })),
      perGame,
      recentClicks,
      metricDefinitions: HONEST_METRIC_DEFINITIONS,
    };
  }

  async listStoreDownloads(filter: {
    gameId?: string;
    platform?: string;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  }) {
    const validGameId = assertOptionalUuid(filter.gameId, 'gameId');
    const validPlatform = assertOptionalPlatform(filter.platform);
    const page = Math.max(1, Number(filter.page || 1));
    const limit = Math.min(100, Math.max(1, Number(filter.limit || 50)));

    const where: Prisma.GameStoreDownloadWhereInput = {
      ...(validGameId ? { gameId: validGameId } : {}),
      ...(validPlatform ? { platform: validPlatform } : {}),
      ...(filter.from || filter.to
        ? {
            reportDate: {
              ...(filter.from ? { gte: parseDateOnlyUtc(filter.from.slice(0, 10)) } : {}),
              ...(filter.to ? { lte: parseDateOnlyUtc(filter.to.slice(0, 10)) } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await this.prisma.$transaction([
      this.prisma.gameStoreDownload.count({ where }),
      this.prisma.gameStoreDownload.findMany({
        where,
        orderBy: [{ reportDate: 'desc' }, { updatedAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          game: { select: { id: true, name: true, slug: true, packageId: true } },
          recordedBy: { select: { id: true, fullName: true, email: true } },
        },
      }),
    ]);

    return {
      items: items.map((row) => ({
        id: row.id,
        gameId: row.gameId,
        game: row.game,
        platform: row.platform,
        reportDate: row.reportDate.toISOString().slice(0, 10),
        downloads: row.downloads,
        source: row.source,
        notes: row.notes,
        recordedBy: row.recordedBy,
        updatedAt: row.updatedAt.toISOString(),
      })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async importStoreDownloads(
    dto: ImportStoreDownloadsDto,
    admin: AuthenticatedAdmin,
    meta: { ip?: string; ua?: string; requestId?: string },
  ) {
    const allGames = await this.prisma.game.findMany({
      where: { deletedAt: null },
      select: { id: true, packageId: true, name: true },
    });
    const byId = new Map(allGames.map((g) => [g.id, g]));
    const byPkg = new Map(allGames.map((g) => [g.packageId.toLowerCase(), g]));

    const resolvedRows: Array<{
      gameId: string;
      platform: AppPlatform;
      reportDate: Date;
      downloads: number;
      source: StoreDownloadSource;
      notes: string | null;
    }> = [];

    for (let i = 0; i < dto.entries.length; i++) {
      const entry = dto.entries[i];
      const matchedGame = entry.gameId
        ? byId.get(entry.gameId)
        : entry.packageId
          ? byPkg.get(entry.packageId.trim().toLowerCase())
          : undefined;

      if (!matchedGame) {
        throw new BadRequestException({
          code: 'UNKNOWN_STORE_DOWNLOAD_GAME',
          message: `Row ${i + 1}: Specify a valid registered gameId or packageId.`,
        });
      }

      resolvedRows.push({
        gameId: matchedGame.id,
        platform: entry.platform,
        reportDate: parseDateOnlyUtc(entry.reportDate),
        downloads: entry.downloads,
        source: entry.source ?? StoreDownloadSource.MANUAL_IMPORT,
        notes: entry.notes?.trim() || null,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      for (const row of resolvedRows) {
        await tx.gameStoreDownload.upsert({
          where: {
            gameId_platform_reportDate: {
              gameId: row.gameId,
              platform: row.platform,
              reportDate: row.reportDate,
            },
          },
          update: {
            downloads: row.downloads,
            source: row.source,
            notes: row.notes,
            recordedById: admin.id,
          },
          create: {
            gameId: row.gameId,
            platform: row.platform,
            reportDate: row.reportDate,
            downloads: row.downloads,
            source: row.source,
            notes: row.notes,
            recordedById: admin.id,
          },
        });
      }
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'STORE_DOWNLOADS_IMPORTED',
      resourceType: 'game_store_download',
      resourceId: resolvedRows.length === 1 ? resolvedRows[0].gameId : 'bulk_import',
      afterJson: {
        importedCount: resolvedRows.length,
        totalDownloadsSum: resolvedRows.reduce((s, r) => s + r.downloads, 0),
        platforms: Array.from(new Set(resolvedRows.map((r) => r.platform))),
      },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    const totalDownloadsSum = resolvedRows.reduce((s, r) => s + r.downloads, 0);
    this.realtimeAnalytics.publish({
      eventType: 'downloads.updated',
      gameId: resolvedRows.length === 1 ? resolvedRows[0].gameId : null,
      summary: `Store downloads updated (${totalDownloadsSum.toLocaleString()} downloads recorded)`,
    });

    return {
      importedCount: resolvedRows.length,
      totalDownloadsSum,
    };
  }

  async getGameAnalytics(filter: DateRangeFilter & { platform?: string }) {
    const range = this.resolveDateRange(filter);
    const validPlatform = assertOptionalPlatform(filter.platform);

    const [games, instCounts, activeTokenCounts, deliveryGroups, eventGroups] = await Promise.all([
      this.prisma.game.findMany({
        where: { deletedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          slug: true,
          name: true,
          packageId: true,
          status: true,
          targetingEnabled: true,
          currentVersion: true,
          lastActivityAt: true,
        },
      }),
      this.prisma.deviceInstallation.groupBy({
        by: ['gameId'],
        where: { deletedAt: null, ...(validPlatform ? { platform: validPlatform } : {}) },
        _count: { _all: true },
      }),
      this.prisma.deviceInstallation.groupBy({
        by: ['gameId'],
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          tokenStatus: 'VALID',
          ...(validPlatform ? { platform: validPlatform } : {}),
        },
        _count: { _all: true },
      }),
      this.prisma.notificationDelivery.groupBy({
        by: ['gameId', 'status'],
        where: {
          createdAt: { gte: range.from, lte: range.to },
          ...(validPlatform ? { installation: { platform: validPlatform } } : {}),
        },
        _count: { _all: true },
      }),
      this.prisma.notificationEvent.groupBy({
        by: ['gameId', 'eventType'],
        where: {
          occurredAtUtc: { gte: range.from, lte: range.to },
          ...(validPlatform ? { installation: { platform: validPlatform } } : {}),
        },
        _count: { _all: true },
      }),
    ]);

    const instMap = new Map(instCounts.map((r) => [r.gameId, r._count._all]));
    const activeMap = new Map(activeTokenCounts.map((r) => [r.gameId, r._count._all]));
    const delivMap = new Map<
      string,
      { submitted: number; fcmAccepted: number; failedPermanent: number; failedTransient: number }
    >();
    for (const row of deliveryGroups) {
      const bucket = delivMap.get(row.gameId) ?? {
        submitted: 0,
        fcmAccepted: 0,
        failedPermanent: 0,
        failedTransient: 0,
      };
      if (row.status !== DeliveryStatus.QUEUED && row.status !== DeliveryStatus.CANCELLED) {
        bucket.submitted += row._count._all;
      }
      if (row.status === DeliveryStatus.FCM_ACCEPTED) bucket.fcmAccepted += row._count._all;
      if (row.status === DeliveryStatus.FAILED_PERMANENT) bucket.failedPermanent += row._count._all;
      if (row.status === DeliveryStatus.FAILED_TRANSIENT) bucket.failedTransient += row._count._all;
      delivMap.set(row.gameId, bucket);
    }

    const evtMap = new Map<
      string,
      { received: number; displayed: number; opened: number; actionClicked: number }
    >();
    for (const row of eventGroups) {
      const bucket = evtMap.get(row.gameId) ?? {
        received: 0,
        displayed: 0,
        opened: 0,
        actionClicked: 0,
      };
      if (row.eventType === 'notification_received') bucket.received = row._count._all;
      if (row.eventType === 'notification_displayed') bucket.displayed = row._count._all;
      if (row.eventType === 'notification_opened') bucket.opened = row._count._all;
      if (row.eventType === 'notification_action_clicked') bucket.actionClicked = row._count._all;
      evtMap.set(row.gameId, bucket);
    }

    const items = games.map((g) => {
      const d = delivMap.get(g.id) ?? {
        submitted: 0,
        fcmAccepted: 0,
        failedPermanent: 0,
        failedTransient: 0,
      };
      const e = evtMap.get(g.id) ?? { received: 0, displayed: 0, opened: 0, actionClicked: 0 };
      const failed = d.failedPermanent + d.failedTransient;
      return {
        ...g,
        totalInstallations: instMap.get(g.id) ?? 0,
        activeValidTokens: activeMap.get(g.id) ?? 0,
        messagesSubmitted: d.submitted,
        fcmAccepted: d.fcmAccepted,
        failedSends: failed,
        failedPermanent: d.failedPermanent,
        failedTransient: d.failedTransient,
        deliveryTelemetryReceived: e.received,
        notificationsDisplayed: e.displayed,
        notificationsOpened: e.opened,
        notificationActionsClicked: e.actionClicked,
        rates: {
          fcmAcceptanceRatePct: pct(d.fcmAccepted, d.submitted),
          openRateVsFcmAcceptedPct: pct(e.opened, d.fcmAccepted),
          openRateVsDisplayedPct: pct(e.opened, e.displayed),
        },
      };
    });

    return {
      range: {
        preset: range.preset,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
      },
      metricDefinitions: HONEST_METRIC_DEFINITIONS,
      items,
    };
  }

  async getCampaignAnalytics(
    filter: DateRangeFilter & { page?: number; limit?: number; gameId?: string; platform?: string },
  ) {
    const range = this.resolveDateRange(filter);
    const validGameId = assertOptionalUuid(filter.gameId, 'gameId');
    const validPlatform = assertOptionalPlatform(filter.platform);
    const page = Math.max(1, Number(filter.page || 1));
    const limit = Math.min(100, Math.max(1, Number(filter.limit || 25)));

    const where: Prisma.NotificationCampaignWhereInput = {
      deletedAt: null,
      createdAt: { gte: range.from, lte: range.to },
      ...(validGameId ? { targets: { some: { gameId: validGameId } } } : {}),
      ...(validPlatform ? { deliveries: { some: { installation: { platform: validPlatform } } } } : {}),
    };

    const [total, campaigns] = await this.prisma.$transaction([
      this.prisma.notificationCampaign.count({ where }),
      this.prisma.notificationCampaign.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          targets: {
            include: { game: { select: { id: true, name: true, slug: true } } },
          },
        },
      }),
    ]);

    const ids = campaigns.map((c) => c.id);
    const events = ids.length
      ? await this.prisma.notificationEvent.groupBy({
          by: ['campaignId', 'eventType'],
          where: {
            campaignId: { in: ids },
            ...(validPlatform ? { installation: { platform: validPlatform } } : {}),
          },
          _count: { _all: true },
        })
      : [];

    const evtByCampaign = new Map<
      string,
      { received: number; displayed: number; opened: number; actionClicked: number }
    >();
    for (const row of events) {
      const bucket = evtByCampaign.get(row.campaignId) ?? {
        received: 0,
        displayed: 0,
        opened: 0,
        actionClicked: 0,
      };
      if (row.eventType === 'notification_received') bucket.received = row._count._all;
      if (row.eventType === 'notification_displayed') bucket.displayed = row._count._all;
      if (row.eventType === 'notification_opened') bucket.opened = row._count._all;
      if (row.eventType === 'notification_action_clicked') bucket.actionClicked = row._count._all;
      evtByCampaign.set(row.campaignId, bucket);
    }

    const items = campaigns.map((c) => {
      const e = evtByCampaign.get(c.id) ?? {
        received: 0,
        displayed: 0,
        opened: 0,
        actionClicked: 0,
      };
      return {
        id: c.id,
        name: c.name,
        status: c.status,
        targetMode: c.targetMode,
        targetGames: c.targets.map((t) => t.game),
        estimatedTargetCount: c.estimatedTargetCount,
        messagesSubmitted: c.submittedCount,
        fcmAccepted: c.fcmAcceptedCount,
        failedSends: c.failedCount,
        deliveryTelemetryReceived: e.received,
        notificationsDisplayed: e.displayed,
        notificationsOpened: e.opened,
        notificationActionsClicked: e.actionClicked,
        submittedAt: c.submittedAt,
        createdAt: c.createdAt,
        rates: {
          fcmAcceptanceRatePct: pct(c.fcmAcceptedCount, c.submittedCount),
          openRateVsFcmAcceptedPct: pct(e.opened, c.fcmAcceptedCount),
          openRateVsDisplayedPct: pct(e.opened, e.displayed),
        },
      };
    });

    return {
      range: {
        preset: range.preset,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
      },
      metricDefinitions: HONEST_METRIC_DEFINITIONS,
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async getDeliveryAnalytics(filter: DateRangeFilter & { gameId?: string; platform?: string }) {
    const range = this.resolveDateRange(filter);
    const validGameId = assertOptionalUuid(filter.gameId, 'gameId');
    const validPlatform = assertOptionalPlatform(filter.platform);

    const [dailySeries, errorBreakdown] = await Promise.all([
      this.getDailySeries(range.from, range.to, validGameId, validPlatform),
      this.prisma.notificationDelivery.groupBy({
        by: ['errorCode', 'status'],
        where: {
          createdAt: { gte: range.from, lte: range.to },
          status: { in: [DeliveryStatus.FAILED_PERMANENT, DeliveryStatus.FAILED_TRANSIENT] },
          ...(validGameId ? { gameId: validGameId } : {}),
          ...(validPlatform ? { installation: { platform: validPlatform } } : {}),
        },
        _count: { _all: true },
      }),
    ]);

    return {
      range: {
        preset: range.preset,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
      },
      metricDefinitions: HONEST_METRIC_DEFINITIONS,
      dailySeries,
      errorBreakdown: errorBreakdown
        .map((row) => ({
          errorCode: row.errorCode || 'unknown',
          status: row.status,
          count: row._count._all,
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 20),
    };
  }

  private async getDailySeries(
    from: Date,
    to: Date,
    gameId?: string,
    platform?: AppPlatform,
  ) {
    const gameDeliveryFilter = gameId
      ? Prisma.sql`AND d.game_id = ${gameId}::uuid`
      : Prisma.empty;
    const platformDeliveryFilter = platform
      ? Prisma.sql`AND i.platform = ${platform}::"AppPlatform"`
      : Prisma.empty;

    const deliveryRows = await this.prisma.$queryRaw<
      Array<{
        day: string;
        submitted: bigint;
        fcm_accepted: bigint;
        failed: bigint;
      }>
    >(Prisma.sql`
      SELECT
        to_char((d.created_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
        COUNT(*) FILTER (WHERE d.status NOT IN ('QUEUED', 'CANCELLED')) AS submitted,
        COUNT(*) FILTER (WHERE d.status = 'FCM_ACCEPTED') AS fcm_accepted,
        COUNT(*) FILTER (WHERE d.status IN ('FAILED_PERMANENT', 'FAILED_TRANSIENT')) AS failed
      FROM notification_deliveries d
      LEFT JOIN device_installations i ON i.id = d.installation_id
      WHERE d.created_at >= ${from}
        AND d.created_at <= ${to}
        AND NOT EXISTS (
          SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
        )
        ${gameDeliveryFilter}
        ${platformDeliveryFilter}
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    const gameEventFilter = gameId ? Prisma.sql`AND e.game_id = ${gameId}::uuid` : Prisma.empty;
    const platformEventFilter = platform
      ? Prisma.sql`AND i.platform = ${platform}::"AppPlatform"`
      : Prisma.empty;

    const eventRows = await this.prisma.$queryRaw<
      Array<{
        day: string;
        received: bigint;
        displayed: bigint;
        opened: bigint;
        action_clicked: bigint;
      }>
    >(Prisma.sql`
      SELECT
        to_char((e.occurred_at_utc AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
        COUNT(*) FILTER (WHERE e.event_type = 'notification_received') AS received,
        COUNT(*) FILTER (WHERE e.event_type = 'notification_displayed') AS displayed,
        COUNT(*) FILTER (WHERE e.event_type = 'notification_opened') AS opened,
        COUNT(*) FILTER (WHERE e.event_type = 'notification_action_clicked') AS action_clicked
      FROM notification_events e
      INNER JOIN device_installations i ON i.id = e.installation_id
      WHERE e.occurred_at_utc >= ${from}
        AND e.occurred_at_utc <= ${to}
        ${gameEventFilter}
        ${platformEventFilter}
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    const byDay = new Map<
      string,
      {
        day: string;
        submitted: number;
        fcmAccepted: number;
        failed: number;
        received: number;
        displayed: number;
        opened: number;
        clicked: number;
      }
    >();

    for (const r of deliveryRows) {
      byDay.set(r.day, {
        day: r.day,
        submitted: Number(r.submitted),
        fcmAccepted: Number(r.fcm_accepted),
        failed: Number(r.failed),
        received: 0,
        displayed: 0,
        opened: 0,
        clicked: 0,
      });
    }
    for (const r of eventRows) {
      const existing = byDay.get(r.day) ?? {
        day: r.day,
        submitted: 0,
        fcmAccepted: 0,
        failed: 0,
        received: 0,
        displayed: 0,
        opened: 0,
        clicked: 0,
      };
      const opened = Number(r.opened);
      const actionClicked = Number(r.action_clicked);
      existing.received = Number(r.received);
      existing.displayed = Number(r.displayed);
      existing.opened = opened;
      existing.clicked = opened + actionClicked;
      byDay.set(r.day, existing);
    }

    return Array.from(byDay.values()).sort((a, b) => a.day.localeCompare(b.day));
  }

  /**
   * Complete Notification History & Campaign Analytics module:
   * Aggregated studio/app metrics, unique click deduplication, honest FCM-accepted vs confirmed-delivered separation,
   * server-side filtering, allowlisted sorting, pagination, and engagement trends.
   */
  async getNotificationHistory(
    filter: DateRangeFilter & {
      page?: number;
      limit?: number;
      gameId?: string;
      status?: string;
      notificationType?: string;
      search?: string;
      sortBy?: string;
      sortDir?: string;
    },
  ) {
    const range = this.resolveDateRange({
      preset: filter.preset || '30d',
      from: filter.from,
      to: filter.to,
    });
    const validGameId = assertOptionalUuid(filter.gameId, 'gameId');
    const page = Math.max(1, Number(filter.page || 1));
    const limit = Math.min(100, Math.max(1, Number(filter.limit || 20)));
    const sortBy = HISTORY_SORT_FIELDS.has(filter.sortBy || '')
      ? (filter.sortBy as
          | 'createdAt'
          | 'submittedAt'
          | 'name'
          | 'status'
          | 'estimatedTargetCount'
          | 'fcmAcceptedCount'
          | 'failedCount')
      : 'createdAt';
    const sortDir: Prisma.SortOrder = filter.sortDir === 'asc' ? 'asc' : 'desc';

    const where: Prisma.NotificationCampaignWhereInput = {
      deletedAt: null,
      createdAt: { gte: range.from, lte: range.to },
    };

    if (validGameId) {
      where.targets = { some: { gameId: validGameId } };
    }
    if (filter.status && Object.values(CampaignStatus).includes(filter.status as CampaignStatus)) {
      where.status = filter.status as CampaignStatus;
    }
    if (
      filter.notificationType &&
      Object.values(NotificationType).includes(filter.notificationType as NotificationType)
    ) {
      where.notificationType = filter.notificationType as NotificationType;
    }
    if (filter.search?.trim()) {
      const q = filter.search.trim();
      const orFilters: Prisma.NotificationCampaignWhereInput[] = [
        { name: { contains: q, mode: 'insensitive' } },
        { title: { contains: q, mode: 'insensitive' } },
        { body: { contains: q, mode: 'insensitive' } },
      ];
      if (UUID_REGEX.test(q)) {
        orFilters.push({ id: q });
      }
      where.OR = orFilters;
    }

    const instScopeWhere: Prisma.DeviceInstallationWhereInput = {
      deletedAt: null,
      ...(validGameId ? { gameId: validGameId } : {}),
    };

    const fromDateStr = toIstDateString(range.from);
    const toDateStr = toIstDateString(range.to);
    const fromDateOnly = parseDateOnlyUtc(fromDateStr);
    const toDateOnly = parseDateOnlyUtc(toDateStr);
    const storeScopeWhere: Prisma.GameStoreDownloadWhereInput = {
      ...(validGameId ? { gameId: validGameId } : {}),
    };

    const [
      totalRegisteredDevices,
      notificationEnabledDevices,
      eligibleDevices,
      storeRangeGroups,
      storeAllTimeBounds,
      matchingCampaignAgg,
      matchingCampaignIdsRaw,
      pagedCampaigns,
      dailySeries,
    ] = await Promise.all([
      this.prisma.deviceInstallation.count({ where: instScopeWhere }),
      this.prisma.deviceInstallation.count({
        where: { ...instScopeWhere, permissionStatus: PermissionStatus.GRANTED },
      }),
      this.prisma.deviceInstallation.count({
        where: {
          ...instScopeWhere,
          status: InstallationStatus.ACTIVE,
          tokenStatus: TokenStatus.VALID,
          permissionStatus: { not: PermissionStatus.DENIED },
          game: { targetingEnabled: true, deletedAt: null },
        },
      }),
      this.prisma.gameStoreDownload.groupBy({
        by: ['platform'],
        where: {
          ...storeScopeWhere,
          reportDate: { gte: fromDateOnly, lte: toDateOnly },
        },
        _sum: { downloads: true },
        _count: { _all: true },
      }),
      this.prisma.gameStoreDownload.aggregate({
        where: storeScopeWhere,
        _max: { reportDate: true },
        _count: { _all: true },
      }),
      this.prisma.notificationCampaign.aggregate({
        where,
        _count: { _all: true },
        _sum: {
          estimatedTargetCount: true,
          submittedCount: true,
          fcmAcceptedCount: true,
          failedCount: true,
        },
      }),
      this.prisma.notificationCampaign.findMany({
        where,
        select: { id: true },
        take: 2000,
        orderBy: { createdAt: 'desc' },
      }),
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
          schedule: { select: { id: true, scheduledForUtc: true, displayTimezone: true, status: true } },
          createdBy: { select: { id: true, fullName: true, email: true } },
        },
      }),
      this.getDailySeries(range.from, range.to, validGameId),
    ]);

    const total = matchingCampaignAgg._count._all;
    const allMatchingIds = matchingCampaignIdsRaw.map((c) => c.id);
    const pagedIds = pagedCampaigns.map((c) => c.id);

    // Aggregate latest (non-superseded) pending/failure classes and deduplicated engagement
    const [allDeliveryAggRows, pagedDeliveryAggRows, allEventAgg, pagedEventAgg] =
      await Promise.all([
        allMatchingIds.length
          ? this.prisma.$queryRaw<
              Array<{
                pending_count: bigint;
                failed_retryable: bigint;
                failed_permanent: bigint;
                failed_uninstalled: bigint;
                failed_config: bigint;
              }>
            >(Prisma.sql`
              SELECT
                COUNT(*) FILTER (WHERE d.status IN ('QUEUED', 'SUBMITTED')) AS pending_count,
                COUNT(*) FILTER (WHERE d.status = 'FAILED_TRANSIENT') AS failed_retryable,
                COUNT(*) FILTER (WHERE d.status = 'FAILED_PERMANENT') AS failed_permanent,
                COUNT(*) FILTER (
                  WHERE d.status = 'FAILED_PERMANENT'
                    AND (
                      LOWER(COALESCE(d.error_code, '')) LIKE '%not-registered%'
                      OR LOWER(COALESCE(d.error_code, '')) LIKE '%unregistered%'
                      OR LOWER(COALESCE(d.error_code, '')) LIKE '%not-found%'
                      OR LOWER(COALESCE(d.error_code, '')) LIKE '%invalid-registration-token%'
                      OR LOWER(COALESCE(d.error_code, '')) LIKE '%invalid-fid%'
                    )
                ) AS failed_uninstalled,
                COUNT(*) FILTER (
                  WHERE d.status = 'FAILED_PERMANENT'
                    AND NOT (
                      LOWER(COALESCE(d.error_code, '')) LIKE '%not-registered%'
                      OR LOWER(COALESCE(d.error_code, '')) LIKE '%unregistered%'
                      OR LOWER(COALESCE(d.error_code, '')) LIKE '%not-found%'
                      OR LOWER(COALESCE(d.error_code, '')) LIKE '%invalid-registration-token%'
                      OR LOWER(COALESCE(d.error_code, '')) LIKE '%invalid-fid%'
                    )
                ) AS failed_config
              FROM notification_deliveries d
              WHERE d.campaign_id = ANY(${allMatchingIds}::uuid[])
                AND NOT EXISTS (
                  SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
                )
            `)
          : Promise.resolve([]),
        pagedIds.length
          ? this.prisma.$queryRaw<
              Array<{
                campaign_id: string;
                pending_count: bigint;
                failed_retryable: bigint;
                failed_permanent: bigint;
              }>
            >(Prisma.sql`
              SELECT
                d.campaign_id::text AS campaign_id,
                COUNT(*) FILTER (WHERE d.status IN ('QUEUED', 'SUBMITTED')) AS pending_count,
                COUNT(*) FILTER (WHERE d.status = 'FAILED_TRANSIENT') AS failed_retryable,
                COUNT(*) FILTER (WHERE d.status = 'FAILED_PERMANENT') AS failed_permanent
              FROM notification_deliveries d
              WHERE d.campaign_id = ANY(${pagedIds}::uuid[])
                AND NOT EXISTS (
                  SELECT 1 FROM notification_deliveries r WHERE r.retry_of_delivery_id = d.id
                )
              GROUP BY d.campaign_id
            `)
          : Promise.resolve([]),
        allMatchingIds.length
          ? this.prisma.$queryRaw<
              Array<{
                confirmed_delivered: bigint;
                impressions: bigint;
                unique_clicks: bigint;
                total_clicks: bigint;
              }>
            >(Prisma.sql`
              SELECT
                COUNT(DISTINCT (campaign_id, installation_id)) FILTER (
                  WHERE event_type IN ('notification_received', 'notification_displayed', 'notification_opened', 'notification_action_clicked')
                ) AS confirmed_delivered,
                COUNT(DISTINCT (campaign_id, installation_id)) FILTER (
                  WHERE event_type = 'notification_displayed'
                ) AS impressions,
                COUNT(DISTINCT (campaign_id, installation_id)) FILTER (
                  WHERE event_type IN ('notification_opened', 'notification_action_clicked')
                ) AS unique_clicks,
                COUNT(*) FILTER (
                  WHERE event_type IN ('notification_opened', 'notification_action_clicked')
                ) AS total_clicks
              FROM notification_events
              WHERE campaign_id = ANY(${allMatchingIds}::uuid[])
            `)
          : Promise.resolve([]),
        pagedIds.length
          ? this.prisma.$queryRaw<
              Array<{
                campaign_id: string;
                confirmed_delivered: bigint;
                impressions: bigint;
                unique_clicks: bigint;
                total_clicks: bigint;
              }>
            >(Prisma.sql`
              SELECT
                campaign_id::text AS campaign_id,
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
              WHERE campaign_id = ANY(${pagedIds}::uuid[])
              GROUP BY campaign_id
            `)
          : Promise.resolve([]),
      ]);

    const delAgg = allDeliveryAggRows[0];
    const pendingNotifications = delAgg ? Number(delAgg.pending_count) : 0;
    const failedRetryable = delAgg ? Number(delAgg.failed_retryable) : 0;
    const failedPermanent = delAgg ? Number(delAgg.failed_permanent) : 0;
    const failedUninstalled = delAgg ? Number(delAgg.failed_uninstalled) : 0;
    const failedConfig = delAgg ? Number(delAgg.failed_config) : 0;
    const failedDeliveryErrors = failedRetryable + failedConfig;

    const evtSum = allEventAgg[0];
    const confirmedDelivered = evtSum ? Number(evtSum.confirmed_delivered) : 0;
    const impressions = evtSum ? Number(evtSum.impressions) : 0;
    const uniqueClicks = evtSum ? Number(evtSum.unique_clicks) : 0;
    const totalClicks = evtSum ? Number(evtSum.total_clicks) : 0;

    const totalTargetedRecipients = matchingCampaignAgg._sum.estimatedTargetCount ?? 0;
    const totalSubmitted = matchingCampaignAgg._sum.submittedCount ?? 0;
    const successfullySent = matchingCampaignAgg._sum.fcmAcceptedCount ?? 0;
    const failedNotifications = matchingCampaignAgg._sum.failedCount ?? 0;
    const deliveredButNotClicked = Math.max(0, successfullySent - uniqueClicks);
    const confirmedDeliveredNotClicked =
      confirmedDelivered > 0 ? Math.max(0, confirmedDelivered - uniqueClicks) : null;

    const pagedDeliveryMap = new Map<
      string,
      { pending: number; retryableFailed: number; permanentFailed: number }
    >();
    for (const g of pagedDeliveryAggRows) {
      pagedDeliveryMap.set(g.campaign_id, {
        pending: Number(g.pending_count),
        retryableFailed: Number(g.failed_retryable),
        permanentFailed: Number(g.failed_permanent),
      });
    }

    const pagedEvtMap = new Map(
      pagedEventAgg.map((row) => [
        row.campaign_id,
        {
          confirmedDelivered: Number(row.confirmed_delivered),
          impressions: Number(row.impressions),
          uniqueClicks: Number(row.unique_clicks),
          totalClicks: Number(row.total_clicks),
        },
      ]),
    );

    const items = pagedCampaigns.map((c) => {
      const d = pagedDeliveryMap.get(c.id) ?? {
        pending: 0,
        retryableFailed: 0,
        permanentFailed: 0,
      };
      const e = pagedEvtMap.get(c.id) ?? {
        confirmedDelivered: 0,
        impressions: 0,
        uniqueClicks: 0,
        totalClicks: 0,
      };
      const notClickedCount = Math.max(0, c.fcmAcceptedCount - e.uniqueClicks);
      return {
        id: c.id,
        name: c.name,
        notificationType: c.notificationType,
        title: c.title,
        body: c.body,
        imageUrl: c.imageUrl,
        clickUrl: c.clickUrl,
        deepLink: c.deepLink,
        targetMode: c.targetMode,
        status: c.status,
        targetGames: c.targets.map((t) => ({
          id: t.game.id,
          name: t.game.name,
          slug: t.game.slug,
          packageId: t.game.packageId,
        })),
        createdBy: c.createdBy,
        schedule: c.schedule,
        submittedAt: c.submittedAt ? c.submittedAt.toISOString() : null,
        completedAt: c.completedAt ? c.completedAt.toISOString() : null,
        createdAt: c.createdAt.toISOString(),
        targetedRecipients: c.estimatedTargetCount,
        sentCount: c.submittedCount,
        acceptedCount: c.fcmAcceptedCount,
        confirmedDeliveredCount: e.confirmedDelivered > 0 ? e.confirmedDelivered : null,
        impressionsCount: e.impressions > 0 ? e.impressions : null,
        uniqueClickedCount: e.uniqueClicks,
        totalClickedCount: e.totalClicks,
        notClickedCount,
        pendingCount: d.pending,
        failedCount: c.failedCount,
        retryableFailedCount: d.retryableFailed,
        permanentFailedCount: d.permanentFailed,
        acceptanceRatePct: pct(c.fcmAcceptedCount, c.submittedCount),
        ctrPct: pct(e.uniqueClicks, c.fcmAcceptedCount),
        ctrVsConfirmedDeliveredPct:
          e.confirmedDelivered > 0 ? pct(e.uniqueClicks, e.confirmedDelivered) : null,
      };
    });

    const hasAnyStoreRows = (storeAllTimeBounds._count._all ?? 0) > 0;
    const latestStoreDate = storeAllTimeBounds._max.reportDate
      ? storeAllTimeBounds._max.reportDate.toISOString().slice(0, 10)
      : null;
    let dlRows = 0;
    let dlTotal = 0;
    let dlAndroidRows = 0;
    let dlAndroid = 0;
    let dlIosRows = 0;
    let dlIos = 0;
    for (const r of storeRangeGroups) {
      const s = r._sum.downloads ?? 0;
      dlRows += r._count._all;
      dlTotal += s;
      if (r.platform === AppPlatform.ANDROID) {
        dlAndroidRows += r._count._all;
        dlAndroid += s;
      } else {
        dlIosRows += r._count._all;
        dlIos += s;
      }
    }
    let downloadsRangeStatus: 'AVAILABLE' | 'PENDING_STORE_REPORT' | 'NO_DATA_IN_RANGE' | 'NOT_CONNECTED';
    let downloadsTotalValue: number | null;
    if (!hasAnyStoreRows) {
      downloadsRangeStatus = 'NOT_CONNECTED';
      downloadsTotalValue = null;
    } else if (dlRows > 0) {
      downloadsRangeStatus = 'AVAILABLE';
      downloadsTotalValue = dlTotal;
    } else if (latestStoreDate && fromDateStr > latestStoreDate) {
      downloadsRangeStatus = 'PENDING_STORE_REPORT';
      downloadsTotalValue = null;
    } else {
      downloadsRangeStatus = 'NO_DATA_IN_RANGE';
      downloadsTotalValue = 0;
    }

    return {
      range: {
        preset: range.preset,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        fromDate: fromDateStr,
        toDate: toDateStr,
        displayTimezone: ADMIN_DEFAULT_TIMEZONE,
      },
      filters: {
        gameId: validGameId ?? null,
        status: filter.status || null,
        notificationType: filter.notificationType || null,
        search: filter.search?.trim() || null,
      },
      audience: {
        totalRegisteredDevices,
        notificationEnabledDevices,
        eligibleDevices,
      },
      downloads: {
        totalDownloads: downloadsTotalValue,
        androidDownloads: dlAndroidRows > 0 ? dlAndroid : null,
        iosDownloads: dlIosRows > 0 ? dlIos : null,
        rangeStatus: downloadsRangeStatus,
        latestAvailableDate: latestStoreDate,
      },
      summary: {
        totalCampaigns: total,
        totalTargetedRecipients,
        totalSubmitted,
        successfullySent,
        confirmedDelivered: confirmedDelivered > 0 ? confirmedDelivered : null,
        confirmedDeliveredRaw: confirmedDelivered,
        impressions: impressions > 0 ? impressions : null,
        impressionsRaw: impressions,
        uniqueClicks,
        totalClicks,
        deliveredButNotClicked,
        confirmedDeliveredNotClicked,
        pendingNotifications,
        failedNotifications,
        failedRetryable,
        failedPermanent,
        failedUninstalled,
        failedDeliveryErrors,
        deliveryRatePct: pct(successfullySent, totalSubmitted),
        confirmedDeliveryRatePct:
          confirmedDelivered > 0 ? pct(confirmedDelivered, successfullySent) : null,
        ctrPct: pct(uniqueClicks, successfullySent),
        ctrVsConfirmedDeliveredPct:
          confirmedDelivered > 0 ? pct(uniqueClicks, confirmedDelivered) : null,
      },
      dailySeries,
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      metricDefinitions: HONEST_METRIC_DEFINITIONS,
    };
  }

  async exportNotificationHistoryCsv(
    filter: DateRangeFilter & {
      gameId?: string;
      status?: string;
      notificationType?: string;
      search?: string;
      sortBy?: string;
      sortDir?: string;
    },
  ): Promise<{ filename: string; csv: string }> {
    const history = await this.getNotificationHistory({
      ...filter,
      page: 1,
      limit: 100,
    });

    // Fetch remaining pages up to 1,000 rows safely
    const allItems = [...history.items];
    const maxPages = Math.min(10, history.pagination.totalPages);
    for (let p = 2; p <= maxPages; p++) {
      const next = await this.getNotificationHistory({ ...filter, page: p, limit: 100 });
      allItems.push(...next.items);
    }

    const headers = [
      'Campaign ID',
      'Campaign Name',
      'Application(s)',
      'Notification Type',
      'Title',
      'Message',
      'Status',
      'Targeted Recipients',
      'Submitted',
      'Successfully Sent (FCM Accepted)',
      'Confirmed Delivered (App Telemetry)',
      'Impressions (Displayed)',
      'Unique Clicks',
      'Total Clicks',
      'Not Clicked',
      'Pending',
      'Failed',
      'CTR (%)',
      'Acceptance Rate (%)',
      'Created By',
      'Sent At (UTC)',
    ];

    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...allItems.map((row) =>
        [
          row.id,
          row.name,
          row.targetGames.map((g) => g.name).join(' | '),
          row.notificationType,
          row.title,
          row.body,
          row.status,
          row.targetedRecipients,
          row.sentCount,
          row.acceptedCount,
          row.confirmedDeliveredCount ?? 'Unavailable',
          row.impressionsCount ?? 'Unavailable',
          row.uniqueClickedCount,
          row.totalClickedCount,
          row.notClickedCount,
          row.pendingCount,
          row.failedCount,
          row.ctrPct !== null ? `${row.ctrPct}%` : '—',
          row.acceptanceRatePct !== null ? `${row.acceptanceRatePct}%` : '—',
          row.createdBy?.fullName || row.createdBy?.email || '',
          row.submittedAt || row.createdAt,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];

    const todayStr = toIstDateString(new Date());
    return {
      filename: `ess-notification-history-${todayStr}.csv`,
      csv: `\uFEFF${lines.join('\r\n')}\r\n`,
    };
  }
}

export type DeviceSummaryAttestationStatus = AttestationStatus;
