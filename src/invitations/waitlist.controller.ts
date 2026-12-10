import { Body, Controller, Get, HttpCode, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public, RateLimit } from '../common/decorators';
import { InvitationsService } from './invitations.service';
import { WaitlistDto } from './waitlist.dto';

@ApiTags('Waitlist')
@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly invitations: InvitationsService) {}

  @Public()
  @RateLimit({ points: 5, windowSeconds: 3600, by: 'ip' })
  @Post()
  @HttpCode(202)
  @ApiOperation({ summary: 'Join the beta waitlist (minimal data, explicit consent)' })
  join(@Body() body: WaitlistDto) {
    return this.invitations.submitWaitlist(body);
  }

  // shortcut: a GET unsubscribes; an email scanner may prefetch it. Switch to a POST
  // confirmation if that becomes a problem.
  @Public()
  @Get('unsubscribe')
  @ApiOperation({ summary: 'Unsubscribe from waitlist prospection (signed link)' })
  async unsubscribe(@Query('token') token: string | undefined, @Res() response: Response) {
    const ok = token ? await this.invitations.unsubscribe(token) : false;
    response.status(ok ? 200 : 400).type('html').send(this.invitations.unsubscribePage(ok));
  }
}
