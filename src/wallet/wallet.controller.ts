import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, SessionOnly } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { PaginationDto } from '../common/dto/pagination.dto';
import { WalletService } from './wallet.service';

@ApiTags('Wallet')
@Controller('wallet')
@SessionOnly()
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  @ApiOperation({ summary: 'Prepaid wallet balance for the current organization' })
  summary(@Auth() auth: AuthContext) {
    return this.wallet.summary(auth.orgId);
  }

  @Get('entries')
  @ApiOperation({ summary: 'Append-only wallet ledger, newest first' })
  entries(@Auth() auth: AuthContext, @Query() query: PaginationDto) {
    return this.wallet.entries(auth.orgId, query);
  }

  @Get('deposit-instructions')
  @ApiOperation({ summary: 'Where to send a deposit (USDT BEP20 address, mobile-money numbers)' })
  depositInstructions() {
    return this.wallet.depositInstructions();
  }
}
