/**
 * Exports the OpenAPI document to docs/openapi.json.
 * Requires DATABASE_URL because the application boots every module (and Prisma connects).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from '../src/app.module';

async function main(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('v1', {
    exclude: ['health', 'health/ready', 'docs', 'docs/openapi.json'],
  });

  const config = new DocumentBuilder()
    .setTitle('Fondeo API')
    .setDescription('B2B gaming top-up API for resellers. Subscription billing, multi-tenant, API keys on Pro.')
    .setVersion('1.0.0')
    .addServer('/v1')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'session token' }, 'session')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'x-api-key' }, 'api-key')
    .build();

  const document = cleanupOpenApiDoc(SwaggerModule.createDocument(app, config));
  await mkdir('docs', { recursive: true });
  await writeFile('docs/openapi.json', `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  await app.close();
  console.warn('OpenAPI document written to docs/openapi.json');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
