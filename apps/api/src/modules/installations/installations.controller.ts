import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  AppPlatform,
  AttestationStatus,
  InstallationStatus,
  PermissionStatus,
  RegistrationIdentifierType,
  TokenStatus,
} from '@prisma/client';
import type { Request } from 'express';
import {
  AuthenticatedAdmin,
  AuthenticatedGameContext,
  CurrentAdmin,
  CurrentGame,
  GameHmacAuth,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { GameHmacGuard } from '../../common/guards/game-hmac.guard';
import { getTrustedClientIp } from '../../common/rate-limit/rate-limit.service';
import {
  AdminToggleInstallationDto,
  HeartbeatInstallationDto,
  RefreshTokenDto,
  RegisterInstallationDto,
  RevokeInstallationDto,
  SyncTopicsDto,
} from './installations.dto';
import { InstallationsService } from './installations.service';

@Controller('installations')
export class InstallationsController {
  constructor(private readonly installationsService: InstallationsService) {}

  // --- Unity Game Client Endpoints (App Check / Scoped Credential / Signed HMAC) ---

  @Post('register')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  @HttpCode(200)
  register(@CurrentGame() game: AuthenticatedGameContext, @Body() dto: RegisterInstallationDto) {
    return this.installationsService.register(game, dto);
  }

  @Post('refresh')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  @HttpCode(200)
  refresh(@CurrentGame() game: AuthenticatedGameContext, @Body() dto: RefreshTokenDto) {
    return this.installationsService.refreshToken(game, dto);
  }

  @Patch('token')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  refreshToken(@CurrentGame() game: AuthenticatedGameContext, @Body() dto: RefreshTokenDto) {
    return this.installationsService.refreshToken(game, dto);
  }

  @Post('heartbeat')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  @HttpCode(200)
  heartbeat(@CurrentGame() game: AuthenticatedGameContext, @Body() dto: HeartbeatInstallationDto) {
    return this.installationsService.heartbeat(game, dto);
  }

  @Post('unregister')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  @HttpCode(200)
  unregisterByClient(
    @CurrentGame() game: AuthenticatedGameContext,
    @Body() dto: RevokeInstallationDto,
  ) {
    return this.installationsService.revokeByClient(game, dto);
  }

  @Post('revoke')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  @HttpCode(200)
  revokeByClient(@CurrentGame() game: AuthenticatedGameContext, @Body() dto: RevokeInstallationDto) {
    return this.installationsService.revokeByClient(game, dto);
  }

  @Get('status')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  getClientStatus(
    @CurrentGame() game: AuthenticatedGameContext,
    @Query('installationUuid') installationUuid?: string,
  ) {
    return this.installationsService.getClientStatus(game, installationUuid);
  }

  @Post('topics/sync')
  @GameHmacAuth()
  @UseGuards(GameHmacGuard)
  @HttpCode(200)
  syncTopics(@CurrentGame() game: AuthenticatedGameContext, @Body() dto: SyncTopicsDto) {
    return this.installationsService.syncTopics(game, dto);
  }

  // --- Admin Panel Endpoints (Masked Identifiers ONLY) ---

  @Get()
  @RequirePermissions('devices:read')
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('gameId') gameId?: string,
    @Query('platform') platform?: AppPlatform,
    @Query('appVersion') appVersion?: string,
    @Query('status') status?: InstallationStatus,
    @Query('tokenStatus') tokenStatus?: TokenStatus,
    @Query('permissionStatus') permissionStatus?: PermissionStatus,
    @Query('eligibility') eligibility?: string,
    @Query('identifierType') identifierType?: RegistrationIdentifierType,
    @Query('attestationStatus') attestationStatus?: AttestationStatus,
    @Query('onlyStale') onlyStale?: string,
    @Query('onlyDuplicates') onlyDuplicates?: string,
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.installationsService.listForAdmin({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      search,
      gameId,
      platform,
      appVersion,
      status,
      tokenStatus,
      permissionStatus,
      eligibility,
      identifierType,
      attestationStatus,
      onlyStale: onlyStale === 'true',
      onlyDuplicates: onlyDuplicates === 'true',
      preset,
      from,
      to,
    });
  }

  @Get('summary')
  @RequirePermissions('devices:read')
  getAdminSummary(
    @Query('gameId') gameId?: string,
    @Query('platform') platform?: AppPlatform,
    @Query('appVersion') appVersion?: string,
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.installationsService.getSummaryForAdmin({
      gameId,
      platform,
      appVersion,
      preset,
      from,
      to,
    });
  }

  @Get(':id')
  @RequirePermissions('devices:read')
  getById(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.installationsService.getByIdForAdmin(id);
  }

  @Patch(':id/disable')
  @RequirePermissions('devices:manage')
  toggleDisable(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdminToggleInstallationDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.installationsService.adminSetStatus(
      id,
      dto.disabled ? InstallationStatus.DISABLED : InstallationStatus.ACTIVE,
      admin,
      { ip: getTrustedClientIp(req), ua: String(req.headers['user-agent'] || ''), requestId: req.requestId },
    );
  }

  @Post(':id/revoke')
  @RequirePermissions('devices:manage')
  @HttpCode(200)
  adminRevoke(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.installationsService.adminSetStatus(id, InstallationStatus.REVOKED, admin, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }
}
