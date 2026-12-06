import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { MembershipRole } from '@prisma/client';
import { Auth, MinRole, RequireFeature, Scopes, SessionOnly } from '../common/decorators';
import type { AuthContext } from '../auth/auth-context';
import { OrdersService } from './orders.service';
import { DashboardService } from './dashboard.service';
import { CreateOrderDto, DashboardQueryDto, OrderListDto } from './orders.dto';

@ApiTags('Orders')
@ApiSecurity('api-key')
@Controller()
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly dashboard: DashboardService,
  ) {}

  @Post('orders')
  @Scopes('WRITE')
  @RequireFeature('write')
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a top-up order (panel session or API key)' })
  async create(
    @Auth() auth: AuthContext,
    @Body() body: CreateOrderDto,
    @Headers('idempotency-key') idempotencyHeader?: string,
  ) {
    const result = await this.orders.create(auth.orgId, auth, {
      ...body,
      idempotencyKey: idempotencyHeader ?? body.idempotencyKey,
      metadata: body.metadata as never,
    });
    return {
      order: result.order,
      replayed: result.replayed,
      quota: result.quota ?? null,
    };
  }

  @Get('orders')
  @Scopes('READ')
  @ApiOperation({ summary: 'List orders with filters and pagination' })
  list(@Auth() auth: AuthContext, @Query() query: OrderListDto) {
    return this.orders.list(auth.orgId, query);
  }

  @Get('orders/:id')
  @Scopes('READ')
  @ApiOperation({ summary: 'Get one order' })
  get(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.orders.get(auth.orgId, id);
  }

  @SessionOnly()
  @MinRole(MembershipRole.ADMIN)
  @RequireFeature('write')
  @Post('orders/:id/retry')
  @HttpCode(202)
  @ApiOperation({ summary: 'Re-queue a failed order' })
  retry(@Auth() auth: AuthContext, @Param('id') id: string) {
    return this.orders.retry(auth.orgId, id, auth);
  }

  @SessionOnly()
  @Get('dashboard/stats')
  @ApiOperation({ summary: 'Order volume and success metrics for today / 7d / 30d' })
  stats(@Auth() auth: AuthContext, @Query() query: DashboardQueryDto) {
    return this.dashboard.stats(auth.orgId, query);
  }
}
