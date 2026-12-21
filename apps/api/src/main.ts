import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { appLogger } from './common/logger/app-logger';
import { getAppEnv } from './config/env';
import { AppModule } from './app.module';
import { configureNestApp } from './bootstrap';

async function bootstrap(): Promise<void> {
  const env = getAppEnv();
  const app = await NestFactory.create(AppModule, {
    bodyParser: false, // Configured explicitly in configureNestApp with 256kb cap + rawBody
    logger: ['error', 'warn', 'log'],
  });

  configureNestApp(app);

  await app.listen(env.PORT, env.HOST);
  appLogger.info(
    {
      host: env.HOST,
      port: env.PORT,
      env: env.NODE_ENV,
      workerMode: env.WORKER_MODE,
      fcmDryRun: env.FCM_DRY_RUN,
    },
    'ESS Multi-Game Push Notification API started.',
  );
}

bootstrap().catch((err) => {
  appLogger.fatal({ err: err instanceof Error ? err.message : String(err) }, 'Fatal startup error');
  process.exit(1);
});
