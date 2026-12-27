import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  CampaignStatus,
  CampaignTargetMode,
  DeliveryChannel,
  DeliveryStatus,
  Prisma,
  ScheduleStatus,
} from '@prisma/client';
import { Job, Queue, Worker } from 'bullmq';
import type Redis from 'ioredis';
import {
  FCM_MULTICAST_BATCH_SIZE,
  isValidGameTopicForSlug,
} from '@ess-push/shared';
import { appLogger } from '../../common/logger/app-logger';
import { CryptoService } from '../../common/crypto/crypto.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RealtimeAnalyticsService } from '../../common/realtime/realtime-analytics.service';
import { RedisService } from '../../common/redis/redis.service';
import { getAppEnv } from '../../config/env';
import {
  FcmMessagePayload,
  FirebaseMessagingService,
} from '../firebase/firebase-messaging.service';
import { SegmentFilterInput, TargetingService } from '../targeting/targeting.service';

export const QUEUE_CAMPAIGN_SCHEDULER = 'campaign-scheduler';
export const QUEUE_CAMPAIGN_FANOUT = 'campaign-fanout';

interface SchedulerJobData {
  scheduleId: string;
  campaignId: string;
}

interface FanoutJobData {
  campaignId: string;
}

const MAX_TRANSIENT_ATTEMPTS = 4; // 1 initial + up to 3 retries
const PREFLIGHT_DRY_RUN_MAX_RECIPIENTS = 2500;
const TOKEN_HYGIENE_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours

