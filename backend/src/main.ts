import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';

try { process.loadEnvFile(); } catch { /* no .env file: rely on real env vars */ }

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Security headers: CSP, HSTS, no-sniff, frame denial, no X-Powered-By, etc.
  app.use(helmet());
  // Behind a reverse proxy/load balancer, trust X-Forwarded-For so rate limits see the real client IP.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  app.setGlobalPrefix('api');
  // credentials: lets the browser send the refresh cookie if the frontend is served from another origin.
  app.enableCors({ origin: process.env.FRONTEND_URL ?? 'http://localhost:5173', credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new PrismaExceptionFilter());

  // Interactive API docs at /api/docs. Log in via POST /auth/login, copy accessToken, click "Authorize".
  const docs = new DocumentBuilder()
    .setTitle('EnterpriseHub API')
    .setDescription(
      'Modular Enterprise Business Platform REST API.\n\n' +
      '1. Call **POST /api/auth/login** with a demo account (e.g. `owner@acme.com` / `password@123`).\n' +
      '2. Copy `accessToken`, click **Authorize**, paste it.\n\n' +
      'Every list endpoint supports `page`, `limit` (max 100), `sort` and `order`, and returns `{ items, total, page, limit }`. ' +
      'Errors: 400 validation, 401 not logged in, 403 wrong role, 404 not found or another enterprise\'s data, 409 conflict.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addSecurityRequirements('bearer')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, docs), {
    swaggerOptions: { persistAuthorization: true, tagsSorter: 'alpha', docExpansion: 'none', filter: true },
  });
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`API running on http://localhost:${port}/api  (docs: /api/docs)`);
}
bootstrap();
