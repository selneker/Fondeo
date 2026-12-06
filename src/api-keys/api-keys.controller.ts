import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { MembershipRole } from '@prisma/client';
import { Auth, MinRole, RequireFeature, SessionOnly } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { ApiKeysService } from './api-keys.service';
import { ApiKeyUsageQueryDto, CreateApiKeyDto } from './api-keys.dto';

@ApiTags('API keys')
@Controller('api-keys')
@SessionOnly()
@MinRole(MembershipRole.ADMIN)
@RequireFeature('apiAccess')
export class ApiKeysController {
  constructor(private readonly apiKeys: ApiKeysService) {}

  @Get()
  @ApiOperation({ summary: 'List API keys (secrets are never returned)' })
  list(@Auth() auth: AuthContext) {
    return this.apiKeys.list(auth.orgId);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create an API key; the secret is returned exactly once' })
  create(@Auth() auth: AuthContext, @Body() body: CreateApiKeyDto) {
    return this.apiKeys.create(auth.orgId, auth.userId!, body);
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Revoke an API key immediately' })
  revoke(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.apiKeys.revoke(auth.orgId, id, auth.userId!);
  }

  @Post(':id/rotate')
  @HttpCode(201)
  @ApiOperation({ summary: 'Rotate an API key (old key revoked, new secret returned once)' })
  rotate(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.apiKeys.rotate(auth.orgId, id, auth.userId!);
  }

  @Get(':id/usage')
  @ApiOperation({ summary: 'Daily API key usage for the last 30 days' })
  usage(@Auth() auth: AuthContext, @Param('id') id: string, @Query() query: ApiKeyUsageQueryDto) {
    return this.apiKeys.usage(auth.orgId, id, query.days ?? 30);
  }
}
