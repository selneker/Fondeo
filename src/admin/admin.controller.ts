import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, SuperAdmin } from '../common/decorators';
import { PaginationDto } from '../common/dto/pagination.dto';
import type { AuthContext } from '../auth/auth-context';
import { AdminService } from './admin.service';
import {
  AdminAuditLogDto,
  AdminOrganizationListDto,
  AdminSubscriptionDto,
  AdminWalletAdjustmentDto,
  AdminWalletDepositDto,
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

  @Get('wallet/totals')
  @ApiOperation({ summary: 'Internal wallet liability and the upstream reseller balance' })
  walletTotals() {
    return this.admin.walletTotals();
  }

  @Get('organizations/:id/wallet')
  @ApiOperation({ summary: 'Prepaid wallet balance of one organization' })
  organizationWallet(@Param('id') id: string) {
    return this.admin.organizationWallet(id);
  }

  @Get('organizations/:id/wallet/entries')
  @ApiOperation({ summary: 'Wallet ledger of one organization' })
  organizationWalletEntries(@Param('id') id: string, @Query() query: PaginationDto) {
    return this.admin.organizationWalletEntries(id, query);
  }

  @Get('organizations/:id/wallet/deposits')
  @ApiOperation({ summary: 'Offline deposits recorded for one organization' })
  organizationWalletDeposits(@Param('id') id: string, @Query() query: PaginationDto) {
    return this.admin.organizationWalletDeposits(id, query);
  }

  @Post('organizations/:id/wallet/deposits')
  @HttpCode(201)
  @ApiOperation({ summary: 'Record an offline top-up (unique reference) and credit the wallet' })
  depositWallet(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: AdminWalletDepositDto) {
    return this.admin.depositWallet(id, auth.userId!, body);
  }

  @Post('organizations/:id/wallet/adjustments')
  @HttpCode(201)
  @ApiOperation({ summary: 'Manual wallet correction with a mandatory reason' })
  adjustWallet(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: AdminWalletAdjustmentDto) {
    return this.admin.adjustWallet(id, auth.userId!, body);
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
