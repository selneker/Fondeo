import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, SessionOnly } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { PaginationDto } from '../common/dto/pagination.dto';
import { DepositRequestsService } from './deposit-requests.service';
import { CreateDepositRequestDto } from './deposits.dto';

@ApiTags('Wallet')
@Controller('wallet/deposit-requests')
@SessionOnly()
export class DepositRequestsController {
  constructor(private readonly deposits: DepositRequestsService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Open a deposit request (mobile money 60 min, USDT 24 h)' })
  create(@Auth() auth: AuthContext, @Body() body: CreateDepositRequestDto) {
    return this.deposits.request(auth.orgId, auth.userId ?? undefined, body);
  }

  @Get()
  @ApiOperation({ summary: 'Deposit requests of the current organization, newest first' })
  list(@Auth() auth: AuthContext, @Query() query: PaginationDto) {
    return this.deposits.list(auth.orgId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One deposit request of the current organization' })
  get(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.deposits.get(auth.orgId, id);
  }
}