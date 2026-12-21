import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import crypto from 'node:crypto';
import { getAppEnv } from './config/env';

export function configureNestApp(app: INestApplication): void {
  const env = getAppEnv();
  const expressApp = app.getHttpAdapter().getInstance();

  expressApp.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(
    helmet({
      contentSecurityPolicy: false, // API serves JSON only; Admin Next.js handles HTML CSP
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  app.use(cookieParser());

  // Route-scoped raw binary parser (2 MB cap) strictly for authenticated promotional image uploads
  app.use(
    '/api/v1/media/notification-images',
    express.raw({
      type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/octet-stream'],
      limit: '2mb',
    }),
  );

  // Enforce strict payload size cap (256kb) while preserving rawBody for Unity HMAC signature verification
  app.use(
    express.json({
      limit: '256kb',
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));

  // Attach correlation requestId on every request & response
  app.use((req: Request & { requestId?: string }, res: Response, next: NextFunction) => {
    const incoming = req.headers['x-request-id'];
    const reqId =
      typeof incoming === 'string' && /^[a-zA-Z0-9._-]{8,64}$/.test(incoming)
        ? incoming
        : `req_${crypto.randomBytes(8).toString('hex')}`;
    req.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    next();
  });

  const allowedOrigins = env.CORS_ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('CORS origin not allowed'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'Idempotency-Key',
      'X-Request-Id',
      'X-ESS-Game-Key',
      'X-ESS-Timestamp',
      'X-ESS-Nonce',
      'X-ESS-Signature',
      'X-Firebase-AppCheck',
      'X-ESS-SDK-Version',
      'X-ESS-Dev-Attestation',
    ],
  });

  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  app.enableShutdownHooks();
}
