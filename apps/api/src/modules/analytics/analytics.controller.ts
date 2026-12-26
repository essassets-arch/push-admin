import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  AuthenticatedAdmin,
  CurrentAdmin,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { getTrustedClientIp } from '../../common/rate-limit/rate-limit.service';
import { ImportStoreDownloadsDto } from './analytics.dto';
import { AnalyticsService } from './analytics.service';
import { StoreDownloadsSyncService } from './store-downloads-sync.service';

@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly storeDownloadsSyncService: StoreDownloadsSyncService,
  ) {}

  @Get('overview')
  @RequirePermissions('overview:read')
  getOverview(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getOverview({ preset, from, to });
  }

  @Get('publisher')
  @RequirePermissions('analytics:read')
  getPublisherAnalytics(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('gameId') gameId?: string,
    @Query('platform') platform?: string,
  ) {
    return this.analyticsService.getPublisherAnalytics({
      preset,
      from,
      to,
      gameId,
      platform,
    });
  }

  @Get('store-downloads')
  @RequirePermissions('analytics:read')
  listStoreDownloads(
    @Query('gameId') gameId?: string,
    @Query('platform') platform?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.analyticsService.listStoreDownloads({
      gameId,
      platform,
      from,
      to,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Post('store-downloads/import')
  @RequirePermissions('games:write')
  importStoreDownloads(
    @Body() dto: ImportStoreDownloadsDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.analyticsService.importStoreDownloads(dto, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Get('store-downloads/sync-status')
  @RequirePermissions('analytics:read')
  getStoreDownloadsSyncStatus() {
    return this.storeDownloadsSyncService.getSyncStatus();
  }

  @Post('store-downloads/sync')
  @RequirePermissions('games:write')
  syncStoreDownloadsNow(
    @Query('daysBack') daysBack: string | undefined,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    const parsedDays = daysBack ? Number(daysBack) : 35;
    return this.storeDownloadsSyncService.syncAll(
      { daysBack: Number.isFinite(parsedDays) ? parsedDays : 35 },
      admin,
      {
        ip: getTrustedClientIp(req),
        ua: String(req.headers['user-agent'] || ''),
        requestId: req.requestId,
      },
    );
  }

  @Get('games')
  @RequirePermissions('analytics:read')
  getGames(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('platform') platform?: string,
  ) {
    return this.analyticsService.getGameAnalytics({ preset, from, to, platform });
  }

  @Get('campaigns')
  @RequirePermissions('analytics:read')
  getCampaigns(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('gameId') gameId?: string,
    @Query('platform') platform?: string,
  ) {
    return this.analyticsService.getCampaignAnalytics({
      preset,
      from,
      to,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      gameId,
      platform,
    });
  }

  @Get('deliveries')
  @RequirePermissions('analytics:read')
  getDeliveries(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('gameId') gameId?: string,
    @Query('platform') platform?: string,
  ) {
    return this.analyticsService.getDeliveryAnalytics({
      preset,
      from,
      to,
      gameId,
      platform,
    });
  }
}