@Injectable()
export class DeliveryService implements OnModuleInit, OnModuleDestroy {
  private schedulerQueue: Queue<SchedulerJobData> | null = null;
  private fanoutQueue: Queue<FanoutJobData> | null = null;
  private schedulerWorker: Worker<SchedulerJobData> | null = null;
  private fanoutWorker: Worker<FanoutJobData> | null = null;
  private workerConnections: Redis[] = [];
  private reconcilerTimer: NodeJS.Timeout | null = null;
  private hygieneTimer: NodeJS.Timeout | null = null;
  private initialHygieneTimeout: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly targetingService: TargetingService,
    private readonly firebaseMessaging: FirebaseMessagingService,
    private readonly cryptoService: CryptoService,
    private readonly realtimeAnalytics: RealtimeAnalyticsService,
  ) {}

  resolveDecryptedPushTarget(inst: {
    identifierType: 'FID' | 'FCM_TOKEN';
    fcmToken: string;
    fcmTokenCiphertext: string | null;
    fcmTokenHash: string;
    firebaseInstallationIdCiphertext: string | null;
    firebaseInstallationIdHash: string | null;
  }): {
    channel: DeliveryChannel;
    identifierType: 'FID' | 'FCM_TOKEN';
    identifier: string;
    identifierHash: string;
  } | null {
    if (inst.identifierType === 'FID') {
      if (!inst.firebaseInstallationIdCiphertext || !inst.firebaseInstallationIdHash) {
        return null;
      }
      return {
        channel: DeliveryChannel.FID,
        identifierType: 'FID',
        identifier: this.cryptoService.decryptAes256Gcm(inst.firebaseInstallationIdCiphertext),
        identifierHash: inst.firebaseInstallationIdHash,
      };
    }

    const tokenValue = inst.fcmTokenCiphertext
      ? this.cryptoService.decryptAes256Gcm(inst.fcmTokenCiphertext)
      : inst.fcmToken && inst.fcmToken !== '[ENCRYPTED]'
        ? inst.fcmToken
        : null;
    if (!tokenValue) return null;

    return {
      channel: DeliveryChannel.TOKEN,
      identifierType: 'FCM_TOKEN',
      identifier: tokenValue,
      identifierHash: inst.fcmTokenHash,
    };
  }

  async onModuleInit(): Promise<void> {
    const env = getAppEnv();
    const baseBullConn = this.redisService.getBullConnection();

    if (baseBullConn && this.redisService.isEnabled) {
      const schedQueueConn = baseBullConn.duplicate({
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      });
      const fanoutQueueConn = baseBullConn.duplicate({
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      });
      this.workerConnections.push(schedQueueConn, fanoutQueueConn);

      this.schedulerQueue = new Queue<SchedulerJobData>(QUEUE_CAMPAIGN_SCHEDULER, {
        connection: schedQueueConn,
        defaultJobOptions: {
          removeOnComplete: { count: 500 },
          removeOnFail: { count: 1000 },
        },
      });

      this.fanoutQueue = new Queue<FanoutJobData>(QUEUE_CAMPAIGN_FANOUT, {
        connection: fanoutQueueConn,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: { count: 500 },
          removeOnFail: { count: 1000 },
        },
      });

      if (env.WORKER_MODE === 'all' || env.WORKER_MODE === 'worker') {
        const schedWorkerConn = baseBullConn.duplicate({
          maxRetriesPerRequest: null,
          enableReadyCheck: false,
        });
        const fanoutWorkerConn = baseBullConn.duplicate({
          maxRetriesPerRequest: null,
          enableReadyCheck: false,
        });
        this.workerConnections.push(schedWorkerConn, fanoutWorkerConn);

        this.schedulerWorker = new Worker<SchedulerJobData>(
          QUEUE_CAMPAIGN_SCHEDULER,
          async (job: Job<SchedulerJobData>) => {
            await this.triggerScheduledCampaign(job.data.scheduleId);
          },
          { connection: schedWorkerConn, concurrency: 2 },
        );

        this.schedulerWorker.on('failed', (job, err) => {
          appLogger.error(
            { jobId: job?.id, err: err.message },
            'BullMQ scheduler job failed',
          );
        });

        this.fanoutWorker = new Worker<FanoutJobData>(
          QUEUE_CAMPAIGN_FANOUT,
          async (job: Job<FanoutJobData>) => {
            await this.processCampaignFanout(job.data.campaignId);
          },
          { connection: fanoutWorkerConn, concurrency: 2 },
        );

        this.fanoutWorker.on('failed', (job, err) => {
          appLogger.error(
            { jobId: job?.id, err: err.message },
            'BullMQ fanout job failed',
          );
        });

        appLogger.info('BullMQ scheduler & fan-out workers initialized.');
      }
    }

    if (
      (env.WORKER_MODE === 'all' || env.WORKER_MODE === 'worker') &&
      env.NODE_ENV !== 'test'
    ) {
      this.reconcilerTimer = setInterval(() => {
        this.reconcileDueSchedules().catch((err) => {
          appLogger.error(
            { err: err instanceof Error ? err.message : String(err) },
            'Schedule reconciler tick error',
          );
        });
      }, 60_000);
      this.reconcilerTimer.unref();

      // Periodic silent FCM validate_only hygiene sweep (prunes uninstalled devices proactively)
      this.hygieneTimer = setInterval(() => {
        this.sweepStaleInstallations().catch((err) => {
          appLogger.error(
            { err: err instanceof Error ? err.message : String(err) },
            'Scheduled FCM token hygiene sweep failed',
          );
        });
      }, TOKEN_HYGIENE_INTERVAL_MS);
      this.hygieneTimer.unref();

      this.initialHygieneTimeout = setTimeout(() => {
        this.sweepStaleInstallations().catch((err) => {
          appLogger.warn(
            { err: err instanceof Error ? err.message : String(err) },
            'Startup FCM token hygiene sweep skipped',
          );
        });
      }, 90_000);
      this.initialHygieneTimeout.unref();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.reconcilerTimer) {
      clearInterval(this.reconcilerTimer);
      this.reconcilerTimer = null;
    }
    if (this.hygieneTimer) {
      clearInterval(this.hygieneTimer);
      this.hygieneTimer = null;
    }
    if (this.initialHygieneTimeout) {
      clearTimeout(this.initialHygieneTimeout);
      this.initialHygieneTimeout = null;
    }
    await this.schedulerWorker?.close().catch(() => undefined);
    await this.fanoutWorker?.close().catch(() => undefined);
    await this.schedulerQueue?.close().catch(() => undefined);
    await this.fanoutQueue?.close().catch(() => undefined);
    for (const conn of this.workerConnections) {
      await conn.quit().catch(() => undefined);
    }
    this.workerConnections = [];
  }

  getQueueStatus() {
    return {
      bullmqActive: this.fanoutQueue !== null && this.schedulerQueue !== null,
      workersActive: this.fanoutWorker !== null && this.schedulerWorker !== null,
    };
  }

  /**
   * Registers or replaces a delayed BullMQ job for a PostgreSQL scheduled_notifications record.
   * PostgreSQL remains the durable source of truth via reconcileDueSchedules().
   */
  async enqueueScheduledJob(
    scheduleId: string,
    campaignId: string,
    scheduledForUtc: Date,
  ): Promise<string | null> {
    if (!this.schedulerQueue) return null;

    const delayMs = Math.max(0, scheduledForUtc.getTime() - Date.now());
    const jobId = `sched_${scheduleId}_${scheduledForUtc.getTime()}`;
    await this.schedulerQueue.add(
      'trigger-schedule',
      { scheduleId, campaignId },
      { jobId, delay: delayMs },
    );
    return jobId;
  }

  async removeScheduledJob(bullmqJobId: string | null | undefined): Promise<void> {
    if (!this.schedulerQueue || !bullmqJobId) return;
    try {
      const existing = await this.schedulerQueue.getJob(bullmqJobId);
      if (existing) {
        await existing.remove();
      }
    } catch (err) {
      appLogger.warn(
        { bullmqJobId, err: err instanceof Error ? err.message : String(err) },
        'Could not remove previous BullMQ schedule job (may have already fired)',
      );
    }
  }

  /**
   * Enqueues immediate fan-out via BullMQ when Redis is active, or executes inline in local non-Redis mode.
   */
  async enqueueCampaignFanout(
    campaignId: string,
    options?: { waitForInline?: boolean },
  ): Promise<{ mode: 'bullmq' | 'inline'; jobId: string | null }> {
    if (this.fanoutQueue && !options?.waitForInline) {
      const jobId = `fanout_${campaignId}`;
      const existing = await this.fanoutQueue.getJob(jobId);
      if (!existing) {
        await this.fanoutQueue.add('fanout', { campaignId }, { jobId });
      }
      return { mode: 'bullmq', jobId };
    }
    await this.processCampaignFanout(campaignId);
    return { mode: 'inline', jobId: null };
  }

  /**
   * Reconciles all due PostgreSQL scheduled_notifications rows (guarantees zero lost schedules on Redis restart).
   */
  async reconcileDueSchedules(): Promise<{ triggered: number }> {
    const locked = await this.redisService.acquireLock('reconcile:schedules', 50);
    if (!locked) return { triggered: 0 };

    let triggered = 0;
    try {
      const due = await this.prisma.scheduledNotification.findMany({
        where: {
          status: ScheduleStatus.SCHEDULED,
          scheduledForUtc: { lte: new Date() },
        },
        orderBy: { scheduledForUtc: 'asc' },
        take: 25,
      });

      for (const sched of due) {
        const fired = await this.triggerScheduledCampaign(sched.id);
        if (fired) triggered += 1;
      }
    } finally {
      await this.redisService.releaseLock('reconcile:schedules');
    }
    return { triggered };
  }

  /**
   * Atomically transitions a due ScheduledNotification from SCHEDULED -> ENQUEUED and starts fan-out.
   */
  async triggerScheduledCampaign(scheduleId: string): Promise<boolean> {
    const claimed = await this.prisma.scheduledNotification.updateMany({
      where: {
        id: scheduleId,
        status: ScheduleStatus.SCHEDULED,
      },
      data: {
        status: ScheduleStatus.ENQUEUED,
      },
    });
    if (claimed.count === 0) return false;

    const schedule = await this.prisma.scheduledNotification.findUnique({
      where: { id: scheduleId },
      include: { campaign: true },
    });
    if (!schedule || schedule.campaign.deletedAt) {
      await this.prisma.scheduledNotification.update({
        where: { id: scheduleId },
        data: { status: ScheduleStatus.CANCELLED, cancelledAt: new Date() },
      });
      return false;
    }

    if (schedule.campaign.status === CampaignStatus.CANCELLED) {
      await this.prisma.scheduledNotification.update({
        where: { id: scheduleId },
        data: { status: ScheduleStatus.CANCELLED, cancelledAt: new Date() },
      });
      return false;
    }

    await this.prisma.notificationCampaign.updateMany({
      where: {
        id: schedule.campaignId,
        status: CampaignStatus.SCHEDULED,
      },
      data: {
        status: CampaignStatus.QUEUED,
        submittedAt: new Date(),
      },
    });

    await this.enqueueCampaignFanout(schedule.campaignId, {
      waitForInline: !this.fanoutQueue,
    });
    return true;
  }

  private buildPayload(
    campaign: {
      id: string;
      notificationType: 'TEXT' | 'IMAGE' | 'IMAGE_URL';
      title: string;
      body: string;
      imageUrl: string | null;
      category: string;
      deepLink: string | null;
      clickUrl: string | null;
      customDataJson: Prisma.JsonValue;
      priority: 'NORMAL' | 'HIGH';
    },
    game: { id: string; slug: string; defaultChannelId: string },
  ): FcmMessagePayload {
    const data: Record<string, string> = {};
    if (
      campaign.customDataJson &&
      typeof campaign.customDataJson === 'object' &&
      !Array.isArray(campaign.customDataJson)
    ) {
      for (const [k, v] of Object.entries(campaign.customDataJson as Record<string, unknown>)) {
        if (v !== null && v !== undefined) {
          data[k] = String(v);
        }
      }
    }
    const effectiveType = campaign.notificationType || 'TEXT';
    const effectiveImageUrl = effectiveType === 'TEXT' ? null : campaign.imageUrl || null;
    const effectiveClickUrl =
      effectiveType === 'IMAGE_URL'
        ? campaign.clickUrl || campaign.deepLink || null
        : effectiveType === 'TEXT'
          ? campaign.deepLink || null
          : null;

    data.campaign_id = campaign.id;
    data.campaignId = campaign.id;
    data.game_id = game.id;
    data.gameId = game.id;
    data.game_slug = game.slug;
    data.category = campaign.category;
    data.notificationType = effectiveType;
    data.notification_type = effectiveType;
    data.payload_version = '1';
    data.schemaVersion = '1';
    if (effectiveImageUrl) {
      data.image_url = effectiveImageUrl;
      data.imageUrl = effectiveImageUrl;
    }
    if (effectiveClickUrl) {
      data.click_url = effectiveClickUrl;
      data.clickUrl = effectiveClickUrl;
      data.deep_link = effectiveClickUrl;
      data.deepLink = effectiveClickUrl;
    }

    return {
      notificationType: effectiveType,
      title: campaign.title,
      body: campaign.body,
      imageUrl: effectiveImageUrl,
      clickUrl: effectiveClickUrl,
      channelId: game.defaultChannelId,
      priority: campaign.priority,
      data,
    };
  }

  /**
   * Executes idempotent fan-out & FCM batch delivery for a campaign.
   * Respects cancellation checks, 500-token FCM batch limit, automatic unregistered token cleanup,
   * and permanent vs transient error classification.
   */
  async processCampaignFanout(campaignId: string): Promise<void> {
    const lockKey = `campaign:fanout:${campaignId}`;
    const locked = await this.redisService.acquireLock(lockKey, 300);
    if (!locked) return;

    try {
      const campaign = await this.prisma.notificationCampaign.findFirst({
        where: { id: campaignId, deletedAt: null },
        include: {
          targets: {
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
          },
          schedule: true,
        },
      });

      if (!campaign) return;
      if (
        campaign.status === CampaignStatus.CANCELLED ||
        campaign.status === CampaignStatus.COMPLETED
      ) {
        return;
      }

      await this.prisma.notificationCampaign.update({
        where: { id: campaign.id },
        data: {
          status: CampaignStatus.PROCESSING,
          submittedAt: campaign.submittedAt ?? new Date(),
        },
      });

      if (campaign.targetMode === CampaignTargetMode.TOPIC) {
        for (const target of campaign.targets) {
          if (await this.isCampaignCancelled(campaign.id)) break;
          if (!target.topicName || !target.game.targetingEnabled) continue;
          if (!isValidGameTopicForSlug(target.topicName, target.game.slug)) {
            appLogger.warn(
              { campaignId: campaign.id, topicName: target.topicName, gameSlug: target.game.slug },
              'Skipping topic target failing namespace verification',
            );
            continue;
          }

          const deliveryKey = `${campaign.id}:topic:${target.gameId}:${target.topicName}:0`;
          await this.prisma.notificationDelivery.createMany({
            data: [
              {
                deliveryKey,
                campaignId: campaign.id,
                gameId: target.gameId,
                installationId: null,
                deliveryChannel: DeliveryChannel.TOPIC,
                topicName: target.topicName,
                status: DeliveryStatus.QUEUED,
                attemptCount: 0,
              },
            ],
            skipDuplicates: true,
          });

          const row = await this.prisma.notificationDelivery.findUnique({
            where: { deliveryKey },
          });
          if (!row || row.status !== DeliveryStatus.QUEUED) continue;

          await this.prisma.notificationDelivery.update({
            where: { id: row.id },
            data: { status: DeliveryStatus.SUBMITTED, attemptCount: { increment: 1 } },
          });

          const payload = this.buildPayload(campaign, target.game);
          const result = await this.firebaseMessaging.sendTopic(target.topicName, payload);

          if (result.success) {
            await this.prisma.notificationDelivery.update({
              where: { id: row.id },
              data: {
                status: DeliveryStatus.FCM_ACCEPTED,
                fcmMessageId: result.messageId ?? null,
                sentAt: new Date(),
                errorCode: null,
                errorMessage: null,
              },
            });
          } else {
            const nextStatus =
              result.failureClass === 'TRANSIENT'
                ? DeliveryStatus.FAILED_TRANSIENT
                : DeliveryStatus.FAILED_PERMANENT;
            await this.prisma.notificationDelivery.update({
              where: { id: row.id },
              data: {
                status: nextStatus,
                errorCode: result.errorCode?.slice(0, 128) ?? 'messaging/unknown-error',
                errorMessage: result.errorMessage?.slice(0, 500) ?? 'FCM topic delivery failed',
              },
            });
          }
        }
      } else {
        const segmentFilter =
          campaign.segmentFilterJson &&
          typeof campaign.segmentFilterJson === 'object' &&
          !Array.isArray(campaign.segmentFilterJson)
            ? (campaign.segmentFilterJson as SegmentFilterInput)
            : null;
        const onlyInstallationIds =
          campaign.targetMode === CampaignTargetMode.SPECIFIC_DEVICES &&
          Array.isArray(campaign.targetInstallationIdsJson)
            ? (campaign.targetInstallationIdsJson as unknown[]).filter(
                (v): v is string => typeof v === 'string' && v.trim().length > 0,
              )
            : null;

        let preFlightCheckedCount = 0;

        for (const target of campaign.targets) {
          if (await this.isCampaignCancelled(campaign.id)) break;
          const activeAppIds = target.game.firebaseLinks
            .filter((l) => l.firebaseAndroidApp.active)
            .map((l) => l.firebaseAndroidAppId);
          if (
            !target.game.targetingEnabled ||
            target.game.deletedAt ||
            activeAppIds.length === 0
          ) {
            continue;
          }

          const payload = this.buildPayload(campaign, target.game);

          for await (const batch of this.targetingService.iterateGameInstallationsInBatches(
            target.gameId,
            activeAppIds,
            segmentFilter,
            FCM_MULTICAST_BATCH_SIZE,
            onlyInstallationIds,
          )) {
            if (await this.isCampaignCancelled(campaign.id)) break;

            const resolvedByInstId = new Map<
              string,
              {
                channel: DeliveryChannel;
                identifierType: 'FID' | 'FCM_TOKEN';
                identifier: string;
                identifierHash: string;
              }
            >();
            for (const inst of batch) {
              const targetInfo = this.resolveDecryptedPushTarget(inst);
              if (targetInfo) {
                resolvedByInstId.set(inst.id, targetInfo);
              }
            }

            // Pre-send silent FCM validate_only check prunes already-uninstalled/invalid
            // devices BEFORE creating delivery rows (bounded to avoid doubling RPCs at massive scale).
            let prunedIds = new Set<string>();
            if (
              this.firebaseMessaging.canRunDryRunValidation() &&
              preFlightCheckedCount < PREFLIGHT_DRY_RUN_MAX_RECIPIENTS &&
              resolvedByInstId.size > 0
            ) {
              prunedIds = await this.pruneStaleTargetsViaDryRun(resolvedByInstId);
              preFlightCheckedCount += resolvedByInstId.size;
              if (prunedIds.size > 0) {
                appLogger.info(
                  {
                    campaignId: campaign.id,
                    gameId: target.gameId,
                    prunedCount: prunedIds.size,
                  },
                  'Pre-send silent FCM hygiene pruned uninstalled/invalid subscriptions before delivery.',
                );
              }
            }

            // Record pre-flight skipped recipients explicitly as CANCELLED (PREFLIGHT_PRUNED_UNREGISTERED)
            // so every targeted recipient in the campaign snapshot reconciles 100% cleanly.
            if (prunedIds.size > 0) {
              const skippedRowsInput = batch
                .filter((inst) => resolvedByInstId.has(inst.id) && prunedIds.has(inst.id))
                .map((inst) => ({
                  deliveryKey: `${campaign.id}:${inst.id}:0`,
                  campaignId: campaign.id,
                  gameId: target.gameId,
                  installationId: inst.id,
                  deliveryChannel: resolvedByInstId.get(inst.id)!.channel,
                  status: DeliveryStatus.CANCELLED,
                  errorCode: 'PREFLIGHT_PRUNED_UNREGISTERED',
                  errorMessage: 'Skipped before send: silent pre-flight validation confirmed unregistered/invalid token.',
                  attemptCount: 0,
                }));
              if (skippedRowsInput.length > 0) {
                await this.prisma.notificationDelivery.createMany({
                  data: skippedRowsInput,
                  skipDuplicates: true,
                });
              }
            }

            const deliveryRowsInput = batch
              .filter((inst) => resolvedByInstId.has(inst.id) && !prunedIds.has(inst.id))
              .map((inst) => ({
                deliveryKey: `${campaign.id}:${inst.id}:0`,
                campaignId: campaign.id,
                gameId: target.gameId,
                installationId: inst.id,
                deliveryChannel: resolvedByInstId.get(inst.id)!.channel,
                status: DeliveryStatus.QUEUED,
                attemptCount: 0,
              }));

            if (deliveryRowsInput.length === 0) continue;

            await this.prisma.notificationDelivery.createMany({
              data: deliveryRowsInput,
              skipDuplicates: true,
            });

            const pendingDeliveries = await this.prisma.notificationDelivery.findMany({
              where: {
                deliveryKey: { in: deliveryRowsInput.map((d) => d.deliveryKey) },
                status: DeliveryStatus.QUEUED,
              },
            });

            if (pendingDeliveries.length === 0) continue;

            // Strictly split FID targets vs legacy FCM Token targets so they are NEVER mixed!
            const fidBatch: Array<{
              deliveryId: string;
              installationId: string;
              identifier: string;
              identifierHash: string;
            }> = [];
            const tokenBatch: Array<{
              deliveryId: string;
              installationId: string;
              identifier: string;
              identifierHash: string;
            }> = [];

            for (const d of pendingDeliveries) {
              if (!d.installationId) continue;
              const info = resolvedByInstId.get(d.installationId);
              if (!info) continue;
              const entry = {
                deliveryId: d.id,
                installationId: d.installationId,
                identifier: info.identifier,
                identifierHash: info.identifierHash,
              };
              if (info.identifierType === 'FID') {
                fidBatch.push(entry);
              } else {
                tokenBatch.push(entry);
              }
            }

            if (fidBatch.length > 0) {
              await this.executeDirectDeliveryBatch('FID', fidBatch, payload);
            }
            if (tokenBatch.length > 0) {
              await this.executeDirectDeliveryBatch('FCM_TOKEN', tokenBatch, payload);
            }
          }
        }
      }

      await this.recomputeCampaignTotalsAndStatus(campaign.id);
    } catch (err) {
      appLogger.error(
        { campaignId, err: err instanceof Error ? err.message : String(err) },
        'Campaign fan-out encountered an unhandled error',
      );
      await this.prisma.notificationCampaign
        .updateMany({
          where: { id: campaignId, status: { not: CampaignStatus.CANCELLED } },
          data: { status: CampaignStatus.FAILED },
        })
        .catch(() => undefined);
      throw err;
    } finally {
      await this.redisService.releaseLock(lockKey);
    }
  }

  /**
   * Silently validates a resolved batch against FCM HTTP v1 `validate_only: true`,
   * marking strictly confirmed UNREGISTERED/INVALID installations in PostgreSQL
   * without sending any visible notification to devices.
   */
  private async pruneStaleTargetsViaDryRun(
    resolvedByInstId: Map<
      string,
      {
        channel: DeliveryChannel;
        identifierType: 'FID' | 'FCM_TOKEN';
        identifier: string;
        identifierHash: string;
      }
    >,
  ): Promise<Set<string>> {
    const prunedIds = new Set<string>();
    const fidEntries: Array<{ installationId: string; identifier: string; identifierHash: string }> =
      [];
    const tokenEntries: Array<{ installationId: string; identifier: string; identifierHash: string }> =
      [];

    for (const [installationId, info] of resolvedByInstId.entries()) {
      const entry = {
        installationId,
        identifier: info.identifier,
        identifierHash: info.identifierHash,
      };
      if (info.identifierType === 'FID') {
        fidEntries.push(entry);
      } else {
        tokenEntries.push(entry);
      }
    }

    const dbUpdates: Prisma.PrismaPromise<unknown>[] = [];

    if (fidEntries.length > 0) {
      const results = await this.firebaseMessaging.validateFidMulticast(
        fidEntries.map((e) => e.identifier),
      );
      for (let i = 0; i < fidEntries.length; i++) {
        const res = results[i];
        if (res && !res.success && res.failureClass === 'PERMANENT_TOKEN' && res.tokenInvalidationStatus) {
          const item = fidEntries[i];
          prunedIds.add(item.installationId);
          dbUpdates.push(
            this.prisma.deviceInstallation.updateMany({
              where: {
                id: item.installationId,
                firebaseInstallationIdHash: item.identifierHash,
              },
              data: { tokenStatus: res.tokenInvalidationStatus },
            }),
          );
        }
      }
    }

    if (tokenEntries.length > 0) {
      const results = await this.firebaseMessaging.validateTokenMulticast(
        tokenEntries.map((e) => e.identifier),
      );
      for (let i = 0; i < tokenEntries.length; i++) {
        const res = results[i];
        if (res && !res.success && res.failureClass === 'PERMANENT_TOKEN' && res.tokenInvalidationStatus) {
          const item = tokenEntries[i];
          prunedIds.add(item.installationId);
          dbUpdates.push(
            this.prisma.deviceInstallation.updateMany({
              where: {
                id: item.installationId,
                fcmTokenHash: item.identifierHash,
              },
              data: { tokenStatus: res.tokenInvalidationStatus },
            }),
          );
        }
      }
    }

    if (dbUpdates.length > 0) {
      await this.prisma.$transaction(dbUpdates);
    }

    return prunedIds;
  }

  /**
   * Periodic silent FCM validate_only sweep across active VALID subscriptions.
   * Keeps subscriber counts accurate and eliminates avoidable failures on future campaigns.
   */
  async sweepStaleInstallations(): Promise<{ checked: number; pruned: number }> {
    if (!this.firebaseMessaging.canRunDryRunValidation()) {
      return { checked: 0, pruned: 0 };
    }

    const locked = await this.redisService.acquireLock('hygiene:tokens', 300);
    if (!locked) {
      return { checked: 0, pruned: 0 };
    }

    let checked = 0;
    let pruned = 0;
    try {
      let cursorId: string | undefined;
      while (true) {
        const batch = await this.prisma.deviceInstallation.findMany({
          where: {
            deletedAt: null,
            status: 'ACTIVE',
            tokenStatus: 'VALID',
          },
          orderBy: { id: 'asc' },
          take: FCM_MULTICAST_BATCH_SIZE,
          ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
          select: {
            id: true,
            identifierType: true,
            fcmToken: true,
            fcmTokenCiphertext: true,
            fcmTokenHash: true,
            firebaseInstallationIdCiphertext: true,
            firebaseInstallationIdHash: true,
          },
        });

        if (batch.length === 0) break;
        cursorId = batch[batch.length - 1].id;

        const resolvedByInstId = new Map<
          string,
          {
            channel: DeliveryChannel;
            identifierType: 'FID' | 'FCM_TOKEN';
            identifier: string;
            identifierHash: string;
          }
        >();
        for (const inst of batch) {
          const targetInfo = this.resolveDecryptedPushTarget(inst);
          if (targetInfo) {
            resolvedByInstId.set(inst.id, targetInfo);
          }
        }

        if (resolvedByInstId.size > 0) {
          checked += resolvedByInstId.size;
          const prunedIds = await this.pruneStaleTargetsViaDryRun(resolvedByInstId);
          pruned += prunedIds.size;
        }

        if (batch.length < FCM_MULTICAST_BATCH_SIZE) break;
      }

      if (pruned > 0) {
        appLogger.info(
          { checked, pruned },
          'Periodic silent FCM hygiene sweep pruned uninstalled/invalid subscriptions.',
        );
        this.realtimeAnalytics.publish({
          eventType: 'installation.updated',
          summary: `Background hygiene pruned ${pruned} uninstalled subscription(s)`,
        });
      }
      return { checked, pruned };
    } finally {
      await this.redisService.releaseLock('hygiene:tokens');
    }
  }

  /**
   * Executes one <= 500 recipient FCM multicast batch strictly typed as either FID (`fids[]`)
   * or legacy FCM Token (`tokens[]`), mapping every per-recipient result atomically.
   */
  private async executeDirectDeliveryBatch(
    mode: 'FID' | 'FCM_TOKEN',
    items: Array<{
      deliveryId: string;
      installationId: string;
      identifier: string;
      identifierHash: string;
    }>,
    payload: FcmMessagePayload,
  ): Promise<void> {
    if (items.length === 0) return;

    await this.prisma.notificationDelivery.updateMany({
      where: { id: { in: items.map((i) => i.deliveryId) } },
      data: {
        status: DeliveryStatus.SUBMITTED,
        attemptCount: { increment: 1 },
      },
    });

    const identifiers = items.map((i) => i.identifier);
    const results =
      mode === 'FID'
        ? await this.firebaseMessaging.sendFidMulticast(identifiers, payload)
        : await this.firebaseMessaging.sendMulticast(identifiers, payload);

    const now = new Date();
    const updates: Prisma.PrismaPromise<unknown>[] = [];

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const res = results[idx] ?? {
        success: false,
        errorCode: 'messaging/unknown-error',
        errorMessage: 'Missing per-recipient response from FCM transport',
        failureClass: 'TRANSIENT' as const,
      };

      if (res.success) {
        updates.push(
          this.prisma.notificationDelivery.update({
            where: { id: item.deliveryId },
            data: {
              status: DeliveryStatus.FCM_ACCEPTED,
              fcmMessageId: res.messageId ?? null,
              sentAt: now,
              errorCode: null,
              errorMessage: null,
            },
          }),
        );
      } else {
        const nextStatus =
          res.failureClass === 'TRANSIENT'
            ? DeliveryStatus.FAILED_TRANSIENT
            : DeliveryStatus.FAILED_PERMANENT;

        updates.push(
          this.prisma.notificationDelivery.update({
            where: { id: item.deliveryId },
            data: {
              status: nextStatus,
              errorCode: res.errorCode?.slice(0, 128) ?? 'messaging/unknown-error',
              errorMessage: res.errorMessage?.slice(0, 500) ?? 'FCM send failed',
            },
          }),
        );

        if (res.failureClass === 'PERMANENT_TOKEN' && res.tokenInvalidationStatus) {
          updates.push(
            this.prisma.deviceInstallation.updateMany({
              where: {
                id: item.installationId,
                ...(mode === 'FID'
                  ? { firebaseInstallationIdHash: item.identifierHash }
                  : { fcmTokenHash: item.identifierHash }),
              },
              data: {
                tokenStatus: res.tokenInvalidationStatus,
              },
            }),
          );
        }
      }
    }

    await this.prisma.$transaction(updates);
  }

  /**
   * Safe idempotent retry for ONLY eligible FAILED_TRANSIENT deliveries.
   * Never retries FAILED_PERMANENT or already FCM_ACCEPTED deliveries.
   */
  async retryFailedDeliveries(campaignId: string): Promise<{
    retriedCount: number;
    skippedPermanentOrIneligible: number;
    campaignStatus: CampaignStatus;
  }> {
    const lockKey = `campaign:retry:${campaignId}`;
    const locked = await this.redisService.acquireLock(lockKey, 180);
    if (!locked) {
      throw new Error('RETRY_ALREADY_IN_PROGRESS');
    }

    try {
      const campaign = await this.prisma.notificationCampaign.findFirst({
        where: { id: campaignId, deletedAt: null },
      });
      if (!campaign) {
        throw new Error('CAMPAIGN_NOT_FOUND');
      }

      const supersededRows = await this.prisma.notificationDelivery.findMany({
        where: { campaignId, retryOfDeliveryId: { not: null } },
        select: { retryOfDeliveryId: true },
      });
      const supersededIds = new Set(
        supersededRows
          .map((r) => r.retryOfDeliveryId)
          .filter((v): v is string => Boolean(v)),
      );

      const transientFailures = await this.prisma.notificationDelivery.findMany({
        where: {
          campaignId,
          status: DeliveryStatus.FAILED_TRANSIENT,
        },
        include: {
          game: true,
          installation: true,
        },
      });

      const eligible = transientFailures.filter((d) => {
        if (supersededIds.has(d.id)) return false;
        if (d.attemptCount >= MAX_TRANSIENT_ATTEMPTS) return false;
        if (!d.game.targetingEnabled || d.game.deletedAt) return false;
        if (d.deliveryChannel === DeliveryChannel.TOKEN || d.deliveryChannel === DeliveryChannel.FID) {
          if (
            !d.installation ||
            d.installation.deletedAt ||
            d.installation.status !== 'ACTIVE' ||
            d.installation.tokenStatus !== 'VALID'
          ) {
            return false;
          }
        }
        return true;
      });

      const skippedPermanentOrIneligible = transientFailures.length - eligible.length;
      if (eligible.length === 0) {
        const summary = await this.recomputeCampaignTotalsAndStatus(campaignId);
        return {
          retriedCount: 0,
          skippedPermanentOrIneligible,
          campaignStatus: summary.status,
        };
      }

      await this.prisma.notificationCampaign.update({
        where: { id: campaignId },
        data: { status: CampaignStatus.PROCESSING },
      });

      // Group eligible token deliveries by gameId to preserve game channel/slug payloads
      const tokenByGame = new Map<string, typeof eligible>();
      const topicDeliveries: typeof eligible = [];

      for (const d of eligible) {
        if (d.deliveryChannel === DeliveryChannel.TOPIC) {
          topicDeliveries.push(d);
        } else {
          const list = tokenByGame.get(d.gameId) ?? [];
          list.push(d);
          tokenByGame.set(d.gameId, list);
        }
      }

      let retriedCount = 0;

      for (const d of topicDeliveries) {
        if (!d.topicName) continue;
        const nextAttempt = d.attemptCount + 1;
        const deliveryKey = `${campaignId}:topic:${d.gameId}:${d.topicName}:retry:${nextAttempt}:${d.id.slice(0, 8)}`;
        const created = await this.prisma.notificationDelivery.create({
          data: {
            deliveryKey,
            campaignId,
            gameId: d.gameId,
            installationId: null,
            deliveryChannel: DeliveryChannel.TOPIC,
            topicName: d.topicName,
            status: DeliveryStatus.SUBMITTED,
            attemptCount: nextAttempt,
            retryOfDeliveryId: d.id,
          },
        });
        const payload = this.buildPayload(campaign, d.game);
        const result = await this.firebaseMessaging.sendTopic(d.topicName, payload);
        await this.prisma.notificationDelivery.update({
          where: { id: created.id },
          data: result.success
            ? {
                status: DeliveryStatus.FCM_ACCEPTED,
                fcmMessageId: result.messageId ?? null,
                sentAt: new Date(),
              }
            : {
                status:
                  result.failureClass === 'TRANSIENT'
                    ? DeliveryStatus.FAILED_TRANSIENT
                    : DeliveryStatus.FAILED_PERMANENT,
                errorCode: result.errorCode?.slice(0, 128) ?? 'messaging/unknown-error',
                errorMessage: result.errorMessage?.slice(0, 500) ?? 'Retry failed',
              },
        });
        retriedCount += 1;
      }

      for (const [, gameDeliveries] of tokenByGame.entries()) {
        const game = gameDeliveries[0].game;
        const payload = this.buildPayload(campaign, game);

        for (let offset = 0; offset < gameDeliveries.length; offset += FCM_MULTICAST_BATCH_SIZE) {
          const slice = gameDeliveries.slice(offset, offset + FCM_MULTICAST_BATCH_SIZE);
          const fidBatchInput: Array<{
            deliveryId: string;
            installationId: string;
            identifier: string;
            identifierHash: string;
          }> = [];
          const tokenBatchInput: Array<{
            deliveryId: string;
            installationId: string;
            identifier: string;
            identifierHash: string;
          }> = [];

          for (const orig of slice) {
            if (!orig.installation) continue;
            const resolved = this.resolveDecryptedPushTarget(orig.installation);
            if (!resolved) continue;

            const nextAttempt = orig.attemptCount + 1;
            const deliveryKey = `${campaignId}:${orig.installationId}:retry:${nextAttempt}:${orig.id.slice(0, 8)}`;
            const retryRow = await this.prisma.notificationDelivery.upsert({
              where: { deliveryKey },
              update: {},
              create: {
                deliveryKey,
                campaignId,
                gameId: orig.gameId,
                installationId: orig.installationId,
                deliveryChannel: resolved.channel,
                status: DeliveryStatus.QUEUED,
                attemptCount: orig.attemptCount,
                retryOfDeliveryId: orig.id,
              },
            });
            if (retryRow.status === DeliveryStatus.QUEUED) {
              const entry = {
                deliveryId: retryRow.id,
                installationId: orig.installation.id,
                identifier: resolved.identifier,
                identifierHash: resolved.identifierHash,
              };
              if (resolved.identifierType === 'FID') {
                fidBatchInput.push(entry);
              } else {
                tokenBatchInput.push(entry);
              }
            }
          }

          if (fidBatchInput.length > 0) {
            await this.executeDirectDeliveryBatch('FID', fidBatchInput, payload);
            retriedCount += fidBatchInput.length;
          }
          if (tokenBatchInput.length > 0) {
            await this.executeDirectDeliveryBatch('FCM_TOKEN', tokenBatchInput, payload);
            retriedCount += tokenBatchInput.length;
          }
        }
      }

      const summary = await this.recomputeCampaignTotalsAndStatus(campaignId);
      return {
        retriedCount,
        skippedPermanentOrIneligible,
        campaignStatus: summary.status,
      };
    } finally {
      await this.redisService.releaseLock(lockKey);
    }
  }

  private async isCampaignCancelled(campaignId: string): Promise<boolean> {
    const c = await this.prisma.notificationCampaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    });
    return c?.status === CampaignStatus.CANCELLED;
  }

  /**
   * Computes honest campaign counts from latest delivery attempts (excluding superseded retried rows)
   * and finalizes campaign + linked schedule status.
   */
  async recomputeCampaignTotalsAndStatus(campaignId: string): Promise<{
    status: CampaignStatus;
    submittedCount: number;
    fcmAcceptedCount: number;
    failedCount: number;
  }> {
    const campaign = await this.prisma.notificationCampaign.findUnique({
      where: { id: campaignId },
      select: { id: true, status: true },
    });
    if (!campaign) {
      return {
        status: CampaignStatus.FAILED,
        submittedCount: 0,
        fcmAcceptedCount: 0,
        failedCount: 0,
      };
    }

    const allDeliveries = await this.prisma.notificationDelivery.findMany({
      where: { campaignId },
      select: { id: true, status: true, retryOfDeliveryId: true },
    });

    const superseded = new Set(
      allDeliveries
        .map((d) => d.retryOfDeliveryId)
        .filter((v): v is string => Boolean(v)),
    );

    const latestDeliveries = allDeliveries.filter((d) => !superseded.has(d.id));

    let submittedCount = 0;
    let fcmAcceptedCount = 0;
    let failedCount = 0;

    for (const d of latestDeliveries) {
      if (d.status !== DeliveryStatus.QUEUED && d.status !== DeliveryStatus.CANCELLED) {
        submittedCount += 1;
      }
      if (d.status === DeliveryStatus.FCM_ACCEPTED) {
        fcmAcceptedCount += 1;
      } else if (
        d.status === DeliveryStatus.FAILED_TRANSIENT ||
        d.status === DeliveryStatus.FAILED_PERMANENT
      ) {
        failedCount += 1;
      }
    }

    let finalStatus = campaign.status;
    if (campaign.status !== CampaignStatus.CANCELLED) {
      if (submittedCount === 0) {
        finalStatus = CampaignStatus.COMPLETED;
      } else if (failedCount === 0) {
        finalStatus = CampaignStatus.COMPLETED;
      } else if (fcmAcceptedCount > 0) {
        finalStatus = CampaignStatus.PARTIALLY_FAILED;
      } else {
        finalStatus = CampaignStatus.FAILED;
      }
    }

    await this.prisma.notificationCampaign.update({
      where: { id: campaignId },
      data: {
        submittedCount,
        fcmAcceptedCount,
        failedCount,
        status: finalStatus,
        ...(finalStatus !== CampaignStatus.CANCELLED ? { completedAt: new Date() } : {}),
      },
    });

    await this.prisma.scheduledNotification.updateMany({
      where: { campaignId, status: ScheduleStatus.ENQUEUED },
      data: {
        status:
          finalStatus === CampaignStatus.CANCELLED
            ? ScheduleStatus.CANCELLED
            : ScheduleStatus.EXECUTED,
        executedAt: finalStatus === CampaignStatus.CANCELLED ? null : new Date(),
      },
    });

    this.realtimeAnalytics.publish({
      eventType: 'delivery.updated',
      campaignId,
      summary: `Campaign delivery updated (${fcmAcceptedCount} accepted, ${failedCount} failed)`,
    });

    return {
      status: finalStatus,
      submittedCount,
      fcmAcceptedCount,
      failedCount,
    };
  }
}
