import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, SuperAdmin } from '../common/decorators';
import { PaginationDto } from '../common/dto/pagination.dto';
import type { AuthContext } from '../auth/auth-context';
import { AdminService } from './admin.service';
import {
  AdminAuditLogDto,
  AdminCohortDto,
  AdminInvitationDto,
  AdminOrganizationListDto,
  AdminResolveOrderDto,
  AdminSubscriptionDto,
  AdminWaitlistDecisionDto,
  AdminWaitlistListDto,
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

  @Patch('organizations/:id/cohort')
  @ApiOperation({ summary: 'Set the organization cohort (RESELLER or FUN)' })
  setCohort(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: AdminCohortDto) {
    return this.admin.setOrganizationCohort(id, auth.userId!, body.cohort);
  }

  @Get('invitations')
  @ApiOperation({ summary: 'List beta invitations (the code is never returned)' })
  listInvitations(@Query() query: PaginationDto) {
    return this.admin.listInvitations(query);
  }

  @Post('invitations')
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a single-use invitation; the code is returned once' })
  createInvitation(@Auth() auth: AuthContext, @Body() body: AdminInvitationDto) {
    return this.admin.createInvitation(auth.userId!, body);
  }

  @Post('invitations/:id/revoke')
  @HttpCode(200)
  @ApiOperation({ summary: 'Revoke an unused invitation' })
  revokeInvitation(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.admin.revokeInvitation(id, auth.userId!);
  }

  @Get('waitlist')
  @ApiOperation({ summary: 'List beta waitlist entries' })
  listWaitlist(@Query() query: AdminWaitlistListDto) {
    return this.admin.listWaitlist(query);
  }

  @Post('waitlist/:id/approve')
  @HttpCode(201)
  @ApiOperation({ summary: 'Approve a waitlist entry and return its single-use code' })
  approveWaitlist(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: AdminWaitlistDecisionDto) {
    return this.admin.approveWaitlist(id, auth.userId!, body);
  }

  @Post('waitlist/:id/reject')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reject a waitlist entry' })
  rejectWaitlist(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: AdminWaitlistDecisionDto) {
    return this.admin.rejectWaitlist(id, auth.userId!, body.note);
  }

  @Delete('waitlist/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a waitlist entry (right to erasure)' })
  deleteWaitlist(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.admin.deleteWaitlist(id, auth.userId!);
  }

  @Get('orders/reconcile')
  @ApiOperation({ summary: 'Orders waiting for manual reconciliation' })
  reconcileOrders(@Query() query: PaginationDto) {
    return this.admin.listReconcileOrders(query);
  }

  @Post('orders/:id/resolve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Resolve a flagged order: mark it succeeded, or fail it with a refund' })
  resolveOrder(@Auth() auth: AuthContext, @Param('id') id: string, @Body() body: AdminResolveOrderDto) {
    return this.admin.resolveOrder(id, auth.userId!, body);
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
