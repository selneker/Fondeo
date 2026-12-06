import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { QuotasModule } from '../quotas/quotas.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { PlayerVerificationService } from './player-verification.service';
import { PlayerVerificationController } from './player-verification.controller';

@Module({
  imports: [SubscriptionsModule, CatalogModule, QuotasModule],
  providers: [PlayerVerificationService],
  controllers: [PlayerVerificationController],
  exports: [PlayerVerificationService],
})
export class PlayerVerificationModule {}
