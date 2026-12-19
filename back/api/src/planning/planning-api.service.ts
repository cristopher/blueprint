import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  budgetBalanceClp,
  schedule,
  simulate,
  type PlanInput,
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

function addDays(isoDate: string, delta: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`) + delta * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function isValidIsoDate(val?: string | null): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val));
}

@Injectable()
export class PlanningApiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly governance: GovernanceService,
    @Optional() private readonly notificationDispatcher?: NotificationDispatcherService,
  ) {}

  private async getLatestUfRate() {
    const rate = await this.prisma.ufDailyRate.findFirst({
      orderBy: { rateDate: 'desc' },
    });
    if (!rate) return null;
    return {
      date: rate.rateDate,
      clpPerUf: String(Math.round(rate.valueClp)),
      source: rate.source,
    };
  }

  private buildPlanInput(
    projectId: string,
    versionNumber: number,
    tasks: Array<{
      wbsCode: string;
      durationDays: number;
      predecessorsJson: unknown;
      plannedStart: string | null;
    }>,
  ): PlanInput | null {
    if (!tasks.length) return null;
    const validCodes = new Set(tasks.map((t) => t.wbsCode));
    const starts = tasks
      .map((t) => t.plannedStart)
      .filter(isValidIsoDate)
      .sort();
    const startDate = starts[0] || '2026-12-14';

    const planTasks = tasks.map((t) => {
      const rawPreds = Array.isArray(t.predecessorsJson)
        ? (t.predecessorsJson as unknown[]).map((p) => String(p))
        : [];
      const predecessors = [...new Set(rawPreds.filter((p) => validCodes.has(p) && p !== t.wbsCode))];
      return {
        wbs: t.wbsCode,
        durationDays: Math.max(1, Math.round(t.durationDays || 1)),
        predecessors,
      };
    });

    return {
      projectId,
      version: Math.max(1, versionNumber),
      calendar: 'CALENDAR_DAYS',
      startDate,
      tasks: planTasks,
    };
  }

  private async loadAndComputeProject(
    tenantId: string,
    projectId: string,
    intervention?: { constraintId: string; costClp: string; recoverDays: number },
  ) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, tenantId },
      include: {
        buildings: { orderBy: { code: 'asc' } },
        budgetAccounts: { orderBy: { code: 'asc' } },
        planVersions: {
          where: { kind: 'BASE' },
          orderBy: { versionNumber: 'asc' },
          include: { tasks: { orderBy: { wbsCode: 'asc' } } },
        },
        planningConstraints: {
          orderBy: { createdAt: 'desc' },
        },
        planningDecisions: {
          orderBy: { createdAt: 'desc' },
          include: { actionItems: true },
        },
        actionItems: {
          orderBy: { createdAt: 'desc' },
        },
        auditLogs: {
          orderBy: { createdAt: 'desc' },
          take: 15,
        },
      },
    });

    if (!project) {
      throw new NotFoundException('Obra no encontrada en tu constructora.');
    }

    const ufRate = await this.getLatestUfRate();
    const baseVersion = project.planVersions.find((v) => v.tasks.length > 0);
    const taskNames: Record<string, string> = {};
    if (baseVersion) {
      for (const t of baseVersion.tasks) {
        taskNames[t.wbsCode] = t.name;
      }
    }

    const accounts = project.budgetAccounts.map((acc) => {
      const budgetStr = acc.budgetClp !== null ? String(acc.budgetClp) : null;
      const committedStr = acc.committedClp !== null ? String(acc.committedClp) : null;
      const spentStr = acc.spentClp !== null ? String(acc.spentClp) : null;
      const balance = budgetBalanceClp({
        budgetClp: budgetStr,
        committedClp: committedStr ?? '0',
        spentClp: spentStr ?? '0',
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

    if (baseVersion) {
      const basePlan = this.buildPlanInput(
        project.id,
        baseVersion.versionNumber,
        baseVersion.tasks,
      );

      if (basePlan) {
        const baseSchedule = schedule(basePlan);
        const startByWbs = new Map(baseSchedule.tasks.map((t) => [t.wbs, t.earlyStart]));

        const activeConstraints = project.planningConstraints
          .filter((c) => c.status === 'OPEN' || c.status === 'CONFIRMED')
          .map((c) => {
            const targetWbs = startByWbs.has(c.wbsCode)
              ? c.wbsCode
              : basePlan.tasks[0]?.wbs || c.wbsCode;
            const baseStart = startByWbs.get(targetWbs) || basePlan.startDate;
            const slip = Math.max(0, c.slipDays);
            return {
              id: c.id,
              projectId: project.id,
              version: 1,
              planVersion: basePlan.version,
              wbs: targetWbs,
              earliestStart: slip > 0 ? addDays(baseStart, slip) : baseStart,
              state: 'OPEN' as const,
              isHardGate: false,
            };
          });

        const approvedCosts = project.planningDecisions
          .filter((d) => d.status === 'APPROVED')
          .map((d) => ({
            decisionId: d.id,
            version: 1,
            costClp: d.costClp,
          }));

        const valuationDate = ufRate?.date || basePlan.startDate;
        const currentVersion = basePlan.version + project.planningDecisions.filter((d) => d.status === 'APPROVED').length;

        try {
          scenario = simulate({
            baseline: basePlan,
            current: { ...basePlan, version: currentVersion },
            constraints: activeConstraints,
            approvedCosts,
            siteFixedDailyClp: String(project.siteFixedDailyClp),
            costVersion: 1,
            valuationDate,
            ufRate: ufRate
              ? {
                  date: valuationDate,
                  clpPerUf: ufRate.clpPerUf,
                  source: ufRate.source,
                }
              : null,
            ...(intervention ? { intervention } : {}),
          });
        } catch (err) {
          throw new BadRequestException(
            err instanceof Error ? err.message : 'No se pudo simular el escenario con el motor CPM.',
          );
        }
      }
    }

    return {
      id: project.id,
      code: project.code,
      name: project.name,
      location: project.location,
      siteFixedDailyClp: String(project.siteFixedDailyClp),
      buildingsCount: project.buildings.length,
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
        tenantId: ctx.tenantId,
        ...(!isElevated
          ? { id: { in: ctx.projectRoles.map((r) => r.projectId) } }
          : {}),
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });

    const computed = await Promise.all(
      projects.map((p) => this.loadAndComputeProject(ctx.tenantId, p.id)),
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

  private canDecideOnProject(ctx: AuthUserContext, projectId: string): boolean {
    return (
      ctx.tenantRole === 'TENANT_ADMIN' ||
      ctx.tenantRole === 'OPERATIONS_MANAGER' ||
      ctx.projectRoles.some(
        (r) =>
          r.projectId === projectId &&
          ['SITE_ADMIN', 'SITE_CHIEF'].includes(r.role),
      )
    );
  }

  async getProjectDetail(ctx: AuthUserContext, projectId: string) {
    authorizeProjectAccess(ctx, projectId, 'read');
    const detail = await this.loadAndComputeProject(ctx.tenantId, projectId);
    const canDecide = this.canDecideOnProject(ctx, projectId);
    return { ...detail, canDecide };
  }

  async simulateDecision(ctx: AuthUserContext, projectId: string, body: unknown) {
    authorizeProjectAccess(ctx, projectId, 'read');
    const parsed = SimulateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues[0]?.message || 'Parámetros de simulación inválidos.',
      );
    }

    const detail = await this.loadAndComputeProject(ctx.tenantId, projectId, {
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
    if (!this.canDecideOnProject(ctx, projectId)) {
      throw new ForbiddenException(
        'Solo Administración de Obra, Jefatura de Obra o Gerencia puede aprobar o rechazar decisiones.',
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

    const simulated = await this.loadAndComputeProject(ctx.tenantId, projectId, {
      constraintId: constraint.id,
      costClp: parsed.data.costClp,
      recoverDays: parsed.data.recoverDays,
    });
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
