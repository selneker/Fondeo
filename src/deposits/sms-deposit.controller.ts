import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Public, RateLimit } from '../common/decorators';
import { SmsDepositService } from './sms-deposit.service';
import { SmsDepositDto } from './sms-deposit.dto';
import { SmsGatewayGuard } from './sms-gateway.guard';

@ApiTags('Webhooks')
@Controller('webhooks/sms')
export class SmsDepositController {
  constructor(private readonly sms: SmsDepositService) {}

  @Public()
  @UseGuards(SmsGatewayGuard)
  @RateLimit({ points: 600, windowSeconds: 60, by: 'ip' })
  @Post('deposit')
  @HttpCode(200)
  @ApiOperation({ summary: 'SMS from the dedicated phone: parsed and filed for review (never credited)' })
  ingest(@Body() body: SmsDepositDto, @Req() request: RawBodyRequest<Request>) {
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(body));
    return this.sms.ingest({ body, rawBody });
  }
}
