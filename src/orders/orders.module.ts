import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { PlayerVerificationModule } from '../player-verification/player-verification.module';
import { QuotasModule } from '../quotas/quotas.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { WalletModule } from '../wallet/wallet.module';
import { OrdersService } from './orders.service';
import { DashboardService } from './dashboard.service';
import { OrderExecutionService } from './order-execution.service';
import { OrdersController } from './orders.controller';

@Module({
  imports: [SubscriptionsModule, CatalogModule, PlayerVerificationModule, QuotasModule, WalletModule],
  providers: [OrdersService, DashboardService, OrderExecutionService],
  controllers: [OrdersController],
  exports: [OrdersService, OrderExecutionService],
})
export class OrdersModule {}
