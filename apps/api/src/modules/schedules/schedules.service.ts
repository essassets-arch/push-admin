import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CampaignStatus,
  CampaignTargetMode,
  Prisma,
  ScheduleStatus,
} from '@prisma/client';
import { ADMIN_DEFAULT_TIMEZONE } from '@ess-push/shared';
import type { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { resolveOptionalIstDateRange } from '../../common/date/date-range.util';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { DeliveryService } from '../delivery/delivery.service';
import { SegmentFilterInput, TargetingService } from '../targeting/targeting.service';
import { CreateScheduleDto, UpdateScheduleDto } from './schedules.dto';

interface RequestMeta {
  ip?: string;
  ua?: string;
  requestId?: string;
}

@Injectable()
export class SchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly targetingService: TargetingService,
    private readonly deliveryService: DeliveryService,
    private readonly auditService: AuditService,
  ) {}

  private validateTimezone(tz?: string): string {
    const clean = tz?.trim() || ADMIN_DEFAULT_TIMEZONE;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: clean });
      return clean;
    } catch {
      throw new BadRequestException({
        code: 'INVALID_TIMEZONE',
        message: `Timezone '${clean}' is not a valid IANA timezone.`,
      });
    }
  }

  private parseFutureUtcDate(iso: string): Date {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException({
        code: 'INVALID_SCHEDULE_TIME',
        message: 'Scheduled time must be a valid ISO-8601 timestamp.',
      });
    }
    if (date.getTime() <= Date.now() + 5_000) {
      throw new BadRequestException({
        code: 'SCHEDULE_TIME_IN_PAST',
        message: 'Scheduled time must be in the future.',
      });
    }
    return date;
  }

  async list(params: {
    page?: number;
    limit?: number;
    status?: string;
    gameId?: string;
    search?: string;
    preset?: string;
    from?: string;
    to?: string;
  }) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const range = resolveOptionalIstDateRange(
      { preset: params.preset, from: params.from, to: params.to },
      { includeFullEndDay: true },
    );
    const where: Prisma.ScheduledNotificationWhereInput = {
      campaign: { deletedAt: null },
    };

    if (range) {
      where.scheduledForUtc = { gte: range.from, lte: range.to };
    }
    if (params.status && Object.values(ScheduleStatus).includes(params.status as ScheduleStatus)) {
      where.status = params.status as ScheduleStatus;
    }
    if (params.gameId) {
      where.campaign = {
        deletedAt: null,
        targets: { some: { gameId: params.gameId } },
      };
    }
    if (params.search?.trim()) {
      where.campaign = {
        ...(where.campaign as Prisma.NotificationCampaignWhereInput),
        name: { contains: params.search.trim(), mode: 'insensitive' },
      };
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.scheduledNotification.count({ where }),
      this.prisma.scheduledNotification.findMany({
        where,
        orderBy: { scheduledForUtc: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          campaign: {
            include: {
              targets: {
                include: {
                  game: { select: { id: true, name: true, slug: true, packageId: true } },
                },
              },
              createdBy: { select: { id: true, fullName: true, email: true } },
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

  async create(dto: CreateScheduleDto, admin: AuthenticatedAdmin, meta: RequestMeta) {
    const scheduledForUtc = this.parseFutureUtcDate(dto.scheduledForUtc);
    const displayTimezone = this.validateTimezone(dto.displayTimezone);

    const campaign = await this.prisma.notificationCampaign.findFirst({
      where: { id: dto.campaignId, deletedAt: null },
      include: { targets: true, schedule: true },
    });
    if (!campaign) {
      throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found.' });
    }
    if (campaign.status !== CampaignStatus.DRAFT) {
      throw new ConflictException({
        code: 'CAMPAIGN_NOT_SCHEDULABLE',
        message: 'Only Draft campaigns can be scheduled.',
      });
    }
    if (campaign.schedule) {
      throw new ConflictException({
        code: 'SCHEDULE_ALREADY_EXISTS',
        message: 'This campaign already has a schedule record.',
      });
    }
    if (campaign.targetMode === CampaignTargetMode.ALL_GAMES && !dto.confirmAllGames) {
      throw new BadRequestException({
        code: 'ALL_GAMES_CONFIRMATION_REQUIRED',
        message: 'Scheduling an all-games campaign requires explicit confirmation (confirmAllGames: true).',
      });
    }

    const targetInstallationIds =
      campaign.targetMode === CampaignTargetMode.SPECIFIC_DEVICES &&
      Array.isArray(campaign.targetInstallationIdsJson)
        ? (campaign.targetInstallationIdsJson as unknown[]).filter(
            (v): v is string => typeof v === 'string' && v.trim().length > 0,
          )
        : undefined;

    const freshTarget = await this.targetingService.resolveAndEstimate({
      targetMode: campaign.targetMode,
      gameIds:
        campaign.targetMode === CampaignTargetMode.ALL_GAMES ||
        campaign.targetMode === CampaignTargetMode.SPECIFIC_DEVICES
          ? undefined
          : campaign.targets.map((t) => t.gameId),
      targetInstallationIds,
      topicName: campaign.targets[0]?.topicName ?? undefined,
      segmentFilter: (campaign.segmentFilterJson as SegmentFilterInput | null) ?? null,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.notificationCampaign.update({
        where: { id: campaign.id },
        data: {
          status: CampaignStatus.SCHEDULED,
          estimatedTargetCount: freshTarget.totalEstimatedInstallations,
        },
      });
      return tx.scheduledNotification.create({
        data: {
          campaignId: campaign.id,
          scheduledForUtc,
          displayTimezone,
          status: ScheduleStatus.SCHEDULED,
        },
      });
    });

    const bullmqJobId = await this.deliveryService.enqueueScheduledJob(
      created.id,
      campaign.id,
      scheduledForUtc,
    );

    const finalRecord = await this.prisma.scheduledNotification.update({
      where: { id: created.id },
      data: { bullmqJobId },
      include: {
        campaign: {
          include: {
            targets: {
              include: { game: { select: { id: true, name: true, slug: true } } },
            },
          },
        },
      },
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'SCHEDULE_CREATED',
      resourceType: 'schedule',
      resourceId: finalRecord.id,
      afterJson: {
        campaignId: campaign.id,
        scheduledForUtc: scheduledForUtc.toISOString(),
        displayTimezone,
        bullmqJobId,
      },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return finalRecord;
  }

  async update(
    id: string,
    dto: UpdateScheduleDto,
    admin: AuthenticatedAdmin,
    meta: RequestMeta,
  ) {
    const existing = await this.prisma.scheduledNotification.findUnique({
      where: { id },
      include: { campaign: true },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'SCHEDULE_NOT_FOUND', message: 'Scheduled campaign was not found.' });
    }
    if (existing.status !== ScheduleStatus.SCHEDULED) {
      throw new ConflictException({
        code: 'SCHEDULE_IMMUTABLE',
        message: 'Only pending Scheduled notifications can be rescheduled.',
      });
    }

    const nextDate = dto.scheduledForUtc
      ? this.parseFutureUtcDate(dto.scheduledForUtc)
      : existing.scheduledForUtc;
    const nextTz = dto.displayTimezone
      ? this.validateTimezone(dto.displayTimezone)
      : existing.displayTimezone;

    await this.deliveryService.removeScheduledJob(existing.bullmqJobId);
    const nextJobId = await this.deliveryService.enqueueScheduledJob(
      existing.id,
      existing.campaignId,
      nextDate,
    );

    const updated = await this.prisma.scheduledNotification.update({
      where: { id },
      data: {
        scheduledForUtc: nextDate,
        displayTimezone: nextTz,
        bullmqJobId: nextJobId,
      },
      include: {
        campaign: {
          include: {
            targets: {
              include: { game: { select: { id: true, name: true, slug: true } } },
            },
          },
        },
      },
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'SCHEDULE_UPDATED',
      resourceType: 'schedule',
      resourceId: id,
      beforeJson: {
        scheduledForUtc: existing.scheduledForUtc.toISOString(),
        displayTimezone: existing.displayTimezone,
      },
      afterJson: {
        scheduledForUtc: nextDate.toISOString(),
        displayTimezone: nextTz,
      },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return updated;
  }

  async cancel(id: string, admin: AuthenticatedAdmin, meta: RequestMeta) {
    const existing = await this.prisma.scheduledNotification.findUnique({
      where: { id },
      include: { campaign: true },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'SCHEDULE_NOT_FOUND', message: 'Scheduled campaign was not found.' });
    }
    if (existing.status !== ScheduleStatus.SCHEDULED) {
      throw new ConflictException({
        code: 'SCHEDULE_NOT_CANCELLABLE',
        message: `Schedule in status '${existing.status}' cannot be cancelled.`,
      });
    }

    await this.deliveryService.removeScheduledJob(existing.bullmqJobId);

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.notificationCampaign.update({
        where: { id: existing.campaignId },
        data: { status: CampaignStatus.CANCELLED, cancelledAt: now },
      });
      return tx.scheduledNotification.update({
        where: { id },
        data: { status: ScheduleStatus.CANCELLED, cancelledAt: now },
        include: { campaign: true },
      });
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'SCHEDULE_CANCELLED',
      resourceType: 'schedule',
      resourceId: id,
      beforeJson: { status: existing.status, campaignId: existing.campaignId },
      afterJson: { status: ScheduleStatus.CANCELLED },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return updated;
  }
}
