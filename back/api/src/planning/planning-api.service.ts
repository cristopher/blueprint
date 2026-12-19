import { PlanRepository } from './plan-repository';
import { projectScenario, addDays } from './projection';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  budgetBalanceClp,
  type Scenario,
} from '@destraba/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { GovernanceService } from '../governance/governance.service';
import { NotificationDispatcherService } from '../omnichannel/notification-dispatcher.service';
import { authorizeProjectAccess } from '../common/guards/project.guard';
import type { AuthUserContext } from '../common/tenant-context';

const ACCOUNT_TYPE_NAMES: Record<string, string> = {
  MATERIALES: 'Materiales',
  SUBCONTRATOS: 'Subcontratos',
  PERSONAL: 'Personal',
  MAQUINARIA_PROPIA: 'Maquinaria Propia',
  OTROS_EXPLOTACION: 'Otros Costos de Explotación',
  GASTOS_GENERALES: 'Gastos Generales',
  OTROS_ADMIN: 'Otros Gastos de Administración',
};

const SimulateSchema = z.object({
  constraintId: z.string().min(1),
  costClp: z.string().regex(/^(0|[1-9]\d{0,14})$/, 'Costo CLP inválido'),
  recoverDays: z.number().int().nonnegative(),
});

const DecideSchema = SimulateSchema.extend({
  title: z.string().trim().min(2).max(200).optional(),
  status: z.enum(['APPROVED', 'REJECTED']),
});

