import 'reflect-metadata';
import { Logger as PinoLogger } from 'nestjs-pino';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import * as Sentry from '@sentry/node';
import cookieParser from 'cookie-parser';
import type { Request, Response } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadConfig } from './config/app-config';
import { trustProxySetting } from './common/request';
import { originGate } from './common/origin-gate';
import { securityHeaders } from './common/security-headers';

async function bootstrap(): Promise<void> {
  const bootConfig = loadConfig();

  if (bootConfig.sentryDsn) {
    Sentry.init({
      dsn: bootConfig.sentryDsn,
      environment: bootConfig.sentryEnvironment,
      tracesSampleRate: 0.1,
    });
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    bufferLogs: true,
    // The parsers are registered below so the payload limit is explicit.
    bodyParser: false,
  });

  app.useLogger(app.get(PinoLogger));
  // Headers first: a request refused by the origin gate must still carry them.
  app.use(securityHeaders());
  app.use(originGate(bootConfig));
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: true });
  app.use(cookieParser());
  // Only the configured number of proxies is trusted: trusting every X-Forwarded-For
  // entry would let a client spoof its IP for rate limits and audit logs.
  app.set('trust proxy', trustProxySetting(bootConfig.trustProxyHops));
  app.enableCors({
    origin: bootConfig.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key', 'x-organization-id', 'idempotency-key'],
    exposedHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset', 'Retry-After'],
    maxAge: 600,
  });
  app.setGlobalPrefix('v1', {
    exclude: ['health', 'health/ready', 'docs', 'docs/openapi.json'],
  });
  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Fondeo API')
    .setDescription(
      'B2B gaming top-up API for resellers. Multi-tenant, subscription-billed, with API keys on the Pro plan.',
    )
    .setVersion('1.0.0')
    .setContact('Fondeo', 'https://fondeo.app', 'support@fondeo.app')
    .addServer('/v1')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'session token', description: 'Session token (or use the httpOnly cookie)' },
      'session',
    )
    .addApiKey({ type: 'apiKey', in: 'header', name: 'x-api-key' }, 'api-key')
    .addGlobalParameters({
      name: 'x-organization-id',
      in: 'header',
      required: false,
      description: 'Select the active organization when the user belongs to several.',
      schema: { type: 'string' },
    })
    .build();

  const document = cleanupOpenApiDoc(SwaggerModule.createDocument(app, swaggerConfig));

  if (bootConfig.docsEnabled) {
    // Register the JSON spec first so the exact path wins over the /docs mount.
    app.use('/docs/openapi.json', (_request: Request, response: Response) => {
      response.type('application/json').send(JSON.stringify(document));
    });
    app.use(
      '/docs',
      apiReference({
        spec: { content: document },
        theme: 'purple',
        pageTitle: 'Fondeo API',
      }),
    );
  }

  await app.listen(bootConfig.port, '0.0.0.0');
  app
    .get(PinoLogger)
    .log(`Fondeo API listening on http://localhost:${bootConfig.port} (docs: ${bootConfig.docsEnabled ? '/docs' : 'disabled'})`);
}

void bootstrap();
