import { BadRequestException, Injectable } from '@nestjs/common';
import { DeliveryStatus, Prisma } from '@prisma/client';
import { ADMIN_DEFAULT_TIMEZONE } from '@ess-push/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface DateRangeFilter {
  preset?: string;
  from?: string;
  to?: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const HONEST_METRIC_DEFINITIONS = {
  messagesSubmitted: 'Total individual token or topic send attempts submitted to FCM.',
  fcmAccepted: 'Messages accepted by FCM HTTP v1 API (does NOT guarantee handset delivery or display).',
  failedSends: 'Combined permanent and transient FCM rejections.',
  deliveryTelemetryReceived: 'Confirmed device receipts reported back by the game app.',
  notificationsDisplayed: 'Confirmed notification displays reported back by the game app.',
  notificationsOpened: 'Confirmed notification taps/opens reported back by the game app.',
  fcmAcceptanceRatePct: '(fcmAccepted / messagesSubmitted) * 100',
  openRateVsFcmAcceptedPct: '(notificationsOpened / fcmAccepted) * 100',
  openRateVsDisplayedPct: '(notificationsOpened / notificationsDisplayed) * 100',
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

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  resolveDateRange(filter: DateRangeFilter): { from: Date; to: Date; preset: string } {
    const now = new Date();
    const preset = (filter.preset || '30d').toLowerCase();

    // Compute Asia/Kolkata start of today in UTC
    const istNowMs = now.getTime() + IST_OFFSET_MS;
    const istDate = new Date(istNowMs);
    const startOfIstTodayUtc = new Date(
      Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate()) -
        IST_OFFSET_MS,
    );

    if (preset === 'today') {
      return { from: startOfIstTodayUtc, to: now, preset };
    }
    if (preset === 'yesterday') {
      const start = new Date(startOfIstTodayUtc.getTime() - 86_400_000);
      const end = new Date(startOfIstTodayUtc.getTime() - 1);
      return { from: start, to: end, preset };
    }
    if (preset === '7d') {
      return { from: new Date(now.getTime() - 7 * 86_400_000), to: now, preset };
    }
    if (preset === '30d') {
      return { from: new Date(now.getTime() - 30 * 86_400_000), to: now, preset };
    }
    if (preset === 'custom') {
      if (!filter.from || !filter.to) {
        throw new BadRequestException({
          code: 'CUSTOM_DATE_REQUIRED',
          message: 'Custom date range requires both from and to ISO timestamps.',
        });
      }
      const from = new Date(filter.from);
      const to = new Date(filter.to);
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

    return { from: new Date(now.getTime() - 30 * 86_400_000), to: now, preset: '30d' };
  }

  async getOverview(filter: DateRangeFilter) {
    const range = this.resolveDateRange(filter);

    const [
      totalGames,
      activeGames,
      targetingEnabledGames,
      totalInstallations,
      activeInstallations,
      totalCampaigns,
      scheduledCampaigns,
      deliveryGroups,
      eventGroups,
      recentCampaigns,
      dailySeries,
    ] = await Promise.all([
      this.prisma.game.count({ where: { deletedAt: null } }),
      this.prisma.game.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
      this.prisma.game.count({ where: { deletedAt: null, targetingEnabled: true } }),
      this.prisma.deviceInstallation.count({ where: { deletedAt: null } }),
      this.prisma.deviceInstallation.count({
        where: { deletedAt: null, status: 'ACTIVE', tokenStatus: 'VALID' },
      }),
      this.prisma.notificationCampaign.count({
        where: { deletedAt: null, createdAt: { gte: range.from, lte: range.to } },
      }),
      this.prisma.scheduledNotification.count({
        where: { status: 'SCHEDULED' },
      }),
      this.prisma.notificationDelivery.groupBy({
        by: ['status'],
        where: { createdAt: { gte: range.from, lte: range.to } },
        _count: { _all: true },
      }),
      this.prisma.notificationEvent.groupBy({
        by: ['eventType'],
        where: { occurredAtUtc: { gte: range.from, lte: range.to } },
        _count: { _all: true },
      }),
      this.prisma.notificationCampaign.findMany({
        where: { deletedAt: null },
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

    let messagesSubmitted = 0;
    let fcmAccepted = 0;
    let failedPermanent = 0;
    let failedTransient = 0;
    for (const row of deliveryGroups) {
      if (row.status !== DeliveryStatus.QUEUED && row.status !== DeliveryStatus.CANCELLED) {
        messagesSubmitted += row._count._all;
      }
      if (row.status === DeliveryStatus.FCM_ACCEPTED) fcmAccepted += row._count._all;
      if (row.status === DeliveryStatus.FAILED_PERMANENT) failedPermanent += row._count._all;
      if (row.status === DeliveryStatus.FAILED_TRANSIENT) failedTransient += row._count._all;
    }
    const failedSends = failedPermanent + failedTransient;

    let deliveryTelemetryReceived = 0;
    let notificationsDisplayed = 0;
    let notificationsOpened = 0;
    let notificationActionsClicked = 0;
    for (const row of eventGroups) {
      if (row.eventType === 'notification_received') deliveryTelemetryReceived = row._count._all;
      if (row.eventType === 'notification_displayed') notificationsDisplayed = row._count._all;
      if (row.eventType === 'notification_opened') notificationsOpened = row._count._all;
      if (row.eventType === 'notification_action_clicked') notificationActionsClicked = row._count._all;
    }

    return {
      range: {
        preset: range.preset,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        displayTimezone: ADMIN_DEFAULT_TIMEZONE,
      },
      summary: {
        totalGames,
        activeGames,
        targetingEnabledGames,
        totalInstallations,
        activeInstallations,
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

  async getGameAnalytics(filter: DateRangeFilter) {
    const range = this.resolveDateRange(filter);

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
        where: { deletedAt: null },
        _count: { _all: true },
      }),
      this.prisma.deviceInstallation.groupBy({
        by: ['gameId'],
        where: { deletedAt: null, status: 'ACTIVE', tokenStatus: 'VALID' },
        _count: { _all: true },
      }),
      this.prisma.notificationDelivery.groupBy({
        by: ['gameId', 'status'],
        where: { createdAt: { gte: range.from, lte: range.to } },
        _count: { _all: true },
      }),
      this.prisma.notificationEvent.groupBy({
        by: ['gameId', 'eventType'],
        where: { occurredAtUtc: { gte: range.from, lte: range.to } },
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
    filter: DateRangeFilter & { page?: number; limit?: number; gameId?: string },
  ) {
    const range = this.resolveDateRange(filter);
    const validGameId = assertOptionalUuid(filter.gameId, 'gameId');
    const page = Math.max(1, Number(filter.page || 1));
    const limit = Math.min(100, Math.max(1, Number(filter.limit || 25)));

    const where: Prisma.NotificationCampaignWhereInput = {
      deletedAt: null,
      createdAt: { gte: range.from, lte: range.to },
      ...(validGameId ? { targets: { some: { gameId: validGameId } } } : {}),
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
          where: { campaignId: { in: ids } },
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

  async getDeliveryAnalytics(filter: DateRangeFilter & { gameId?: string }) {
    const range = this.resolveDateRange(filter);
    const validGameId = assertOptionalUuid(filter.gameId, 'gameId');

    const [dailySeries, errorBreakdown] = await Promise.all([
      this.getDailySeries(range.from, range.to, validGameId),
      this.prisma.notificationDelivery.groupBy({
        by: ['errorCode', 'status'],
        where: {
          createdAt: { gte: range.from, lte: range.to },
          status: { in: [DeliveryStatus.FAILED_PERMANENT, DeliveryStatus.FAILED_TRANSIENT] },
          ...(validGameId ? { gameId: validGameId } : {}),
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

  private async getDailySeries(from: Date, to: Date, gameId?: string) {
    const deliveryRows = gameId
      ? await this.prisma.$queryRaw<
          Array<{
            day: string;
            submitted: bigint;
            fcm_accepted: bigint;
            failed: bigint;
          }>
        >(Prisma.sql`
          SELECT
            to_char((created_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE status NOT IN ('QUEUED', 'CANCELLED')) AS submitted,
            COUNT(*) FILTER (WHERE status = 'FCM_ACCEPTED') AS fcm_accepted,
            COUNT(*) FILTER (WHERE status IN ('FAILED_PERMANENT', 'FAILED_TRANSIENT')) AS failed
          FROM notification_deliveries
          WHERE created_at >= ${from} AND created_at <= ${to} AND game_id = ${gameId}::uuid
          GROUP BY 1
          ORDER BY 1 ASC
        `)
      : await this.prisma.$queryRaw<
          Array<{
            day: string;
            submitted: bigint;
            fcm_accepted: bigint;
            failed: bigint;
          }>
        >(Prisma.sql`
          SELECT
            to_char((created_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE status NOT IN ('QUEUED', 'CANCELLED')) AS submitted,
            COUNT(*) FILTER (WHERE status = 'FCM_ACCEPTED') AS fcm_accepted,
            COUNT(*) FILTER (WHERE status IN ('FAILED_PERMANENT', 'FAILED_TRANSIENT')) AS failed
          FROM notification_deliveries
          WHERE created_at >= ${from} AND created_at <= ${to}
          GROUP BY 1
          ORDER BY 1 ASC
        `);

    const eventRows = gameId
      ? await this.prisma.$queryRaw<
          Array<{ day: string; received: bigint; displayed: bigint; opened: bigint }>
        >(Prisma.sql`
          SELECT
            to_char((occurred_at_utc AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE event_type = 'notification_received') AS received,
            COUNT(*) FILTER (WHERE event_type = 'notification_displayed') AS displayed,
            COUNT(*) FILTER (WHERE event_type = 'notification_opened') AS opened
          FROM notification_events
          WHERE occurred_at_utc >= ${from} AND occurred_at_utc <= ${to} AND game_id = ${gameId}::uuid
          GROUP BY 1
          ORDER BY 1 ASC
        `)
      : await this.prisma.$queryRaw<
          Array<{ day: string; received: bigint; displayed: bigint; opened: bigint }>
        >(Prisma.sql`
          SELECT
            to_char((occurred_at_utc AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE event_type = 'notification_received') AS received,
            COUNT(*) FILTER (WHERE event_type = 'notification_displayed') AS displayed,
            COUNT(*) FILTER (WHERE event_type = 'notification_opened') AS opened
          FROM notification_events
          WHERE occurred_at_utc >= ${from} AND occurred_at_utc <= ${to}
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
      };
      existing.received = Number(r.received);
      existing.displayed = Number(r.displayed);
      existing.opened = Number(r.opened);
      byDay.set(r.day, existing);
    }

    return Array.from(byDay.values()).sort((a, b) => a.day.localeCompare(b.day));
  }
}
