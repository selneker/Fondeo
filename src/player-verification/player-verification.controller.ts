import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Auth, RequireFeature, Scopes } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { PlayerVerificationService } from './player-verification.service';
import { PlayerCheckDto, PlayerCheckHistoryDto } from './player-verification.dto';

@ApiTags('Player verification')
@ApiSecurity('api-key')
@Controller('player-checks')
export class PlayerVerificationController {
  constructor(private readonly verification: PlayerVerificationService) {}

  @Post()
  @HttpCode(200)
  @Scopes('VERIFY_ONLY')
  @RequireFeature('nameVerification')
  @ApiOperation({ summary: 'Resolve a player nickname (cached, daily quota)' })
  check(@Auth() auth: AuthContext, @Body() body: PlayerCheckDto) {
    return this.verification.check(auth.orgId, auth, body);
  }

  @Get()
  @Scopes('READ')
  @ApiOperation({ summary: 'Player-check history' })
  history(@Auth() auth: AuthContext, @Query() query: PlayerCheckHistoryDto) {
    return this.verification.history(auth.orgId, query);
  }
}
