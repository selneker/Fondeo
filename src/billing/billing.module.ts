import { Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { BillingService } from './billing.service';
import { BillingController } from './billing.controller';
import { BillingProviderPort } from './billing.types';
import { FakeBillingProvider } from './providers/fake.provider';
import { LemonSqueezyBillingProvider } from './providers/lemonsqueezy.provider';
import { PolarBillingProvider } from './providers/polar.provider';

@Module({
  providers: [
    {
      provide: 'BILLING_PROVIDER',
      useFactory: (config: AppConfig): BillingProviderPort => {
        // Fake mode keeps checkout + webhooks exercisable without live credentials.
        if (config.integrationsMode === 'fake') return new FakeBillingProvider(config);
        return config.billingProvider === 'lemonsqueezy'
          ? new LemonSqueezyBillingProvider(config)
          : new PolarBillingProvider(config);
      },
      inject: [APP_CONFIG],
    },
    BillingService,
  ],
  controllers: [BillingController],
  exports: [BillingService, 'BILLING_PROVIDER'],
})
export class BillingModule {}
