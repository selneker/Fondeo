import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { InvitationsModule } from '../invitations/invitations.module';
import { OrdersModule } from '../orders/orders.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { WalletModule } from '../wallet/wallet.module';
import { AdminService } from './admin.service';
import { AdminController } from './admin.controller';

@Module({
  imports: [SubscriptionsModule, CatalogModule, InvitationsModule, WalletModule, OrdersModule],
  providers: [AdminService],
  controllers: [AdminController],
})
export class AdminModule {}
