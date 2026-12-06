import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { MembershipRole } from '@prisma/client';
import { Auth, MinRole, SessionOnly } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { SubscriptionsService } from './subscriptions.service';
import { CheckoutDto } from './subscriptions.dto';

@ApiTags('Subscriptions')
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @SessionOnly()
  @Get('current')
  @ApiOperation({ summary: 'Current plan, period, limits and effective entitlements' })
  current(@Auth() auth: AuthContext) {
    return this.subscriptions.current(auth.orgId);
  }

  @SessionOnly()
  @Get('history')
  @ApiOperation({ summary: 'Subscription timeline (upgrades, renewals, cancellations)' })
  history(@Auth() auth: AuthContext) {
    return this.subscriptions.history(auth.orgId);
  }

  @SessionOnly()
  @MinRole(MembershipRole.ADMIN)
  @Post('checkout')
  @HttpCode(200)
  @ApiOperation({ summary: 'Create a hosted checkout to upgrade to Starter or Pro' })
  checkout(@Auth() auth: AuthContext, @Body() body: CheckoutDto) {
    return this.subscriptions.checkout(auth.orgId, auth.userId!, body);
  }

  @SessionOnly()
  @MinRole(MembershipRole.OWNER)
  @Post('cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel at period end (immediate for trial/manual plans)' })
  cancel(@Auth() auth: AuthContext) {
    return this.subscriptions.cancel(auth.orgId, auth.userId!);
  }

  @SessionOnly()
  @MinRole(MembershipRole.OWNER)
  @Post('resume')
  @HttpCode(200)
  @ApiOperation({ summary: 'Revert a scheduled cancellation' })
  resume(@Auth() auth: AuthContext) {
    return this.subscriptions.resume(auth.orgId, auth.userId!);
  }
}
