import { Controller, Get, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.module';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Liveness probe' })
  live() {
    return { status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (database connectivity)' })
  async ready(@Res({ passthrough: true }) response: Response) {
    const database = await this.prisma.ping();
    if (!database) response.status(503);
    return {
      status: database ? 'ok' : 'degraded',
      checks: { database },
      timestamp: new Date().toISOString(),
    };
  }
}
