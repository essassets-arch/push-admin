import pino from 'pino';

export const appLogger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: {
    paths: [
      'password',
      'passwordHash',
      'fcmToken',
      'fcm_token',
      'token',
      'accessToken',
      'refreshToken',
      'private_key',
      'secret',
      'secretPlaintext',
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-ess-signature"]',
      '*.password',
      '*.fcmToken',
      '*.private_key',
      '*.secret',
    ],
    censor: '[REDACTED]',
  },
  base: { service: 'ess-push-api' },
  timestamp: pino.stdTimeFunctions.isoTime,
});
