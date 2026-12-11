import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { AppZodValidationPipe } from './common/zod-validation.pipe';
import { AdminModule } from './admin/admin.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AuthGuard } from './auth/auth.guard';
import { SuperAdminGuard } from './auth/super-admin.guard';
import { BillingModule } from './billing/billing.module';
import { CacheModule } from './cache/cache.module';
import { DepositsModule } from './deposits/deposits.module';
import { CatalogModule } from './catalog/catalog.module';
import { CommonModule } from './common/common.module';
import { GlobalExceptionFilter } from './common/error.filter';
import { RateLimitGuard } from './common/rate-limit.guard';
import { AppConfigModule } from './config/app-config.module';
import { HealthModule } from './health/health.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { InvitationsModule } from './invitations/invitations.module';
import { MailModule } from './mail/mail.module';
import { OrdersModule } from './orders/orders.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { PlayerVerificationModule } from './player-verification/player-verification.module';
import { PrismaModule } from './prisma/prisma.module';
import { QuotasModule } from './quotas/quotas.module';
import { QueueModule } from './queue/queue.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { EntitlementsCacheModule } from './subscriptions/entitlements-cache';
import { EntitlementsGuard } from './subscriptions/entitlements.guard';
import { UsersModule } from './users/users.module';
import { WalletModule } from './wallet/wallet.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    AppConfigModule,
    EntitlementsCacheModule,
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.headers["x-api-key"]',
            'req.headers["x-sms-gateway-secret"]',
            'req.headers["x-origin-token"]',
            'res.headers["set-cookie"]',
          ],
          remove: true,
        },
        autoLogging: {
          // The signed unsubscribe token travels in the query string: never log this URL.
          ignore: (request: { url?: string }) =>
            request.url === '/health' ||
            request.url === '/health/ready' ||
            (request.url?.startsWith('/v1/waitlist/unsubscribe') ?? false),
        },
      },
    }),
    PrismaModule,
    CacheModule,
    QueueModule,
    MailModule,
    AuditModule,
    CommonModule,
    IntegrationsModule,
    UsersModule,
    ApiKeysModule,
    BillingModule,
    SubscriptionsModule,
    CatalogModule,
    QuotasModule,
    PlayerVerificationModule,
    AuthModule,
    OrganizationsModule,
    OrdersModule,
    AdminModule,
    WalletModule,
    DepositsModule,
    InvitationsModule,
    WebhooksModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: AppZodValidationPipe },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    // Guard order matters: authenticate, then authorize the plan, then rate limit.
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_GUARD, useExisting: SuperAdminGuard },
    { provide: APP_GUARD, useExisting: EntitlementsGuard },
    { provide: APP_GUARD, useExisting: RateLimitGuard },
  ],
})
export class AppModule {}
