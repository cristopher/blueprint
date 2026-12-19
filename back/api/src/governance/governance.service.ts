import { createHash } from 'crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma, ScopedTransaction } from '@destraba/database';
import { PrismaService } from '../prisma/prisma.service';

export interface AppendAuditInput {
  tenantId: string;
  projectId?: string | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  folioPrefix?: string;
  payload?: Record<string, unknown> | ((folio: string) => Record<string, unknown>);
}

@Injectable()
export class GovernanceService {
  constructor(private readonly prisma: PrismaService) {}

  async appendAuditEntry(
    tx: Prisma.TransactionClient | ScopedTransaction,
    input: AppendAuditInput,
  ) {
    if (tx === this.prisma) {
      return this.prisma.$transaction(inner => this.appendLocked(inner, input));
    }
    return this.appendLocked(tx, input);
  }

  private async appendLocked(tx: Prisma.TransactionClient | ScopedTransaction, input: AppendAuditInput) {
    const projectId = input.projectId ?? null;
    const stream = projectId ? 'project/' + projectId : 'tenant/' + input.tenantId;
    const advance = (id: string) => tx.auditCounter.upsert({
      where: { id }, create: { id, sequence: 1 }, update: { sequence: { increment: 1 } },
    });
    // Hold the stream row until commit, including when two different prefixes race.
    await advance(stream);
    const previous = await tx.auditLog.findFirst({
      where: { tenantId: input.tenantId, projectId, entryHash: { not: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { entryHash: true, createdAt: true },
    });
    const prevHash = previous?.entryHash ?? 'GENESIS';
    const prefix = input.folioPrefix || 'BIT';
    const { sequence } = await advance(stream + '/' + prefix);
    const folio = prefix + '-' + String(sequence).padStart(3, '0');
    const createdAt = new Date(Math.max(Date.now(), (previous?.createdAt.getTime() ?? 0) + 1));
    const payload = typeof input.payload === 'function' ? input.payload(folio) : input.payload;

    const canonical = JSON.stringify({
      tenantId: input.tenantId,
      projectId: input.projectId || null,
      actorEmail: input.actorEmail || null,
      folio,
      action: input.action,
      payload: payload ?? null,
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
        payloadJson: payload as Prisma.InputJsonValue | undefined,
        createdAt,
      },
    });
  }
}
