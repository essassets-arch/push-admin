import {
  Body,
  Controller,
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
import { CreateAdminDto, UpdateAdminDto } from './admins.dto';
import { AdminsService } from './admins.service';

@Controller('admins')
export class AdminsController {
  constructor(private readonly adminsService: AdminsService) {}

  @Get()
  @RequirePermissions('admins:read')
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('roleCode') roleCode?: string,
    @Query('status') status?: string,
  ) {
    return this.adminsService.list({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      search,
      roleCode,
      status,
    });
  }

  @Get('roles')
  @RequirePermissions('admins:read')
  listRoles() {
    return this.adminsService.listRoles();
  }

  @Post()
  @RequirePermissions('admins:manage')
  create(
    @Body() dto: CreateAdminDto,
    @CurrentAdmin() actor: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.adminsService.create(dto, actor, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }

  @Patch(':id')
  @RequirePermissions('admins:manage')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAdminDto,
    @CurrentAdmin() actor: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.adminsService.update(id, dto, actor, {
      ip: getTrustedClientIp(req),
      ua: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
  }
}
