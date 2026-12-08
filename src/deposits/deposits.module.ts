import { Module } from '@nestjs/common';
import { WalletModule } from '../wallet/wallet.module';
import { DepositRequestsService } from './deposit-requests.service';
import { DepositRequestsController } from './deposit-requests.controller';
import { AdminDepositsController } from './admin-deposits.controller';
import { SmsDepositService } from './sms-deposit.service';
import { SmsDepositController } from './sms-deposit.controller';
import { SmsGatewayGuard } from './sms-gateway.guard';

@Module({
  imports: [WalletModule],
  providers: [DepositRequestsService, SmsDepositService, SmsGatewayGuard],
  controllers: [DepositRequestsController, AdminDepositsController, SmsDepositController],
  exports: [DepositRequestsService],
})
export class DepositsModule {}
