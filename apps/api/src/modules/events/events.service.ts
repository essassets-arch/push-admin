import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedGameContext } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RealtimeAnalyticsService } from '../../common/realtime/realtime-analytics.service';
import { IngestNotificationEventDto } from './events.dto';

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimeAnalytics: RealtimeAnalyticsService,
  ) {}

  /**
   * Deduplicated notification telemetry ingestion (`notification_received`, `notification_displayed`,
   * `notification_opened`, `notification_action_clicked`). Verifies installation & campaign belong to authenticated game.
   */
  async ingest(game: AuthenticatedGameContext, dto: IngestNotificationEventDto) {
    if (game.boundInstallationUuid && game.boundInstallationUuid !== dto.installationUuid.trim()) {
      throw new ForbiddenException({
        code: 'INSTALLATION_SCOPE_VIOLATION',
        message: 'Scoped installation credential does not match the event installationUuid.',
      });
    }
    if (dto.packageName && dto.packageName.trim() !== game.packageId) {
      throw new ForbiddenException({
        code: 'PACKAGE_ID_MISMATCH',
        message: 'Event packageName does not match the authenticated game.',
      });
    }
    const [installation, targetLink] = await Promise.all([
      this.prisma.deviceInstallation.findUnique({
        where: {
          gameId_installationUuid: {
            gameId: game.id,
            installationUuid: dto.installationUuid.trim(),
          },
        },
        select: { id: true, deletedAt: true },
      }),
      this.prisma.notificationTarget.findFirst({
        where: { campaignId: dto.campaignId, gameId: game.id },
        select: { id: true },
      }),
    ]);

    if (!installation || installation.deletedAt !== null) {
      throw new NotFoundException({ code: 'INSTALLATION_NOT_FOUND', message: 'Installation is not registered for this game.' });
    }
    if (!targetLink) {
      throw new BadRequestException({
        code: 'CAMPAIGN_GAME_MISMATCH',
        message: 'Campaign did not target the authenticated game.',
      });
    }

    const dedupeKey = `${dto.campaignId}:${installation.id}:${dto.eventType}`;
    const occurredAtUtc = dto.occurredAtUtc ? new Date(dto.occurredAtUtc) : new Date();
    const mergedMetadata: Record<string, string | number | boolean> = {
      ...(dto.metadata ?? {}),
      ...(dto.notificationId?.trim() ? { notificationId: dto.notificationId.trim() } : {}),
    };

    const created = await this.prisma.notificationEvent.upsert({
      where: { dedupeKey },
      update: {}, // Strictly idempotent — duplicate telemetry events are safely ignored!
      create: {
        dedupeKey,
        campaignId: dto.campaignId,
        gameId: game.id,
        installationId: installation.id,
        eventType: dto.eventType,
        payloadVersion: dto.payloadVersion?.trim() || '1',
        occurredAtUtc,
        metadataJson: mergedMetadata as Prisma.InputJsonValue,
      },
    });

    await this.prisma.deviceInstallation
      .update({ where: { id: installation.id }, data: { lastActivityAt: new Date() } })
      .catch(() => undefined);

    const eventLabel =
      dto.eventType === 'notification_opened' || dto.eventType === 'notification_action_clicked'
        ? 'Notification clicked by player'
        : dto.eventType === 'notification_displayed'
          ? 'Notification shown on device'
          : 'Notification received on device';

    this.realtimeAnalytics.publish({
      eventType: 'telemetry.recorded',
      gameId: game.id,
      campaignId: dto.campaignId,
      summary: eventLabel,
    });

    return {
      recorded: true,
      id: created.id,
      dedupeKey: created.dedupeKey,
      eventType: created.eventType,
    };
  }
}
