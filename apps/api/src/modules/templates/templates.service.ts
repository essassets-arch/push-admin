import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import {
  CustomDataPayloadSchema,
  extractAndValidateTemplateVariables,
  isSafeClickUrl,
  isSafePublicHttpsUrl,
} from '@ess-push/shared';
import { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { resolveOptionalIstDateRange } from '../../common/date/date-range.util';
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
    notificationType?: NotificationType;
    title: string;
    body: string;
    imageUrl?: string | null;
    deepLink?: string | null;
    clickUrl?: string | null;
    customPayload?: Record<string, string>;
  }): {
    variables: string[];
    notificationType: NotificationType;
    imageUrl: string | null;
    clickUrl: string | null;
    deepLink: string | null;
  } {
    const titleCheck = extractAndValidateTemplateVariables(input.title);
    if (!titleCheck.valid) {
      throw new BadRequestException({ code: 'TEMPLATE_TITLE_INVALID', message: titleCheck.error });
    }
    const bodyCheck = extractAndValidateTemplateVariables(input.body);
    if (!bodyCheck.valid) {
      throw new BadRequestException({ code: 'TEMPLATE_BODY_INVALID', message: bodyCheck.error });
    }
    const rawImage = input.imageUrl?.trim() || null;
    const rawClick = input.clickUrl?.trim() || input.deepLink?.trim() || null;

    if (rawImage && !isSafePublicHttpsUrl(rawImage)) {
      throw new BadRequestException({
        code: 'INVALID_IMAGE_URL',
        message: 'Image URL must be a valid public HTTPS URL.',
      });
    }
    if (rawClick && !isSafeClickUrl(rawClick)) {
      throw new BadRequestException({
        code: 'INVALID_CLICK_URL',
        message: 'Click URL / deep link must use an approved app scheme or public HTTPS URL.',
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

    const variables = Array.from(new Set([...titleCheck.variables, ...bodyCheck.variables]));

    if (input.notificationType === NotificationType.TEXT) {
      // Preserve optional in-game deep link / click URL on Normal Text templates (e.g. essgame://rewards)
      return {
        variables,
        notificationType: NotificationType.TEXT,
        imageUrl: null,
        clickUrl: rawClick,
        deepLink: rawClick,
      };
    }
    if (input.notificationType === NotificationType.IMAGE) {
      if (!rawImage) {
        throw new BadRequestException({
          code: 'IMAGE_URL_REQUIRED',
          message: 'Promotional Image URL is required for Image templates.',
        });
      }
      return {
        variables,
        notificationType: NotificationType.IMAGE,
        imageUrl: rawImage,
        clickUrl: rawClick,
        deepLink: rawClick,
      };
    }
    if (input.notificationType === NotificationType.IMAGE_URL) {
      if (!rawImage) {
        throw new BadRequestException({
          code: 'IMAGE_URL_REQUIRED',
          message: 'Promotional Image URL is required for Image + Clickable URL templates.',
        });
      }
      if (!rawClick) {
        throw new BadRequestException({
          code: 'CLICK_URL_REQUIRED',
          message: 'Click URL or deep link is required for Image + Clickable URL templates.',
        });
      }
      return {
        variables,
        notificationType: NotificationType.IMAGE_URL,
        imageUrl: rawImage,
        clickUrl: rawClick,
        deepLink: rawClick,
      };
    }

    const inferredType =
      rawImage && rawClick
        ? NotificationType.IMAGE_URL
        : rawImage
          ? NotificationType.IMAGE
          : NotificationType.TEXT;

    return {
      variables,
      notificationType: inferredType,
      imageUrl: rawImage,
      clickUrl: rawClick,
      deepLink: rawClick,
    };
  }

  async list(params: {
    page?: number;
    limit?: number;
    gameId?: string;
    language?: string;
    notificationType?: string;
    search?: string;
    preset?: string;
    from?: string;
    to?: string;
  }) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const range = resolveOptionalIstDateRange({
      preset: params.preset,
      from: params.from,
      to: params.to,
    });
    const where: Prisma.NotificationTemplateWhereInput = { deletedAt: null };
    if (params.gameId === 'general') {
      where.gameId = null;
    } else if (params.gameId) {
      where.gameId = params.gameId;
    }
    if (params.language) where.language = params.language;
    if (
      params.notificationType &&
      Object.values(NotificationType).includes(params.notificationType as NotificationType)
    ) {
      where.notificationType = params.notificationType as NotificationType;
    }
    if (range) {
      where.updatedAt = { gte: range.from, lte: range.to };
    }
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

    const validated = this.validateTemplateContent({
      notificationType: dto.notificationType,
      title: dto.title,
      body: dto.body,
      imageUrl: dto.imageUrl,
      deepLink: dto.deepLink,
      clickUrl: dto.clickUrl,
      customPayload: dto.customPayload,
    });

    const template = await this.prisma.notificationTemplate.create({
      data: {
        gameId: dto.gameId ?? null,
        name: dto.name.trim(),
        language: (dto.language || 'en').trim().toLowerCase(),
        notificationType: validated.notificationType,
        title: dto.title.trim(),
        body: dto.body.trim(),
        imageUrl: validated.imageUrl,
        deepLink: validated.deepLink,
        clickUrl: validated.clickUrl,
        customPayloadJson: dto.customPayload ?? {},
        variablesSchemaJson: validated.variables,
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

    if (dto.gameId) {
      const game = await this.prisma.game.findFirst({ where: { id: dto.gameId, deletedAt: null } });
      if (!game) throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Associated game not found.' });
    }

    const nextType = dto.notificationType ?? existing.notificationType;
    const nextTitle = dto.title !== undefined ? dto.title.trim() : existing.title;
    const nextBody = dto.body !== undefined ? dto.body.trim() : existing.body;
    const nextImage = dto.imageUrl !== undefined ? dto.imageUrl?.trim() || null : existing.imageUrl;
    const nextClick =
      dto.clickUrl !== undefined
        ? dto.clickUrl?.trim() || null
        : dto.deepLink !== undefined
          ? dto.deepLink?.trim() || null
          : existing.clickUrl ?? existing.deepLink;
    const nextPayload =
      dto.customPayload !== undefined ? dto.customPayload : (existing.customPayloadJson as Record<string, string>);

    const validated = this.validateTemplateContent({
      notificationType: nextType,
      title: nextTitle,
      body: nextBody,
      imageUrl: nextImage,
      deepLink: nextClick,
      clickUrl: nextClick,
      customPayload: nextPayload,
    });

    const updated = await this.prisma.notificationTemplate.update({
      where: { id },
      data: {
        ...(dto.gameId !== undefined ? { gameId: dto.gameId } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.language !== undefined ? { language: dto.language.trim().toLowerCase() } : {}),
        notificationType: validated.notificationType,
        title: nextTitle,
        body: nextBody,
        imageUrl: validated.imageUrl,
        deepLink: validated.deepLink,
        clickUrl: validated.clickUrl,
        customPayloadJson: nextPayload,
        variablesSchemaJson: validated.variables,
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
