import { Global, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { FakeNeferbyte, FakeShop2Topup } from './fake/fake.providers';
import { NeferbyteClient } from './neferbyte/neferbyte.client';
import { ProviderRegistry } from './provider-registry';
import { Shop2TopupClient } from './shop2topup/shop2topup.client';
import { PlayerLookupProvider, TopupProvider } from './types';

@Global()
@Module({
  providers: [
    {
      provide: 'TOPUP_PROVIDERS',
      useFactory: (config: AppConfig): TopupProvider[] => {
        if (config.integrationsMode === 'fake') return [new FakeShop2Topup()];
        return [
          new Shop2TopupClient(config.shop2topup.baseUrl ?? '', config.shop2topup.apiKey ?? ''),
        ];
      },
      inject: [APP_CONFIG],
    },
    {
      provide: 'PLAYER_LOOKUP_PROVIDERS',
      useFactory: (config: AppConfig): PlayerLookupProvider[] => {
        if (config.integrationsMode === 'fake') {
          return [new FakeNeferbyte(), new FakeShop2Topup()];
        }
        return [new NeferbyteClient(config.neferbyte.baseUrl ?? '', config.neferbyte.apiKey ?? '')];
      },
      inject: [APP_CONFIG],
    },
    ProviderRegistry,
  ],
  exports: [ProviderRegistry],
})
export class IntegrationsModule {}
