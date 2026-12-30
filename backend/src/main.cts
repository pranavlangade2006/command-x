import 'reflect-metadata';
import { ConsoleLogger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { LiveAdapter } from './realtime/live.adapter.cjs';
import { AppModule } from './app.module.cjs';
import { HttpErrorFilter, logRequest } from './common/http.cjs';
import type { Environment } from './config/environment.cjs';

export async function createApp() {
  const app = await NestFactory.create(AppModule, {
    logger: new ConsoleLogger({ json: true }),
    abortOnError: false,
  });
  const config = app.get(ConfigService<Environment, true>);
  app.useWebSocketAdapter(new LiveAdapter(app, config));
  const prefix = 'api/v1';
  app.setGlobalPrefix(prefix);
  app.use(logRequest);
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: config.get('FRONTEND_ORIGIN', { infer: true }), credentials: true });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
  }));
  app.useGlobalFilters(new HttpErrorFilter());
  app.enableShutdownHooks();

  if (config.get('NODE_ENV') === 'development') {
    const spec = new DocumentBuilder().setTitle('Command-X API').setVersion('1')
      .setDescription('Cookie authentication. Writes require the configured frontend Origin and X-Command-X: 1.')
      .addCookieAuth('cx_access', undefined, 'cx_access')
      .addCookieAuth('cx_refresh', undefined, 'cx_refresh').build();
    SwaggerModule.setup(prefix + '/docs', app, SwaggerModule.createDocument(app, spec));
  }
  return app;
}

if (require.main === module) {
  createApp().then(app => app.listen(app.get(ConfigService).getOrThrow('PORT'), '127.0.0.1'))
    .catch(() => {
      console.error('API startup failed. Check environment configuration and port availability.');
      process.exitCode = 1;
    });
}
