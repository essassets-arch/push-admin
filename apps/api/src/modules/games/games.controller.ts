import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { GameStatus } from '@prisma/client';
import type { Request } from 'express';
import {
  AuthenticatedAdmin,
  CurrentAdmin,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { getTrustedClientIp } from '../../common/rate-limit/rate-limit.service';
import { CreateGameDto, LinkGameFirebaseAppDto, UpdateGameDto } from './games.dto';
import { GamesService } from './games.service';

@Controller('games')
export class GamesController {
  constructor(private readonly gamesService: GamesService) {}

  @Get()
  @RequirePermissions('games:read')
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: GameStatus,
    @Query('targetingEnabled') targetingEnabled?: string,
    @Query('sort') sort?: string,
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.gamesService.list({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      search,
      status,
      targetingEnabled,
      sort,
      preset,
      from,
      to,
    });
  }

  @Post()
  @RequirePermissions('games:write')
  create(
    @Body() dto: CreateGameDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.gamesService.create(dto, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Get(':id')
  @RequirePermissions('games:read')
  getById(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.gamesService.getById(id);
  }

  @Patch(':id')
  @RequirePermissions('games:write')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateGameDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.gamesService.update(id, dto, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Get(':id/statistics')
  @RequirePermissions('games:read')
  getStatistics(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.gamesService.getStatistics(id);
  }

  @Post(':id/firebase-apps')
  @RequirePermissions('games:write')
  linkFirebaseApp(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: LinkGameFirebaseAppDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.gamesService.linkFirebaseApp(id, dto, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Post(':id/sdk-keys/rotate')
  @RequirePermissions('games:write')
  rotateSdkKey(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.gamesService.rotateSdkKey(id, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }
}
