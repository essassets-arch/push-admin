import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { AuditService } from './audit.service';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  listAuditLogs(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('action') action?: string,
    @Query('resourceType') resourceType?: string,
    @Query('actorEmail') actorEmail?: string,
    @Query('search') search?: string,
  ) {
    return this.auditService.list({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      action,
      resourceType,
      actorEmail,
      search,
    });
  }
}
