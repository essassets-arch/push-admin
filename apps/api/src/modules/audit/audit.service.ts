import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CryptoService } from '../../common/crypto/crypto.service';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface AuditEntryInput {
  actorAdminId?: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'fcmtoken',
  'fcm_token',
  'secret',
  'secretplaintext',
  'secretciphertext',
  'private_key',
  'refreshtoken',
  'accesstoken',
  'tokenhash',
]);

function redactObject(val: unknown, depth = 0): unknown {
  if (val === null || val === undefined || depth > 5) return val;
  if (Array.isArray(val)) return val.map((item) => redactObject(item, depth + 1));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObject(v, depth + 1);
      }
    }
    return out;
  }
  return val;
}

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
  ) {}

  async log(entry: AuditEntryInput): Promise<void> {
    await this.prisma.adminAuditLog.create({
      data: {
        actorAdminId: entry.actorAdminId ?? null,
        actorEmail: entry.actorEmail,
        actorRole: entry.actorRole,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        beforeJson:
          entry.beforeJson !== undefined
            ? (redactObject(entry.beforeJson) as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        afterJson:
          entry.afterJson !== undefined
            ? (redactObject(entry.afterJson) as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        ipHash: entry.ip ? this.cryptoService.sha256Hex(entry.ip) : null,
        userAgent: entry.userAgent ? entry.userAgent.slice(0, 255) : null,
        requestId: entry.requestId ?? null,
      },
    });
  }

  async list(params: {
    page?: number;
    limit?: number;
    action?: string;
    resourceType?: string;
    actorEmail?: string;
    search?: string;
  }) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const where: Prisma.AdminAuditLogWhereInput = {};
    if (params.action) where.action = params.action;
    if (params.resourceType) where.resourceType = params.resourceType;
    if (params.actorEmail) where.actorEmail = { contains: params.actorEmail, mode: 'insensitive' };
    if (params.search) {
      where.OR = [
        { action: { contains: params.search, mode: 'insensitive' } },
        { resourceId: { contains: params.search, mode: 'insensitive' } },
        { actorEmail: { contains: params.search, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.adminAuditLog.count({ where }),
      this.prisma.adminAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }
}
