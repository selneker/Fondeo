import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';

export interface AuditEntry {
  orgId?: string | null;
  actorUserId?: string | null;
  actorApiKeyId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Prisma.InputJsonValue;
  ip?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Audit failures must never break the business flow. */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          orgId: entry.orgId ?? undefined,
          actorUserId: entry.actorUserId ?? undefined,
          actorApiKeyId: entry.actorApiKeyId ?? undefined,
          action: entry.action,
          targetType: entry.targetType ?? undefined,
          targetId: entry.targetId ?? undefined,
          metadata: entry.metadata,
          ip: entry.ip ?? undefined,
          userAgent: entry.userAgent ?? undefined,
        },
      });
    } catch (error) {
      this.logger.warn(`Failed to write audit log "${entry.action}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
