import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdminRoleCode, AdminStatus, Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import type { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateAdminDto, UpdateAdminDto } from './admins.dto';

interface RequestMeta {
  ip?: string;
  ua?: string;
  requestId?: string;
}

const ADMIN_PUBLIC_SELECT = {
  id: true,
  email: true,
  fullName: true,
  status: true,
  failedLoginCount: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: {
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
    },
  },
} satisfies Prisma.AdminUserSelect;

@Injectable()
export class AdminsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async list(params: { page?: number; limit?: number; search?: string; roleCode?: string; status?: string }) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const where: Prisma.AdminUserWhereInput = { deletedAt: null };

    if (params.search?.trim()) {
      where.OR = [
        { email: { contains: params.search.trim(), mode: 'insensitive' } },
        { fullName: { contains: params.search.trim(), mode: 'insensitive' } },
      ];
    }
    if (params.roleCode && Object.values(AdminRoleCode).includes(params.roleCode as AdminRoleCode)) {
      where.role = { code: params.roleCode as AdminRoleCode };
    }
    if (params.status && Object.values(AdminStatus).includes(params.status as AdminStatus)) {
      where.status = params.status as AdminStatus;
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.adminUser.count({ where }),
      this.prisma.adminUser.findMany({
        where,
        select: ADMIN_PUBLIC_SELECT,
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

  async listRoles() {
    const roles = await this.prisma.role.findMany({
      orderBy: { code: 'asc' },
      include: {
        permissions: {
          include: { permission: true },
        },
        _count: {
          select: { admins: true },
        },
      },
    });
    return {
      items: roles.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description,
        adminCount: r._count.admins,
        permissions: r.permissions.map((rp) => rp.permission.code),
      })),
    };
  }

  async create(dto: CreateAdminDto, actor: AuthenticatedAdmin, meta: RequestMeta) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.prisma.adminUser.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new ConflictException({
        code: 'ADMIN_EMAIL_EXISTS',
        message: 'An admin account with this email already exists.',
      });
    }

    const role = await this.prisma.role.findUnique({
      where: { code: dto.roleCode },
    });
    if (!role) {
      throw new BadRequestException({ code: 'ROLE_NOT_FOUND', message: 'Selected role does not exist.' });
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    const created = await this.prisma.adminUser.create({
      data: {
        email: normalizedEmail,
        fullName: dto.fullName.trim(),
        passwordHash,
        roleId: role.id,
        status: AdminStatus.ACTIVE,
      },
      select: ADMIN_PUBLIC_SELECT,
    });

    await this.auditService.log({
      actorAdminId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'ADMIN_CREATED',
      resourceType: 'admin_user',
      resourceId: created.id,
      afterJson: { email: created.email, fullName: created.fullName, role: created.role.code },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return created;
  }

  async update(id: string, dto: UpdateAdminDto, actor: AuthenticatedAdmin, meta: RequestMeta) {
    const existing = await this.prisma.adminUser.findFirst({
      where: { id, deletedAt: null },
      include: { role: true },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'ADMIN_NOT_FOUND', message: 'Admin user was not found.' });
    }

    const nextRoleCode = dto.roleCode ?? existing.role.code;
    const nextStatus = dto.status ?? existing.status;

    // Prevent disabling or demoting the last active SUPER_ADMIN
    if (
      existing.role.code === AdminRoleCode.SUPER_ADMIN &&
      (nextRoleCode !== AdminRoleCode.SUPER_ADMIN || nextStatus !== AdminStatus.ACTIVE)
    ) {
      const otherActiveSuperAdmins = await this.prisma.adminUser.count({
        where: {
          id: { not: existing.id },
          deletedAt: null,
          status: AdminStatus.ACTIVE,
          role: { code: AdminRoleCode.SUPER_ADMIN },
        },
      });
      if (otherActiveSuperAdmins === 0) {
        throw new BadRequestException({
          code: 'LAST_SUPER_ADMIN_PROTECTED',
          message: 'Cannot demote or disable the last active Super Admin account.',
        });
      }
    }

    let nextRoleId = existing.roleId;
    if (dto.roleCode && dto.roleCode !== existing.role.code) {
      const role = await this.prisma.role.findUnique({ where: { code: dto.roleCode } });
      if (!role) {
        throw new BadRequestException({ code: 'ROLE_NOT_FOUND', message: 'Selected role does not exist.' });
      }
      nextRoleId = role.id;
    }

    let passwordHash: string | undefined;
    if (dto.password) {
      passwordHash = await argon2.hash(dto.password, {
        type: argon2.argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      });
    }

    const shouldRevokeSessions =
      nextStatus !== AdminStatus.ACTIVE || Boolean(passwordHash) || nextRoleId !== existing.roleId;

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.adminUser.update({
        where: { id },
        data: {
          ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
          roleId: nextRoleId,
          status: nextStatus,
          ...(nextStatus === AdminStatus.ACTIVE ? { failedLoginCount: 0, lockedUntil: null } : {}),
          ...(passwordHash ? { passwordHash } : {}),
        },
        select: ADMIN_PUBLIC_SELECT,
      });

      if (shouldRevokeSessions) {
        await tx.adminRefreshToken.updateMany({
          where: { adminUserId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return user;
    });

    await this.auditService.log({
      actorAdminId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'ADMIN_UPDATED',
      resourceType: 'admin_user',
      resourceId: id,
      beforeJson: {
        fullName: existing.fullName,
        role: existing.role.code,
        status: existing.status,
      },
      afterJson: {
        fullName: updated.fullName,
        role: updated.role.code,
        status: updated.status,
        passwordChanged: Boolean(passwordHash),
      },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return updated;
  }
}
