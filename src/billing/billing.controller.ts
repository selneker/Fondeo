import { Controller, Get, Param, Post, Req, HttpCode } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Public, RateLimit } from '../common/decorators';
import { BillingService } from './billing.service';

@ApiTags('Billing')
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Get('plans')
  @ApiOperation({ summary: 'Public plan catalog and prices' })
  plans() {
    return this.billing.listPlans();
  }

  @Public()
  @RateLimit({ points: 300, windowSeconds: 60, by: 'ip' })
  @Post('webhooks/:provider')
  @HttpCode(200)
  @ApiOperation({ summary: 'Signed subscription webhook (Polar or Lemon Squeezy)' })
  webhook(
    @Param('provider') provider: string,
    @Req() request: RawBodyRequest<Request>,
  ) {
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));
    const headers: Record<string, string | undefined> = {
      'webhook-id': this.header(request, 'webhook-id'),
      'webhook-timestamp': this.header(request, 'webhook-timestamp'),
      'webhook-signature': this.header(request, 'webhook-signature'),
      'x-signature': this.header(request, 'x-signature'),
    };
    return this.billing.handleWebhook(provider, rawBody, headers);
  }

  private header(request: Request, name: string): string | undefined {
    const value = request.headers[name];
    return Array.isArray(value) ? value[0] : value;
  }
}
