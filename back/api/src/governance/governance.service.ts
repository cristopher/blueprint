import { createHash } from 'crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@destraba/database';
import { PrismaService } from '../prisma/prisma.service';

export interface AppendAuditInput {
  tenantId: string;
  projectId?: string | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  folioPrefix?: string;
  payload?: Record<string, unknown>;
}

@Injectable()
export class GovernanceService {
  constructor(private readonly prisma: PrismaService) {}

  async appendAuditEntry(
    tx: Prisma.TransactionClient | PrismaService,
    input: AppendAuditInput,
  ) {
    const previous = await tx.auditLog.findFirst({
      where: {
        tenantId: input.tenantId,
        ...(input.projectId ? { projectId: input.projectId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: { entryHash: true },
    });

    const prevHash = previous?.entryHash || 'GENESIS';
    const count = await tx.auditLog.count({
      where: {
        tenantId: input.tenantId,
        ...(input.projectId ? { projectId: input.projectId } : {}),
        folio: { not: null },
      },
    });
    const prefix = input.folioPrefix || 'BIT';
    const folio = `${prefix}-${String(count + 1).padStart(3, '0')}`;
    const createdAt = new Date();

    const canonical = JSON.stringify({
      tenantId: input.tenantId,
      projectId: input.projectId || null,
      actorEmail: input.actorEmail || null,
      folio,
      action: input.action,
      payload: input.payload || null,
      prevHash,
      ts: createdAt.toISOString(),
    });
    const entryHash = createHash('sha256').update(canonical).digest('hex');

    return tx.auditLog.create({
      data: {
        tenantId: input.tenantId,
        projectId: input.projectId ?? null,
        actorUserId: input.actorUserId ?? null,
        actorEmail: input.actorEmail ?? null,
        folio,
        prevHash,
        entryHash,
        action: input.action,
        payloadJson: (input.payload || undefined) as Prisma.InputJsonValue | undefined,
        createdAt,
      },
    });
  }
}
