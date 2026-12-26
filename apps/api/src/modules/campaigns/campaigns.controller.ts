import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AuthenticatedAdmin,
  CurrentAdmin,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { getTrustedClientIp } from '../../common/rate-limit/rate-limit.service';
import {
  CreateCampaignDto,
  EstimateTargetDto,
  SendCampaignDto,
  TestCampaignDto,
  UpdateCampaignDto,
} from './campaigns.dto';
import { CampaignsService } from './campaigns.service';

@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly campaignsService: CampaignsService) {}

  @Post('estimate')
  @RequirePermissions('campaigns:read')
  estimate(@Body() dto: EstimateTargetDto) {
    return this.campaignsService.estimate(dto);
  }

  @Post('hygiene-sweep')
  @RequirePermissions('devices:manage')
  runHygieneSweep(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.campaignsService.runHygieneSweep(admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Post()
  @RequirePermissions('campaigns:write')
  create(
    @Body() dto: CreateCampaignDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.campaignsService.create(
      dto,
      admin,
      {
        ip: getTrustedClientIp(req),
        ua: String(req.headers['user-agent'] || ''),
        requestId: req.requestId,
      },
      idempotencyKey,
    );
  }

  @Get()
  @RequirePermissions('campaigns:read')
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('notificationType') notificationType?: string,
    @Query('targetMode') targetMode?: string,
    @Query('gameId') gameId?: string,
    @Query('search') search?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortDir') sortDir?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.campaignsService.list({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      status,
      notificationType,
      targetMode,
      gameId,
      search,
      sortBy,
      sortDir,
      from,
      to,
    });
  }

  @Get(':id')
  @RequirePermissions('campaigns:read')
  findById(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.campaignsService.findById(id);
  }

  @Get(':id/deliveries')
  @RequirePermissions('campaigns:read')
  listDeliveries(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('gameId') gameId?: string,
    @Query('engagement') engagement?: string,
  ) {
    return this.campaignsService.listDeliveries(id, {
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      status,
      gameId,
      engagement,
    });
  }

  @Get(':id/export')
  @RequirePermissions('campaigns:read')
  async exportCsv(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res() res: Response,
  ) {
    const { filename, csv } = await this.campaignsService.exportCampaignCsv(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }

  @Patch(':id')
  @RequirePermissions('campaigns:write')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCampaignDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.campaignsService.update(id, dto, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Post(':id/send')
  @RequirePermissions('campaigns:send')
  sendNow(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SendCampaignDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.campaignsService.sendNow(
      id,
      dto,
      admin,
      {
        ip: getTrustedClientIp(req),
        ua: String(req.headers['user-agent'] || ''),
        requestId: req.requestId,
      },
      res,
    );
  }

  @Post(':id/test')
  @RequirePermissions('campaigns:send')
  sendTest(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: TestCampaignDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.campaignsService.sendTest(id, dto, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Post(':id/cancel')
  @RequirePermissions('campaigns:cancel')
  cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.campaignsService.cancel(id, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Post(':id/retry')
  @RequirePermissions('campaigns:retry')
  retry(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.campaignsService.retry(id, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }
}
