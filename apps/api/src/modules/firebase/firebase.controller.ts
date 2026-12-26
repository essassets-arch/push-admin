import { Body, Controller, Get, NotFoundException, Post, Req } from '@nestjs/common';
import { AppPlatform } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';
import {
  AuthenticatedAdmin,
  CurrentAdmin,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getTrustedClientIp } from '../../common/rate-limit/rate-limit.service';
import { AuditService } from '../audit/audit.service';
import { FirebaseMessagingService } from './firebase-messaging.service';

class CreateFirebaseAppDto {
  @IsUUID()
  firebaseProjectId!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  firebaseAppId!: string;

  @IsString()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_-]*(\.[a-zA-Z][a-zA-Z0-9_-]*)+$/)
  @MaxLength(180)
  packageName!: string;

  @IsOptional()
  @IsEnum(AppPlatform)
  platform?: AppPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  appleTeamId?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  displayName!: string;
}

@Controller('firebase')
export class FirebaseController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly firebaseMessaging: FirebaseMessagingService,
    private readonly auditService: AuditService,
  ) {}

  @Get('projects')
  @RequirePermissions('firebase:read')
  async listProjects() {
    const projects = await this.prisma.firebaseProject.findMany({
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: {
        androidApps: {
          orderBy: { displayName: 'asc' },
          include: {
            gameLinks: {
              include: { game: { select: { id: true, slug: true, name: true, status: true, targetingEnabled: true } } },
            },
          },
        },
      },
    });
    return {
      runtimeStatus: this.firebaseMessaging.getStatus(),
      projects,
    };
  }

  @Post('apps')
  @RequirePermissions('firebase:write')
  registerApp(
    @Body() dto: CreateFirebaseAppDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    return this.registerAndroidApp(dto, admin, req);
  }

  @Post('android-apps')
  @RequirePermissions('firebase:write')
  async registerAndroidApp(
    @Body() dto: CreateFirebaseAppDto,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: Request & { requestId?: string },
  ) {
    const project = await this.prisma.firebaseProject.findUnique({ where: { id: dto.firebaseProjectId } });
    if (!project) {
      throw new NotFoundException({ code: 'FIREBASE_PROJECT_NOT_FOUND', message: 'Firebase project not found.' });
    }
    const platform =
      dto.platform ?? (dto.firebaseAppId.includes(':ios:') ? AppPlatform.IOS : AppPlatform.ANDROID);
    const app = await this.prisma.firebaseAndroidApp.create({
      data: {
        firebaseProjectId: project.id,
        firebaseAppId: dto.firebaseAppId.trim(),
        packageName: dto.packageName.trim(),
        platform,
        appleTeamId: dto.appleTeamId?.trim() || null,
        displayName: dto.displayName.trim(),
      },
    });
    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: platform === AppPlatform.IOS ? 'FIREBASE_IOS_APP_REGISTERED' : 'FIREBASE_ANDROID_APP_REGISTERED',
      resourceType: 'firebase_android_app',
      resourceId: app.id,
      afterJson: app,
      ip: getTrustedClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      requestId: req.requestId,
    });
    return { app };
  }
}