@Injectable()
export class PlanningApiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanRepository,
    private readonly governance: GovernanceService,
    @Optional() private readonly notificationDispatcher?: NotificationDispatcherService,
  ) {}

  private async loadAndComputeProject(
    ctx: AuthUserContext,
    projectId: string,
    intervention?: { constraintId: string; costClp: string; recoverDays: number },
  ) {
    const project = await this.plans.read(ctx, projectId);
    const { baseline, current, canPublish } = project;
    const ufRate = current?.ufRate ? { ...current.ufRate, date: current.valuationDate } : null;
    const taskNames = Object.fromEntries((current?.tasks ?? []).map(task => [task.wbs, task.name]));
    const accounts = project.budgetAccounts.map((acc) => {
      const budgetStr = acc.budgetClp !== null ? String(acc.budgetClp) : null;
      const committedStr = acc.committedClp !== null ? String(acc.committedClp) : null;
      const spentStr = acc.spentClp !== null ? String(acc.spentClp) : null;
      const balance = budgetBalanceClp({
        budgetClp: budgetStr,
        committedClp: committedStr,
        spentClp: spentStr,
      });
      return {
        code: acc.code,
        name: ACCOUNT_TYPE_NAMES[acc.accountType] || acc.accountType,
        budgetClp: budgetStr,
        committedClp: committedStr,
        spentClp: spentStr,
        balance,
      };
    });

    let scenario: Scenario | null = null;
    let planError = project.planError;

    if (baseline && current) {
      try {
        scenario = projectScenario(project.id, baseline, current, project.planningConstraints, project.planningDecisions, intervention, project.citedPlans);
      } catch (err) {
        if (intervention) throw new BadRequestException(
          err instanceof Error ? err.message : 'No se pudo simular el escenario con el motor CPM.',
        );
        if (!(err instanceof RangeError || err instanceof z.ZodError)) throw err;
        planError = 'No se pudo calcular el plan. Revisa las fechas, las partidas y sus dependencias.';
      }
    }

    return {
      baseline, current, planError, canPublish: canPublish && !planError, canDecide: canPublish && !planError,
      id: project.id,
      code: project.code,
      name: project.name,
      location: project.location,
      siteFixedDailyClp: current?.siteFixedDailyClp ?? String(project.siteFixedDailyClp),
      buildingsCount: project.buildingsCount,
      ufRate,
      taskNames,
      scenario,
      accounts,
      constraints: project.planningConstraints,
      decisions: project.planningDecisions,
      actionItems: project.actionItems,
      auditLogs: project.auditLogs.map((a) => ({
        id: a.id,
        folio: a.folio,
        action: a.action,
        actorEmail: a.actorEmail,
        prevHash: a.prevHash,
        entryHash: a.entryHash,
        payloadJson: a.payloadJson,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  async getPortfolio(ctx: AuthUserContext) {
    const isElevated =
      ctx.tenantRole === 'TENANT_ADMIN' || ctx.tenantRole === 'OPERATIONS_MANAGER';

    const projects = await this.prisma.project.findMany({
      where: {
        tenantId: ctx.tenantId, status: 'ACTIVE',
        ...(!isElevated
          ? { id: { in: ctx.projectRoles.map((r) => r.projectId) } }
          : {}),
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });

    const computed = await Promise.all(
      projects.map((p) => this.loadAndComputeProject(ctx, p.id)),
    );

    return computed.sort((a, b) => {
      if (a.scenario && !b.scenario) return -1;
      if (!a.scenario && b.scenario) return 1;
      if (a.scenario && b.scenario) {
        const diff = BigInt(b.scenario.totalClp ?? '0') - BigInt(a.scenario.totalClp ?? '0');
        if (diff !== 0n) return diff > 0n ? 1 : -1;
        const delayDiff = (b.scenario.delayDays ?? 0) - (a.scenario.delayDays ?? 0);
        if (delayDiff !== 0) {
          return delayDiff;
        }
      }
      return a.name.localeCompare(b.name);
    });
  }

  async getProjectDetail(ctx: AuthUserContext, projectId: string) {
    return this.loadAndComputeProject(ctx, projectId);
  }

  async simulateDecision(ctx: AuthUserContext, projectId: string, body: unknown) {
    authorizeProjectAccess(ctx, projectId, 'read');
    const parsed = SimulateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message || 'Parámetros de simulación inválidos.',
      );
    }

    const detail = await this.loadAndComputeProject(ctx, projectId, {
      constraintId: parsed.data.constraintId,
      costClp: parsed.data.costClp,
      recoverDays: parsed.data.recoverDays,
    });

    return {
      projectId: detail.id,
      scenario: detail.scenario,
    };
  }

  async resolveDecision(ctx: AuthUserContext, projectId: string, body: unknown) {
    authorizeProjectAccess(ctx, projectId, 'write');
    if (!ctx.projectRoles.some(r => r.projectId === projectId && r.role === 'SITE_ADMIN')) {
      throw new ForbiddenException(
        'Solo el administrador de esta obra puede aprobar o rechazar decisiones.',
      );
    }
    const parsed = DecideSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message || 'Datos de decisión inválidos.',
      );
    }

    const constraint = await this.prisma.planningConstraint.findFirst({
      where: {
        id: parsed.data.constraintId,
        projectId,
        tenantId: ctx.tenantId,
      },
    });
    if (!constraint) {
      throw new NotFoundException('Restricción no encontrada en esta obra.');
    }

    const simulated = await this.loadAndComputeProject(ctx, projectId, {
      constraintId: constraint.id,
      costClp: parsed.data.costClp,
      recoverDays: parsed.data.recoverDays,
    });
    if (!simulated.canDecide) throw new ForbiddenException();
    if (!simulated.scenario) {
      throw new BadRequestException('La obra no tiene una planificación base publicada.');
    }

    const title =
      parsed.data.title ||
      (parsed.data.status === 'APPROVED'
        ? `Gestionar despacho urgente para ${constraint.taskName}`
        : `Rechazar medida sobre ${constraint.taskName}`);

    const savedFolio = await this.prisma.$transaction(async (tx) => {
      const existingDecCount = await tx.planningDecision.count({
        where: { tenantId: ctx.tenantId, projectId },
      });
      const folio = `DEC-${String(existingDecCount + 1).padStart(3, '0')}`;

      const decision = await tx.planningDecision.create({
        data: {
          tenantId: ctx.tenantId,
          projectId,
          constraintId: constraint.id,
          folio,
          wbsCode: constraint.wbsCode,
          title,
          costClp: parsed.data.costClp,
          recoverDays: parsed.data.recoverDays,
          projectedBenefitClp: simulated.scenario!.projectedBenefitClp ?? '0',
          status: parsed.data.status,
          decidedByUserId: ctx.userId,
          decidedByEmail: ctx.email,
        },
      });

      if (parsed.data.status === 'APPROVED') {
        const remainingSlip = Math.max(0, constraint.slipDays - parsed.data.recoverDays);
        await tx.planningConstraint.update({
          where: { id: constraint.id },
          data: {
            slipDays: remainingSlip,
            status: remainingSlip === 0 ? 'RESOLVED' : 'CONFIRMED',
          },
        });

        await tx.actionItem.create({
          data: {
            tenantId: ctx.tenantId,
            projectId,
            decisionId: decision.id,
            title,
            ownerRole: 'Adquisiciones',
            dueDate: addDays(new Date().toISOString().slice(0, 10), 1),
            status: 'PENDING',
          },
        });
      }

      await this.governance.appendAuditEntry(tx, {
        tenantId: ctx.tenantId,
        projectId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        folioPrefix: 'DEC',
        action:
          parsed.data.status === 'APPROVED'
            ? 'PLANNING_DECISION_APPROVED'
            : 'PLANNING_DECISION_REJECTED',
        payload: {
          decisionId: decision.id,
          folio,
          constraintId: constraint.id,
          wbsCode: constraint.wbsCode,
          costClp: parsed.data.costClp,
          recoverDays: parsed.data.recoverDays,
          projectedBenefitClp: simulated.scenario!.projectedBenefitClp ?? '0',
        },
      });

      return folio;
    });

    if (parsed.data.status === 'APPROVED') {
      void this.notificationDispatcher
        ?.dispatch({
          ctx,
          tenantId: ctx.tenantId,
          projectId,
          projectName: simulated.name,
          eventType: 'DECISION_APPROVED',
          whatsappMessage: `✅ *Decisión Aprobada · ${savedFolio}*\nObra: ${simulated.name}\nMedida: ${title}\nCosto autorizado: $${Number(parsed.data.costClp).toLocaleString('es-CL')} CLP · Recupera ${parsed.data.recoverDays} día(s).`,
          voiceObjective: `Informar que jefatura aprobó la decisión ${savedFolio} en ${simulated.name}: ${title}, recuperando ${parsed.data.recoverDays} días.`,
        })
        .catch(() => undefined);
    }

    return this.getProjectDetail(ctx, projectId);
  }
}
