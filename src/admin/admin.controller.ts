import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, SuperAdmin } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { AdminService } from './admin.service';
import {
  AdminAuditLogDto,
  AdminOrganizationListDto,
  AdminSubscriptionDto,
  CreateProviderDto,
  QuotaOverrideDto,
  UpdateProviderDto,
} from './admin.dto';

@ApiTags('Admin')
@SuperAdmin()
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('organizations')
  @ApiOperation({ summary: 'List every organization with plan and usage counts' })
  organizations(@Query() query: AdminOrganizationListDto) {
    return this.admin.listOrganizations(query);
  }

  @Get('organizations/:id')
  @ApiOperation({ summary: 'Organization details' })
  organization(@Param('id') id: string) {
    return this.admin.getOrganization(id);
  }

  @Patch('organizations/:id/subscription')
  @ApiOperation({ summary: 'Manually change plan, status or period end' })
  changeSubscription(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: AdminSubscriptionDto,
  ) {
    return this.admin.changeSubscription(id, auth.userId!, body);
  }

  @Patch('organizations/:id/quotas')
  @ApiOperation({ summary: 'Override daily quotas for one organization' })
  setQuotas(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: QuotaOverrideDto) {
    return this.admin.setQuotaOverride(id, auth.userId!, body);
  }

  @Get('providers')
  @ApiOperation({ summary: 'Upstream providers and their priority' })
  providers() {
    return this.admin.listProviders();
  }

  @Post('providers')
  @ApiOperation({ summary: 'Register an upstream provider' })
  createProvider(@Auth() auth: AuthContext, @Body() body: CreateProviderDto) {
    return this.admin.createProvider(auth.userId!, body);
  }

  @Patch('providers/:code')
  @ApiOperation({ summary: 'Enable/disable or reprioritize an upstream provider' })
  updateProvider(
    @Auth() auth: AuthContext,
    @Param('code') code: string,
    @Body() body: UpdateProviderDto,
  ) {
    return this.admin.updateProvider(code.toUpperCase(), auth.userId!, body);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Search audit logs' })
  auditLogs(@Query() query: AdminAuditLogDto) {
    return this.admin.listAuditLogs(query);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Platform-wide metrics' })
  stats() {
    return this.admin.stats();
  }

  @Post('catalog/sync')
  @ApiOperation({ summary: 'Synchronize the product catalog from the active upstream' })
  syncCatalog(@Auth() auth: AuthContext) {
    return this.admin.syncCatalog(auth.userId!);
  }
}
