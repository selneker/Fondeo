import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, SuperAdmin } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { PaginationDto } from '../common/dto/pagination.dto';
import { DepositRequestsService } from './deposit-requests.service';
import { SmsDepositService } from './sms-deposit.service';
import { AdminApproveDepositDto, AdminDepositListDto, AdminRejectDepositDto } from './deposits.dto';
import { AdminSmsEventListDto } from './sms-deposit.dto';

@ApiTags('Admin')
@SuperAdmin()
@Controller('admin')
export class AdminDepositsController {
  constructor(
    private readonly deposits: DepositRequestsService,
    private readonly sms: SmsDepositService,
  ) {}

  @Get('deposit-requests')
  @ApiOperation({ summary: 'Deposit requests waiting for review or already decided' })
  list(@Query() query: AdminDepositListDto) {
    return this.deposits.listAll(query);
  }

  @Get('sms-events')
  @ApiOperation({ summary: 'SMS received from the dedicated phone (matched / review queue)' })
  smsEvents(@Query() query: AdminSmsEventListDto) {
    return this.sms.list(query);
  }

  @Post('deposit-requests/:id/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Record the received payment and credit the wallet (phase 1, manual)' })
  approve(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: AdminApproveDepositDto) {
    return this.deposits.approve(id, auth.userId!, body);
  }

  @Post('deposit-requests/:id/reject')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reject a deposit request with a mandatory reason' })
  reject(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: AdminRejectDepositDto) {
    return this.deposits.reject(id, auth.userId!, body.note);
  }

  @Get('payer-numbers')
  @ApiOperation({ summary: 'Payer numbers currently claimed by an organization' })
  payerNumbers(@Query() query: PaginationDto) {
    return this.deposits.listPayerNumbers(query);
  }

  @Delete('payer-numbers/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Release a payer number so another organization can claim it' })
  releasePayerNumber(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.deposits.releasePayerNumber(id, auth.userId!);
  }
}