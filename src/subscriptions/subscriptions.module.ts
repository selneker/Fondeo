import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { EntitlementsService } from './entitlements.service';
import { EntitlementsGuard } from './entitlements.guard';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionsController } from './subscriptions.controller';

@Module({
  imports: [BillingModule],
  providers: [EntitlementsService, EntitlementsGuard, SubscriptionsService],
  controllers: [SubscriptionsController],
  exports: [EntitlementsService, EntitlementsGuard, SubscriptionsService],
})
export class SubscriptionsModule {}
