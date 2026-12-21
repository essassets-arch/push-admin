import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CustomDataPayloadSchema,
  extractAndValidateTemplateVariables,
  isSafeDeepLink,
  isSafePublicHttpsUrl,
} from '@ess-push/shared';
import { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateTemplateDto, UpdateTemplateDto } from './templates.dto';

@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private validateTemplateContent(input: {
    title: string;
    body: string;
    imageUrl?: string | null;
    deepLink?: string | null;
    customPayload?: Record<string, string>;
  }): string[] {
    const titleCheck = extractAndValidateTemplateVariables(input.title);
    if (!titleCheck.valid) {
      throw new BadRequestException({ code: 'TEMPLATE_TITLE_INVALID', message: titleCheck.error });
    }
    const bodyCheck = extractAndValidateTemplateVariables(input.body);
    if (!bodyCheck.valid) {
      throw new BadRequestException({ code: 'TEMPLATE_BODY_INVALID', message: bodyCheck.error });
    }
    if (input.imageUrl && !isSafePublicHttpsUrl(input.imageUrl)) {
      throw new BadRequestException({
        code: 'INVALID_IMAGE_URL',
        message: 'Image URL must be a valid public HTTPS URL.',
      });
    }
    if (input.deepLink && !isSafeDeepLink(input.deepLink)) {
      throw new BadRequestException({
        code: 'INVALID_DEEP_LINK',
        message: 'Deep link must use an approved app scheme or HTTPS URL.',
      });
    }
    if (input.customPayload) {
      const parsed = CustomDataPayloadSchema.safeParse(input.customPayload);
      if (!parsed.success) {
        throw new BadRequestException({
          code: 'INVALID_CUSTOM_PAYLOAD',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        });
      }
    }
    return Array.from(new Set([...titleCheck.variables, ...bodyCheck.variables]));
  }

  async list(params: { page?: number; limit?: number; gameId?: string; language?: string; search?: string }) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const where: Prisma.NotificationTemplateWhereInput = { deletedAt: null };
    if (params.gameId === 'general') {
      where.gameId = null;
    } else if (params.gameId) {
      where.gameId = params.gameId;
    }
    if (params.language) where.language = params.language;
    if (params.search) {
      where.OR = [
        { name: { contains: params.search, mode: 'insensitive' } },
        { title: { contains: params.search, mode: 'insensitive' } },
        { body: { contains: params.search, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.notificationTemplate.count({ where }),
      this.prisma.notificationTemplate.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { game: { select: { id: true, name: true, slug: true } } },
      }),
    ]);

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async create(dto: CreateTemplateDto, admin: AuthenticatedAdmin, meta: { ip?: string; ua?: string; requestId?: string }) {
    if (dto.gameId) {
      const game = await this.prisma.game.findFirst({ where: { id: dto.gameId, deletedAt: null } });
      if (!game) throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Associated game not found.' });
    }

    const variables = this.validateTemplateContent({
      title: dto.title,
      body: dto.body,
      imageUrl: dto.imageUrl,
      deepLink: dto.deepLink,
      customPayload: dto.customPayload,
    });

    const template = await this.prisma.notificationTemplate.create({
      data: {
        gameId: dto.gameId ?? null,
        name: dto.name.trim(),
        language: (dto.language || 'en').trim().toLowerCase(),
        title: dto.title.trim(),
        body: dto.body.trim(),
        imageUrl: dto.imageUrl?.trim() || null,
        deepLink: dto.deepLink?.trim() || null,
        customPayloadJson: dto.customPayload ?? {},
        variablesSchemaJson: variables,
        createdById: admin.id,
      },
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'TEMPLATE_CREATED',
      resourceType: 'notification_template',
      resourceId: template.id,
      afterJson: template,
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return { template };
  }

  async update(
    id: string,
    dto: UpdateTemplateDto,
    admin: AuthenticatedAdmin,
    meta: { ip?: string; ua?: string; requestId?: string },
  ) {
    const existing = await this.prisma.notificationTemplate.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException({ code: 'TEMPLATE_NOT_FOUND', message: 'Template not found.' });

    const nextTitle = dto.title !== undefined ? dto.title.trim() : existing.title;
    const nextBody = dto.body !== undefined ? dto.body.trim() : existing.body;
    const nextImage = dto.imageUrl !== undefined ? dto.imageUrl?.trim() || null : existing.imageUrl;
    const nextDeepLink = dto.deepLink !== undefined ? dto.deepLink?.trim() || null : existing.deepLink;
    const nextPayload =
      dto.customPayload !== undefined ? dto.customPayload : (existing.customPayloadJson as Record<string, string>);

    const variables = this.validateTemplateContent({
      title: nextTitle,
      body: nextBody,
      imageUrl: nextImage,
      deepLink: nextDeepLink,
      customPayload: nextPayload,
    });

    const updated = await this.prisma.notificationTemplate.update({
      where: { id },
      data: {
        ...(dto.gameId !== undefined ? { gameId: dto.gameId } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.language !== undefined ? { language: dto.language.trim().toLowerCase() } : {}),
        title: nextTitle,
        body: nextBody,
        imageUrl: nextImage,
        deepLink: nextDeepLink,
        customPayloadJson: nextPayload,
        variablesSchemaJson: variables,
      },
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'TEMPLATE_UPDATED',
      resourceType: 'notification_template',
      resourceId: id,
      beforeJson: existing,
      afterJson: updated,
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return { template: updated };
  }

  async remove(id: string, admin: AuthenticatedAdmin, meta: { ip?: string; ua?: string; requestId?: string }) {
    const existing = await this.prisma.notificationTemplate.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException({ code: 'TEMPLATE_NOT_FOUND', message: 'Template not found.' });

    await this.prisma.notificationTemplate.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'TEMPLATE_DELETED',
      resourceType: 'notification_template',
      resourceId: id,
      beforeJson: existing,
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return { deleted: true, id };
  }
}
