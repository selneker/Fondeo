import { Module } from '@nestjs/common';
import { WalletModule } from '../wallet/wallet.module';
import { DepositRequestsService } from './deposit-requests.service';
import { DepositRequestsController } from './deposit-requests.controller';
import { AdminDepositsController } from './admin-deposits.controller';

@Module({
  imports: [WalletModule],
  providers: [DepositRequestsService],
  controllers: [DepositRequestsController, AdminDepositsController],
  exports: [DepositRequestsService],
})
export class DepositsModule {}