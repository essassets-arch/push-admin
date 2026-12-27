import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AuthenticatedAdmin,
  CurrentAdmin,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { getTrustedClientIp } from '../../common/rate-limit/rate-limit.service';
import { CreateTemplateDto, UpdateTemplateDto } from './templates.dto';
import { TemplatesService } from './templates.service';

@Controller('templates')
export class TemplatesController {
  constructor(private readonly templatesService: TemplatesService) {}

  @Get()
  @RequirePermissions('templates:read')
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('gameId') gameId?: string,
    @Query('language') language?: string,
    @Query('notificationType') notificationType?: string,
    @Query('search') search?: string,
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.templatesService.list({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      gameId,
      language,
      notificationType,
      search,
      preset,
      from,
      to,
    });
  }

  @Post()
  @RequirePermissions('templates:write')
  create(
    @Body() dto: CreateTemplateDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.templatesService.create(dto, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Patch(':id')
  @RequirePermissions('templates:write')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTemplateDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.templatesService.update(id, dto, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Delete(':id')
  @RequirePermissions('templates:write')
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.templatesService.remove(id, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }
}
