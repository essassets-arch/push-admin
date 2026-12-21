import { Controller, Get, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AuthenticatedAdmin,
  CurrentAdmin,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { getTrustedClientIp } from '../../common/rate-limit/rate-limit.service';
import { MediaService } from './media.service';

@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('notification-images')
  @RequirePermissions('campaigns:write')
  uploadNotificationImage(
    @Req() req: Request & { requestId?: string },
    @CurrentAdmin() admin: AuthenticatedAdmin,
  ) {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
      .split(',')[0]
      .trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1:4400')
      .split(',')[0]
      .trim();

    return this.mediaService.saveNotificationImage(
      rawBody,
      { proto: forwardedProto, host },
      admin,
      {
        ip: getTrustedClientIp(req),
        ua: String(req.headers['user-agent'] || ''),
        requestId: req.requestId,
      },
    );
  }

  @Get('notification-images/:filename')
  @Public()
  async serveNotificationImage(
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    const { filePath, mimeType } = await this.mediaService.resolveImageForServing(filename);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(filePath);
  }
}
