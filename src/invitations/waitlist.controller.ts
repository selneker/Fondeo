import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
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
}
