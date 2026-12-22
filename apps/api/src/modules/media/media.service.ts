import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { getAppEnv } from '../../config/env';
import { AuditService } from '../audit/audit.service';

export const MAX_NOTIFICATION_IMAGE_BYTES = 950 * 1024; // 950 KB hard cap (strictly below Android FCM's 1 MB / 1,048,576-byte drop ceiling!)
export const RECOMMENDED_MAX_IMAGE_BYTES = 500 * 1024; // 500 KB fast mobile sweet spot
const SAFE_IMAGE_FILENAME_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

interface DetectedImageType {
  ext: 'jpg' | 'png' | 'webp';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export function detectAllowedImageMagicBytes(buf: Buffer): DetectedImageType | null {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }

  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }

  return null;
}

@Injectable()
export class MediaService {
  constructor(private readonly auditService: AuditService) {}

  getUploadDir(): string {
    const configured = getAppEnv().MEDIA_UPLOAD_DIR?.trim();
    if (configured) {
      return path.resolve(configured);
    }
    return path.resolve(process.cwd(), 'uploads', 'notification-images');
  }

  async saveNotificationImage(
    rawBuffer: Buffer,
    requestOriginHint: { proto: string; host: string },
    admin: AuthenticatedAdmin,
    meta: { ip?: string; ua?: string; requestId?: string },
  ): Promise<{
    url: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    recommendSmaller: boolean;
  }> {
    if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_IMAGE_UPLOAD',
        message: 'Please choose an image file (JPG, PNG, or WebP) to upload.',
      });
    }

    if (rawBuffer.length > MAX_NOTIFICATION_IMAGE_BYTES) {
      throw new BadRequestException({
        code: 'IMAGE_TOO_LARGE',
        message:
          'Notification images must be under 950 KB so Android and iOS always display the expanded banner.',
      });
    }

    const detected = detectAllowedImageMagicBytes(rawBuffer);
    if (!detected) {
      throw new BadRequestException({
        code: 'INVALID_IMAGE_FILE',
        message: 'Unsupported image format. Only real JPG, PNG, and WebP images are allowed.',
      });
    }

    const uploadDir = this.getUploadDir();
    await fs.mkdir(uploadDir, { recursive: true });

    const filename = `${crypto.randomUUID()}.${detected.ext}`;
    const finalPath = path.join(uploadDir, filename);
    const tmpPath = `${finalPath}.tmp`;

    await fs.writeFile(tmpPath, rawBuffer, { mode: 0o644 });
    await fs.rename(tmpPath, finalPath);

    const env = getAppEnv();
    const configuredBase = env.PUBLIC_MEDIA_BASE_URL?.trim().replace(/\/+$/, '');
    const fallbackProto = env.NODE_ENV === 'production' ? 'https' : requestOriginHint.proto || 'http';
    const baseUrl = configuredBase || `${fallbackProto}://${requestOriginHint.host}`;
    const publicUrl = `${baseUrl}/api/v1/media/notification-images/${filename}`;

    await this.auditService.log({
      actorAdminId: admin.id,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'MEDIA_IMAGE_UPLOADED',
      resourceType: 'media',
      resourceId: filename,
      afterJson: {
        filename,
        mimeType: detected.mimeType,
        sizeBytes: rawBuffer.length,
        url: publicUrl,
      },
      ip: meta.ip,
      userAgent: meta.ua,
      requestId: meta.requestId,
    });

    return {
      url: publicUrl,
      filename,
      mimeType: detected.mimeType,
      sizeBytes: rawBuffer.length,
      recommendSmaller: rawBuffer.length > RECOMMENDED_MAX_IMAGE_BYTES,
    };
  }

  async resolveImageForServing(filename: string): Promise<{ filePath: string; mimeType: string }> {
    const clean = (filename || '').trim();
    if (!SAFE_IMAGE_FILENAME_REGEX.test(clean)) {
      throw new BadRequestException({
        code: 'INVALID_IMAGE_FILENAME',
        message: 'Invalid image identifier.',
      });
    }

    const uploadDir = this.getUploadDir();
    const resolvedPath = path.resolve(uploadDir, clean);
    if (!resolvedPath.startsWith(`${uploadDir}${path.sep}`)) {
      throw new BadRequestException({
        code: 'INVALID_IMAGE_FILENAME',
        message: 'Invalid image path.',
      });
    }

    try {
      const stat = await fs.stat(resolvedPath);
      if (!stat.isFile()) {
        throw new NotFoundException({ code: 'IMAGE_NOT_FOUND', message: 'Image not found.' });
      }
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      throw new NotFoundException({ code: 'IMAGE_NOT_FOUND', message: 'Image not found.' });
    }

    const lower = clean.toLowerCase();
    const mimeType = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';

    return { filePath: resolvedPath, mimeType };
  }
}
