import { Module } from '@nestjs/common';
import { InvitationsService } from './invitations.service';
import { WaitlistController } from './waitlist.controller';

@Module({
  controllers: [WaitlistController],
  providers: [InvitationsService],
  exports: [InvitationsService],
})
export class InvitationsModule {}
