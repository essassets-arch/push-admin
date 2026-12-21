import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { AnalyticsService } from './analytics.service';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('overview')
  @RequirePermissions('overview:read')
  getOverview(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getOverview({ preset, from, to });
  }

  @Get('games')
  @RequirePermissions('analytics:read')
  getGames(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getGameAnalytics({ preset, from, to });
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
  ) {
    return this.analyticsService.getCampaignAnalytics({
      preset,
      from,
      to,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      gameId,
    });
  }

  @Get('deliveries')
  @RequirePermissions('analytics:read')
  getDeliveries(
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('gameId') gameId?: string,
  ) {
    return this.analyticsService.getDeliveryAnalytics({ preset, from, to, gameId });
  }
}
