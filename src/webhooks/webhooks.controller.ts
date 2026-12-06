import { Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Public, RateLimit } from '../common/decorators';
import { WebhooksService } from './webhooks.service';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Public()
  @RateLimit({ points: 600, windowSeconds: 60, by: 'ip' })
  @Post('topup/:provider')
  @HttpCode(200)
  @ApiOperation({ summary: 'Signed top-up status callback from the upstream' })
  topup(@Param('provider') provider: string, @Req() request: RawBodyRequest<Request>) {
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));
    return this.webhooks.handleTopup(provider, rawBody, {
      'x-signature': this.header(request, 'x-signature'),
      'x-shop2topup-signature': this.header(request, 'x-shop2topup-signature'),
    });
  }

  private header(request: Request, name: string): string | undefined {
    const value = request.headers[name];
    return Array.isArray(value) ? value[0] : value;
  }
}
