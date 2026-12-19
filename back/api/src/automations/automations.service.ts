import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import type { Prisma } from '@destraba/database';
import {
  AUTOMATION_ACTIONS,
  AUTOMATION_CONDITIONS,
  AUTOMATION_TRIGGERS,
  CONTACT_TYPE_LABELS,
  MISSION_CHANNEL_LABELS,
  MissionChannels,
  PROJECT_ROLE_LABELS,
  STARTER_AUTOMATION_TEMPLATES,
  TEMPLATE_VARIABLES_HELP,
  evaluateAutomationPipeline,
  interpolateTemplate,
  schedule,
  type AutomationActionStep,
  type AutomationConditionStep,
  type AutomationRuleDefinition,
  type AutomationTriggerConfig,
  type AutomationTriggerType,
  type Category4M,
  type ContactType,
  type MissionChannel,
  type ProjectRole,
  type SiteWorkingItem,
  type WorkingHoursPolicy,
} from '@destraba/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { ContactsService } from '../contacts/contacts.service';
import { GovernanceService } from '../governance/governance.service';
import { RealtimeEventsService } from '../governance/realtime-events.service';
import { EmailChannelService } from '../omnichannel/email-channel.service';
import { RoleSimulatorService } from '../omnichannel/role-simulator.service';
import { VoiceService } from '../voice/voice.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { authorizeProjectAccess } from '../common/guards/project.guard';
import { validationError } from '../common/validation';
import type { AuthUserContext } from '../common/tenant-context';

const TriggerSchema = z.object({
  id: z.string().trim().min(1).default('trg_1'),
  type: z.enum([
    'PO_DELAYED_OR_NO_DISPATCH',
    'WEEKLY_PLAN_SHORTAGE',
    'INBOUND_FIELD_REPORT',
    'OPEN_SCHEDULE_CONSTRAINT',
    'BUDGET_THRESHOLD_EXCEEDED',
    'ACTION_ITEM_OVERDUE',
  ]),
  params: z.record(z.unknown()).default({}),
});

const ConditionSchema = z.object({
  id: z.string().trim().min(1),
  type: z.enum([
    'MATERIAL_CONTAINS',
    'PO_WITHOUT_DISPATCH',
    'IS_CRITICAL_PATH',
    'MIN_FINANCIAL_IMPACT_CLP',
    'MIN_SLIP_DAYS',
    'CATEGORY_4M_IS',
    'IS_HSE_CRITICAL',
  ]),
  params: z.record(z.unknown()).default({}),
});

const ActionSchema = z.object({
  id: z.string().trim().min(1),
  type: z.enum([
    'AGENTIC_CONTACT_MISSION',
    'NOTIFY_INTERNAL_ROLE',
    'CREATE_ACTION_ITEM',
    'CREATE_HITL_PROPOSAL',
    'EMIT_LIVE_ALERT',
    'RECORD_AUDIT_FOLIO',
  ]),
  params: z.record(z.unknown()).default({}),
});

const CreateRuleSchema = z.object({
  projectId: z.string().trim().nullable().optional(),
  name: z.string().trim().min(3, 'Ingresa un nombre descriptivo para la regla').max(140),
  description: z.string().trim().max(400).nullable().optional(),
  enabled: z.boolean().default(true),
  respectWorkingHours: z.boolean().default(true),
  trigger: TriggerSchema,
  conditions: z.array(ConditionSchema).max(10).default([]),
  actions: z.array(ActionSchema).min(1, 'Agrega al menos una acción').max(8),
});

const UpdateRuleSchema = CreateRuleSchema.partial();

const RunRuleSchema = z.object({
  dryRun: z.boolean().default(true),
  projectId: z.string().trim().optional(),
  ignoreWorkingHours: z.boolean().default(false),
  autoSimulateReply: z.boolean().default(false),
});

const AdvanceMissionSchema = z.object({
  action: z.enum([
    'NO_ANSWER_NEXT_CHANNEL',
    'SIMULATE_CONTACT_REPLY',
    'RETRY_CURRENT_CHANNEL',
    'CANCEL',
  ]),
  replyText: z.string().trim().max(1200).optional(),
});

const ACCOUNT_LABELS: Record<string, string> = {
  MATERIALES: 'Materiales',
  SUBCONTRATOS: 'Subcontratos',
  PERSONAL: 'Personal',
  MAQUINARIA_PROPIA: 'Maquinaria Propia',
  OTROS_EXPLOTACION: 'Otros Costos de Explotación',
  GASTOS_GENERALES: 'Gastos Generales',
  OTROS_ADMIN: 'Otros Gastos de Administración',
};

function addDaysIso(days: number): string {
  const ms = Date.now() + Math.max(0, days) * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function normalizeDigits(phone?: string | null): string {
  return String(phone || '')
    .replace(/[^\d]/g, '')
    .slice(-8);
}

@Injectable()
export class AutomationsService {
  private readonly logger = new Logger(AutomationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly contactsService: ContactsService,
    private readonly governance: GovernanceService,
    private readonly realtimeEvents: RealtimeEventsService,
    private readonly emailChannel: EmailChannelService,
    private readonly roleSimulator: RoleSimulatorService,
    @Optional()
    @Inject(forwardRef(() => VoiceService))
    private readonly voiceService?: VoiceService,
    @Optional()
    @Inject(forwardRef(() => WhatsappService))
    private readonly whatsappService?: WhatsappService,
  ) {}

  getCatalog() {
    return {
      triggers: Object.values(AUTOMATION_TRIGGERS),
      conditions: Object.values(AUTOMATION_CONDITIONS),
      actions: Object.values(AUTOMATION_ACTIONS),
      templates: STARTER_AUTOMATION_TEMPLATES,
      variables: TEMPLATE_VARIABLES_HELP,
      channels: MissionChannels.map((c) => ({
        value: c,
        label: MISSION_CHANNEL_LABELS[c],
      })),
    };
  }

  private ensureCanWrite(ctx: AuthUserContext, projectId?: string | null) {
    const isElevated =
      ctx.tenantRole === 'TENANT_ADMIN' || ctx.tenantRole === 'OPERATIONS_MANAGER';
    if (isElevated) return;
    if (!projectId) {
      throw new ForbiddenException(
        'Selecciona una obra asignada o solicita permisos de administración para reglas globales.',
      );
    }
    authorizeProjectAccess(ctx, projectId, 'write');
  }

  private async resolveSystemContext(
    tenantId: string,
    explicitCtx?: AuthUserContext,
  ): Promise<AuthUserContext | null> {
    if (explicitCtx) return explicitCtx;
    const admin = await this.prisma.user.findFirst({
      where: { tenantId, isActive: true },
      orderBy: { createdAt: 'asc' },
      include: { tenant: true, projectRoles: true },
    });
    if (!admin) return null;
    return {
      userId: admin.id,
      tenantId: admin.tenantId,
      tenantSlug: admin.tenant.slug,
      tenantName: admin.tenant.name,
      email: admin.email,
      fullName: admin.fullName,
      tenantRole: admin.tenantRole as AuthUserContext['tenantRole'],
      projectRoles: admin.projectRoles.map((r) => ({
        projectId: r.projectId,
        role: r.role,
      })),
    };
  }

  async ensureStarterRules(tenantId: string) {
    const count = await this.prisma.automationRule.count({ where: { tenantId } });
    if (count > 0) return;

    for (const tpl of STARTER_AUTOMATION_TEMPLATES) {
      await this.prisma.automationRule.create({
        data: {
          tenantId,
          projectId: null,
          name: tpl.name,
          description: tpl.description,
          enabled: true,
          isStarter: true,
          starterKey: tpl.key,
          respectWorkingHours: tpl.respectWorkingHours,
          triggerJson: tpl.trigger as unknown as Prisma.InputJsonValue,
          conditionsJson: tpl.conditions as unknown as Prisma.InputJsonValue,
          actionsJson: tpl.actions as unknown as Prisma.InputJsonValue,
        },
      });
    }
  }

  private mapRuleRow(row: {
    id: string;
    tenantId: string;
    projectId: string | null;
    name: string;
    description: string | null;
    enabled: boolean;
    isStarter: boolean;
    starterKey: string | null;
    respectWorkingHours: boolean;
    triggerJson: unknown;
    conditionsJson: unknown;
    actionsJson: unknown;
    lastRunAt: Date | null;
    runCount: number;
    createdAt: Date;
    updatedAt: Date;
    project?: { id: string; name: string; code: string } | null;
  }) {
    return {
      id: row.id,
      projectId: row.projectId,
      projectName: row.project?.name || null,
      projectCode: row.project?.code || null,
      name: row.name,
      description: row.description,
      enabled: row.enabled,
      isStarter: row.isStarter,
      starterKey: row.starterKey,
      respectWorkingHours: row.respectWorkingHours,
      trigger: row.triggerJson as AutomationTriggerConfig,
      conditions: (Array.isArray(row.conditionsJson)
        ? row.conditionsJson
        : []) as AutomationConditionStep[],
      actions: (Array.isArray(row.actionsJson)
        ? row.actionsJson
        : []) as AutomationActionStep[],
      lastRunAt: row.lastRunAt,
      runCount: row.runCount,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async listRules(ctx: AuthUserContext, projectId?: string) {
    await this.ensureStarterRules(ctx.tenantId);

    if (projectId) {
      authorizeProjectAccess(ctx, projectId, 'read');
    }

    const isElevated =
      ctx.tenantRole === 'TENANT_ADMIN' || ctx.tenantRole === 'OPERATIONS_MANAGER';
    const assignedProjectIds = ctx.projectRoles.map((r) => r.projectId);

    const rows = await this.prisma.automationRule.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(projectId
          ? { OR: [{ projectId }, { projectId: null }] }
          : isElevated
            ? {}
            : { OR: [{ projectId: { in: assignedProjectIds } }, { projectId: null }] }),
      },
      include: {
        project: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ isStarter: 'desc' }, { createdAt: 'asc' }],
    });

    return rows.map((r) => this.mapRuleRow(r));
  }

  async createRule(ctx: AuthUserContext, input: unknown) {
    const parsed = CreateRuleSchema.safeParse(input);
    if (!parsed.success) {
      throw validationError(parsed.error);
    }

    const projectId =
      parsed.data.projectId && parsed.data.projectId.length > 0
        ? parsed.data.projectId
        : null;
    this.ensureCanWrite(ctx, projectId);

    const created = await this.prisma.automationRule.create({
      data: {
        tenantId: ctx.tenantId,
        projectId,
        name: parsed.data.name,
        description: parsed.data.description || null,
        enabled: parsed.data.enabled,
        isStarter: false,
        respectWorkingHours: parsed.data.respectWorkingHours,
        triggerJson: parsed.data.trigger as unknown as Prisma.InputJsonValue,
        conditionsJson: parsed.data.conditions as unknown as Prisma.InputJsonValue,
        actionsJson: parsed.data.actions as unknown as Prisma.InputJsonValue,
      },
      include: {
        project: { select: { id: true, name: true, code: true } },
      },
    });

    await this.governance
      .appendAuditEntry(this.prisma, {
        tenantId: ctx.tenantId,
        projectId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        folioPrefix: 'AUT',
        action: 'AUTOMATION_RULE_CREATED',
        payload: { ruleId: created.id, name: created.name },
      })
      .catch(() => null);

    return this.mapRuleRow(created);
  }

  async updateRule(ctx: AuthUserContext, id: string, input: unknown) {
    const parsed = UpdateRuleSchema.safeParse(input);
    if (!parsed.success) {
      throw validationError(parsed.error);
    }

    const existing = await this.prisma.automationRule.findFirst({
      where: { id, tenantId: ctx.tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Regla de automatización no encontrada.');
    }

    const nextProjectId =
      parsed.data.projectId !== undefined
        ? parsed.data.projectId && parsed.data.projectId.length > 0
          ? parsed.data.projectId
          : null
        : existing.projectId;

    this.ensureCanWrite(ctx, nextProjectId);

    const updated = await this.prisma.automationRule.update({
      where: { id: existing.id },
      data: {
        projectId: nextProjectId,
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.description !== undefined
          ? { description: parsed.data.description || null }
          : {}),
        ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
        ...(parsed.data.respectWorkingHours !== undefined
          ? { respectWorkingHours: parsed.data.respectWorkingHours }
          : {}),
        ...(parsed.data.trigger !== undefined
          ? { triggerJson: parsed.data.trigger as unknown as Prisma.InputJsonValue }
          : {}),
        ...(parsed.data.conditions !== undefined
          ? { conditionsJson: parsed.data.conditions as unknown as Prisma.InputJsonValue }
          : {}),
        ...(parsed.data.actions !== undefined
          ? { actionsJson: parsed.data.actions as unknown as Prisma.InputJsonValue }
          : {}),
      },
      include: {
        project: { select: { id: true, name: true, code: true } },
      },
    });

    await this.governance
      .appendAuditEntry(this.prisma, {
        tenantId: ctx.tenantId,
        projectId: updated.projectId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        folioPrefix: 'AUT',
        action: 'AUTOMATION_RULE_UPDATED',
        payload: { ruleId: updated.id, name: updated.name, enabled: updated.enabled },
      })
      .catch(() => null);

    return this.mapRuleRow(updated);
  }

  async deleteRule(ctx: AuthUserContext, id: string) {
    const existing = await this.prisma.automationRule.findFirst({
      where: { id, tenantId: ctx.tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Regla no encontrada.');
    }

    this.ensureCanWrite(ctx, existing.projectId);

    await this.prisma.automationRule.delete({ where: { id: existing.id } });

    await this.governance
      .appendAuditEntry(this.prisma, {
        tenantId: ctx.tenantId,
        projectId: existing.projectId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        folioPrefix: 'AUT',
        action: 'AUTOMATION_RULE_DELETED',
        payload: { ruleId: existing.id, name: existing.name },
      })
      .catch(() => null);

    return { ok: true };
  }

  async buildWorkingItems(params: {
    tenantId: string;
    projectId?: string | null;
    scopedEntityIds?: string[];
  }): Promise<{
    items: SiteWorkingItem[];
    primaryWorkingHours?: Partial<WorkingHoursPolicy> | null;
  }> {
    const projects = await this.prisma.project.findMany({
      where: {
        tenantId: params.tenantId,
        ...(params.projectId ? { id: params.projectId } : {}),
      },
      include: {
        budgetAccounts: true,
        resources: {
          include: {
            stocks: true,
            purchaseOrders: { where: { status: 'OPEN' } },
          },
        },
        purchaseOrders: {
          where: { status: 'OPEN' },
          include: { resource: true },
        },
        planVersions: {
          where: { kind: 'BASE' },
          orderBy: { versionNumber: 'asc' },
          include: { tasks: { orderBy: { wbsCode: 'asc' } } },
        },
        planningConstraints: {
          where: { status: { in: ['OPEN', 'CONFIRMED'] } },
          orderBy: { createdAt: 'desc' },
        },
        actionItems: {
          where: { status: 'PENDING' },
          orderBy: { createdAt: 'desc' },
        },
        siteEvents: {
          orderBy: { createdAt: 'desc' },
          take: 15,
        },
      },
    });

    const items: SiteWorkingItem[] = [];
    const nowMs = Date.now();

    for (const proj of projects) {
      const baseVer = proj.planVersions.find((v) => v.tasks.length > 0);
      const criticalWbs = new Set<string>();
      let defaultCriticalTaskLabel = 'Partida crítica de obra';

      if (baseVer && baseVer.tasks.length > 0) {
        const validCodes = new Set(baseVer.tasks.map((t) => t.wbsCode));
        const starts = baseVer.tasks
          .map((t) => t.plannedStart)
          .filter((s): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s)))
          .sort();
        try {
          const cpm = schedule({
            projectId: proj.id,
            version: Math.max(1, baseVer.versionNumber),
            calendar: 'CALENDAR_DAYS',
            startDate: starts[0] || '2026-12-14',
            tasks: baseVer.tasks.map((t) => ({
              wbs: t.wbsCode,
              durationDays: Math.max(1, Math.round(t.durationDays || 1)),
              predecessors: Array.isArray(t.predecessorsJson)
                ? (t.predecessorsJson as unknown[])
                    .map(String)
                    .filter((p) => validCodes.has(p) && p !== t.wbsCode)
                : [],
            })),
          });
          for (const w of cpm.criticalWbs) criticalWbs.add(w);
          const firstCrit = baseVer.tasks.find((t) => criticalWbs.has(t.wbsCode)) || baseVer.tasks[0];
          if (firstCrit) {
            defaultCriticalTaskLabel = `${firstCrit.wbsCode} · ${firstCrit.name}`;
          }
        } catch {
          // Ignore malformed graph on working item projection
        }
      }

      // 1) Open Purchase Orders + Stock Shortages
      for (const po of proj.purchaseOrders) {
        if (po.remainingQty <= 0) continue;

        const delayDays = po.promisedDate
          ? Math.max(0, Math.floor((nowMs - po.promisedDate.getTime()) / 86_400_000))
          : !po.dispatchRequested
            ? Math.max(1, Math.floor((nowMs - po.createdAt.getTime()) / 86_400_000) || 2)
            : 0;

        const contact = await this.contactsService.resolveBestExternalContact({
          tenantId: params.tenantId,
          projectId: proj.id,
          supplierName: po.supplierName,
          materialName: po.resource.name,
          contactType: 'SUPPLIER',
        });

        const estSlip = !po.dispatchRequested || delayDays > 0 ? Math.max(2, delayDays) : 0;
        const estAmount = estSlip * proj.siteFixedDailyClp;

        items.push({
          id: `po_${po.id}`,
          entityType: 'PURCHASE_ORDER',
          entityId: po.id,
          projectId: proj.id,
          projectName: proj.name,
          title: `${po.poNumber} · ${po.resource.name}`,
          subtitle: `${po.supplierName} · Saldo ${po.remainingQty.toLocaleString('es-CL')} ${po.resource.unit} (${po.dispatchRequested ? 'despacho pedido' : 'sin despacho solicitado'})`,
          category4m: 'MATERIALES',
          amountClp: estAmount,
          slipDays: estSlip,
          isCriticalPath: true,
          isHseCritical: false,
          shortageQty: po.remainingQty,
          unit: po.resource.unit,
          materialName: po.resource.name,
          poNumber: po.poNumber,
          supplierName: po.supplierName,
          poDispatchRequested: po.dispatchRequested,
          poDelayDays: delayDays,
          overdueHours: delayDays * 24,
          budgetUsagePct: 0,
          matchedContactId: contact?.id,
          matchedContactName: contact ? `${contact.name} (${contact.company || 'Proveedor'})` : po.supplierName,
          matchedContactPhone: contact?.phone || undefined,
          matchedContactEmail: contact?.email || undefined,
          vars: {
            obra: proj.name,
            material: po.resource.name,
            faltante: `${po.remainingQty.toLocaleString('es-CL')} ${po.resource.unit}`,
            oc: po.poNumber,
            proveedor: contact?.company || po.supplierName,
            dias_atraso: estSlip,
            partida: defaultCriticalTaskLabel,
            monto_riesgo: `$${estAmount.toLocaleString('es-CL')}`,
          },
        });

        // Also surface stock gap when warehouse on-hand/available is below ordered requirement
        const matchingRes = proj.resources.find((r) => r.id === po.resourceId);
        const available = matchingRes
          ? matchingRes.stocks.reduce((acc, s) => acc + s.availableQty, 0)
          : 0;
        if (available < po.orderedQty && !po.dispatchRequested) {
          const gap = Number((po.orderedQty - available).toFixed(2));
          items.push({
            id: `shortage_po_${po.id}`,
            entityType: 'STOCK_SHORTAGE',
            entityId: po.id,
            projectId: proj.id,
            projectName: proj.name,
            title: `Faltante en bodega: ${po.resource.name}`,
            subtitle: `Disponible ${available} ${po.resource.unit} de ${po.orderedQty} requeridos · ${po.poNumber} sin despacho`,
            category4m: 'MATERIALES',
            amountClp: estAmount,
            slipDays: estSlip,
            isCriticalPath: true,
            isHseCritical: false,
            shortageQty: gap,
            unit: po.resource.unit,
            materialName: po.resource.name,
            poNumber: po.poNumber,
            supplierName: po.supplierName,
            poDispatchRequested: po.dispatchRequested,
            poDelayDays: delayDays,
            overdueHours: delayDays * 24,
            budgetUsagePct: 0,
            matchedContactId: contact?.id,
            matchedContactName: contact ? `${contact.name} (${contact.company || 'Proveedor'})` : po.supplierName,
            matchedContactPhone: contact?.phone || undefined,
            matchedContactEmail: contact?.email || undefined,
            vars: {
              obra: proj.name,
              material: po.resource.name,
              faltante: `${gap.toLocaleString('es-CL')} ${po.resource.unit}`,
              oc: po.poNumber,
              proveedor: contact?.company || po.supplierName,
              dias_atraso: estSlip,
              partida: defaultCriticalTaskLabel,
              monto_riesgo: `$${estAmount.toLocaleString('es-CL')}`,
            },
          });
        }
      }

      // 2) Open Planning Constraints
      for (const c of proj.planningConstraints) {
        const isCrit = criticalWbs.size === 0 ? true : criticalWbs.has(c.wbsCode);
        const riskClp = Math.max(1, c.slipDays) * proj.siteFixedDailyClp;
        const contact = await this.contactsService.resolveBestExternalContact({
          tenantId: params.tenantId,
          projectId: proj.id,
          materialName: c.materialName || c.taskName,
          contactType: c.materialName ? 'SUPPLIER' : 'SUBCONTRACTOR',
        });

        items.push({
          id: `constraint_${c.id}`,
          entityType: 'CONSTRAINT',
          entityId: c.id,
          projectId: proj.id,
          projectName: proj.name,
          wbsCode: c.wbsCode,
          title: `${c.wbsCode} · ${c.taskName}`,
          subtitle: `${c.cause} (+${c.slipDays} días${isCrit ? ' · Ruta crítica' : ''})`,
          category4m: c.materialName ? 'MATERIALES' : 'MANO_DE_OBRA',
          amountClp: riskClp,
          slipDays: c.slipDays,
          isCriticalPath: isCrit,
          isHseCritical: false,
          shortageQty: c.shortageQty ?? 0,
          unit: c.unit ?? undefined,
          materialName: c.materialName ?? undefined,
          poNumber: c.erpPoNumber ?? undefined,
          poDispatchRequested: c.erpSummary
            ? !c.erpSummary.toLowerCase().includes('sin despacho')
            : undefined,
          poDelayDays: c.slipDays,
          overdueHours: Math.max(1, Math.floor((nowMs - c.createdAt.getTime()) / 3_600_000)),
          budgetUsagePct: 0,
          matchedContactId: contact?.id,
          matchedContactName: contact?.name,
          matchedContactPhone: contact?.phone || undefined,
          matchedContactEmail: contact?.email || undefined,
          vars: {
            obra: proj.name,
            material: c.materialName || c.taskName,
            faltante: c.shortageQty ? `${c.shortageQty} ${c.unit || 'unid.'}` : 'restricción activa',
            oc: c.erpPoNumber || 'por emitir',
            proveedor: contact?.company || 'Proveedor de obra',
            dias_atraso: c.slipDays,
            partida: `${c.wbsCode} · ${c.taskName}`,
            monto_riesgo: `$${riskClp.toLocaleString('es-CL')}`,
          },
        });
      }

      // 3) Inbound Site Events (excluding outbound system messages)
      for (const ev of proj.siteEvents) {
        if (ev.senderName?.includes('Correo saliente')) continue;
        if (ev.rawText.includes('Alerta Preventiva Destraba')) continue;

        items.push({
          id: `event_${ev.id}`,
          entityType: 'SITE_EVENT',
          entityId: ev.id,
          projectId: proj.id,
          projectName: proj.name,
          title: `${ev.senderName || ev.senderRef} (${ev.channel})`,
          subtitle: ev.rawText.slice(0, 140),
          category4m: (ev.category4m as Category4M | null) || 'MANO_DE_OBRA',
          amountClp: ev.isHseCritical ? proj.siteFixedDailyClp * 2 : 0,
          slipDays: ev.isHseCritical ? 2 : 1,
          isCriticalPath: ev.isHseCritical,
          isHseCritical: ev.isHseCritical,
          shortageQty: 0,
          poDelayDays: 0,
          overdueHours: 0,
          budgetUsagePct: 0,
          vars: {
            obra: proj.name,
            canal: ev.channel,
            material: ev.category4m || 'Terreno',
            faltante: 'reporte en terreno',
            oc: 'N/A',
            proveedor: ev.senderName || ev.senderRef,
            dias_atraso: ev.isHseCritical ? 2 : 1,
            partida: ev.rawText.slice(0, 110),
            monto_riesgo: `$${proj.siteFixedDailyClp.toLocaleString('es-CL')}`,
          },
        });
      }

      // 4) Budget Accounts (7 canonical accounts)
      for (const acc of proj.budgetAccounts) {
        if (!acc.budgetClp || acc.budgetClp <= 0) continue;
        const used = (acc.committedClp || 0) + (acc.spentClp || 0);
        const pct = Math.round((used / acc.budgetClp) * 100);
        const accLabel = ACCOUNT_LABELS[acc.accountType] || acc.accountType;

        items.push({
          id: `budget_${acc.id}`,
          entityType: 'BUDGET_ACCOUNT',
          entityId: acc.id,
          projectId: proj.id,
          projectName: proj.name,
          title: `Cuenta ${acc.code} · ${accLabel}`,
          subtitle: `${pct}% utilizado ($${used.toLocaleString('es-CL')} de $${acc.budgetClp.toLocaleString('es-CL')})`,
          category4m: acc.accountType === 'MATERIALES' ? 'MATERIALES' : 'METODO',
          amountClp: used,
          slipDays: 0,
          isCriticalPath: false,
          isHseCritical: false,
          shortageQty: 0,
          materialName: accLabel,
          poDelayDays: 0,
          overdueHours: 0,
          budgetUsagePct: pct,
          vars: {
            obra: proj.name,
            material: `Cuenta ${acc.code} ${accLabel}`,
            faltante: `${pct}% del presupuesto`,
            oc: acc.code,
            proveedor: proj.name,
            dias_atraso: 0,
            partida: `Presupuesto ${accLabel}`,
            monto_riesgo: `$${used.toLocaleString('es-CL')}`,
          },
        });
      }

      // 5) Pending Action Items
      for (const ai of proj.actionItems) {
        const ageHours = Math.max(
          0,
          Math.round((nowMs - ai.createdAt.getTime()) / 3_600_000),
        );
        items.push({
          id: `action_${ai.id}`,
          entityType: 'ACTION_ITEM',
          entityId: ai.id,
          projectId: proj.id,
          projectName: proj.name,
          title: ai.title,
          subtitle: `Responsable: ${ai.ownerRole} · Plazo ${ai.dueDate} (${ageHours}h abierta)`,
          category4m: 'METODO',
          amountClp: proj.siteFixedDailyClp,
          slipDays: 1,
          isCriticalPath: false,
          isHseCritical: false,
          shortageQty: 0,
          poDelayDays: 0,
          overdueHours: ageHours,
          budgetUsagePct: 0,
          vars: {
            obra: proj.name,
            material: ai.ownerRole,
            faltante: ai.title,
            oc: ai.dueDate,
            proveedor: ai.ownerRole,
            dias_atraso: 1,
            partida: ai.title,
            monto_riesgo: `$${proj.siteFixedDailyClp.toLocaleString('es-CL')}`,
          },
        });
      }
    }

    const filteredItems =
      params.scopedEntityIds && params.scopedEntityIds.length > 0
        ? items.filter((i) => params.scopedEntityIds!.includes(i.entityId))
        : items;

    const primaryWorkingHours = (projects[0]?.workingHoursJson || null) as
      | Partial<WorkingHoursPolicy>
      | null;

    return { items: filteredItems, primaryWorkingHours };
  }

  async runRule(ctx: AuthUserContext, ruleId: string, rawBody: unknown) {
    const parsed = RunRuleSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw validationError(parsed.error);
    }

    const row = await this.prisma.automationRule.findFirst({
      where: { id: ruleId, tenantId: ctx.tenantId },
      include: { project: { select: { id: true, name: true, code: true } } },
    });
    if (!row) {
      throw new NotFoundException('Regla no encontrada.');
    }

    const effectiveProjectId = parsed.data.projectId || row.projectId || undefined;
    if (effectiveProjectId) {
      authorizeProjectAccess(ctx, effectiveProjectId, parsed.data.dryRun ? 'read' : 'write');
    }

    return this.executeRuleInternal({
      ctx,
      ruleRow: row,
      dryRun: parsed.data.dryRun,
      projectId: effectiveProjectId,
      triggerSource: 'MANUAL',
      ignoreWorkingHours: parsed.data.ignoreWorkingHours,
      autoSimulateReply: parsed.data.autoSimulateReply,
    });
  }

  async triggerByEvent(params: {
    tenantId: string;
    projectId?: string | null;
    triggerType: AutomationTriggerType;
    scopedEntityIds?: string[];
    ctx?: AuthUserContext;
  }) {
    await this.ensureStarterRules(params.tenantId);

    const authCtx = await this.resolveSystemContext(params.tenantId, params.ctx);
    if (!authCtx) return [];

    const rules = await this.prisma.automationRule.findMany({
      where: {
        tenantId: params.tenantId,
        enabled: true,
        ...(params.projectId
          ? { OR: [{ projectId: params.projectId }, { projectId: null }] }
          : {}),
      },
      include: { project: { select: { id: true, name: true, code: true } } },
    });

    const matchingRules = rules.filter((r) => {
      const trg = r.triggerJson as AutomationTriggerConfig | null;
      return trg?.type === params.triggerType;
    });

    const results = [];
    for (const ruleRow of matchingRules) {
      const res = await this.executeRuleInternal({
        ctx: authCtx,
        ruleRow,
        dryRun: false,
        projectId: params.projectId || ruleRow.projectId || undefined,
        triggerSource: 'EVENT',
        ignoreWorkingHours: false,
        autoSimulateReply: false,
        scopedEntityIds: params.scopedEntityIds,
      }).catch((err) => {
        this.logger.warn(`Error ejecutando regla automática ${ruleRow.id}: ${String(err)}`);
        return null;
      });
      if (res) results.push(res);
    }

    return results;
  }

  private async executeRuleInternal(params: {
    ctx: AuthUserContext;
    ruleRow: {
      id: string;
      tenantId: string;
      projectId: string | null;
      name: string;
      description: string | null;
      enabled: boolean;
      respectWorkingHours: boolean;
      triggerJson: unknown;
      conditionsJson: unknown;
      actionsJson: unknown;
    };
    dryRun: boolean;
    projectId?: string;
    triggerSource: 'MANUAL' | 'EVENT';
    ignoreWorkingHours: boolean;
    autoSimulateReply: boolean;
    scopedEntityIds?: string[];
  }) {
    const { ctx, ruleRow, dryRun } = params;
    const ruleDef: AutomationRuleDefinition = {
      id: ruleRow.id,
      name: ruleRow.name,
      description: ruleRow.description,
      enabled: ruleRow.enabled,
      respectWorkingHours: params.ignoreWorkingHours ? false : ruleRow.respectWorkingHours,
      projectId: params.projectId || ruleRow.projectId,
      trigger: ruleRow.triggerJson as AutomationTriggerConfig,
      conditions: (Array.isArray(ruleRow.conditionsJson)
        ? ruleRow.conditionsJson
        : []) as AutomationConditionStep[],
      actions: (Array.isArray(ruleRow.actionsJson)
        ? ruleRow.actionsJson
        : []) as AutomationActionStep[],
    };

    const { items, primaryWorkingHours } = await this.buildWorkingItems({
      tenantId: ctx.tenantId,
      projectId: params.projectId || ruleRow.projectId,
      scopedEntityIds: params.scopedEntityIds,
    });

    const evalRes = evaluateAutomationPipeline({
      rule: ruleDef,
      candidateItems: items,
      projectWorkingHours: primaryWorkingHours,
    });

    this.logger.log(
      `[AUTOMATION RUN] rule="${ruleDef.name}" mode=${dryRun ? 'DRY_RUN' : 'LIVE'} source=${params.triggerSource} evaluated=${evalRes.initialCount} matched=${evalRes.matchedItems.length} deferredHours=${evalRes.deferredByWorkingHours}`,
    );

    let missionsCreated = 0;
    const createdMissionIds: string[] = [];
    const actionEffects: string[] = [];

    if (!dryRun && evalRes.matchedItems.length > 0 && !evalRes.deferredByWorkingHours) {
      // Limit live executions per run to 3 items to avoid flooding external channels
      const targetItems = evalRes.matchedItems.slice(0, 3);

      for (const item of targetItems) {
        for (const act of ruleDef.actions) {
          const effect = await this.executeLiveAction({
            ctx,
            ruleId: ruleDef.id,
            ruleName: ruleDef.name,
            item,
            action: act,
            autoSimulateReply: params.autoSimulateReply,
          });
          if (effect.missionId && effect.createdNewMission) {
            missionsCreated += 1;
            createdMissionIds.push(effect.missionId);
          }
          if (effect.summary) {
            actionEffects.push(effect.summary);
          }
        }
      }

      await this.prisma.automationRule.update({
        where: { id: ruleRow.id },
        data: {
          lastRunAt: new Date(),
          runCount: { increment: 1 },
        },
      });
    }

    const status = evalRes.deferredByWorkingHours ? 'DEFERRED_HOURS' : 'COMPLETED';
    const summary = dryRun
      ? `Simulación sin envíos: ${evalRes.initialCount} revisados → ${evalRes.matchedItems.length} cumplen la regla.`
      : evalRes.deferredByWorkingHours
        ? `Pospuesta por horario laboral: ${evalRes.matchedItems.length} coincidencia(s) quedaron en cola para la apertura de jornada.`
        : evalRes.matchedItems.length === 0
          ? 'Ejecutada sin coincidencias activas en este momento.'
          : `Ejecutada sobre ${Math.min(3, evalRes.matchedItems.length)} registro(s): ${actionEffects.slice(0, 3).join(' · ') || 'acciones aplicadas'}.`;

    const savedRun = await this.prisma.automationRun.create({
      data: {
        tenantId: ctx.tenantId,
        projectId: params.projectId || ruleRow.projectId || null,
        ruleId: ruleRow.id,
        mode: dryRun ? 'DRY_RUN' : 'LIVE',
        triggerSource: params.triggerSource,
        status,
        itemsEvaluated: evalRes.initialCount,
        itemsMatched: evalRes.matchedItems.length,
        missionsCreated,
        summary,
        traceJson: evalRes.traces as unknown as Prisma.InputJsonValue,
      },
    });

    if (createdMissionIds.length > 0) {
      await this.prisma.agentMission.updateMany({
        where: { id: { in: createdMissionIds }, tenantId: ctx.tenantId },
        data: { runId: savedRun.id },
      });
    }

    return {
      runId: savedRun.id,
      mode: savedRun.mode,
      status: savedRun.status,
      summary: savedRun.summary,
      itemsEvaluated: evalRes.initialCount,
      itemsMatched: evalRes.matchedItems.length,
      missionsCreated,
      deferredByWorkingHours: evalRes.deferredByWorkingHours,
      workingHoursReason: evalRes.workingHoursReason,
      bypassedWorkingHoursForHse: evalRes.bypassedWorkingHoursForHse,
      traces: evalRes.traces,
      createdAt: savedRun.createdAt,
    };
  }

  private async resolveActionRecipient(params: {
    tenantId: string;
    projectId: string;
    item: SiteWorkingItem;
    actionParams: Record<string, unknown>;
  }): Promise<{
    contactId?: string;
    name: string;
    roleOrTypeLabel: string;
    phone?: string;
    email?: string;
    notes?: string;
  }> {
    const mode = String(params.actionParams.targetMode || 'PO_SUPPLIER_MATCH');

    if (mode === 'PROJECT_ROLE') {
      const role = String(params.actionParams.projectRole || 'WAREHOUSE_KEEPER') as ProjectRole;
      const binding = await this.prisma.userProjectRole.findFirst({
        where: {
          tenantId: params.tenantId,
          projectId: params.projectId,
          role,
        },
        include: { user: true },
      });
      if (binding?.user) {
        return {
          name: binding.user.fullName,
          roleOrTypeLabel: PROJECT_ROLE_LABELS[role] || role,
          phone: binding.user.phone || undefined,
          email: binding.user.email,
        };
      }
    }

    const contact = await this.contactsService.resolveBestExternalContact({
      tenantId: params.tenantId,
      projectId: params.projectId,
      contactId:
        mode === 'SPECIFIC_CONTACT' && params.actionParams.contactId
          ? String(params.actionParams.contactId)
          : params.item.matchedContactId,
      supplierName: mode === 'PO_SUPPLIER_MATCH' ? params.item.supplierName : undefined,
      materialName: params.item.materialName,
      contactType: params.actionParams.contactType
        ? String(params.actionParams.contactType)
        : 'SUPPLIER',
    });

    if (contact) {
      const typeLabel =
        CONTACT_TYPE_LABELS[contact.contactType as ContactType] || contact.contactType;
      return {
        contactId: contact.id,
        name: contact.name,
        roleOrTypeLabel: contact.company ? `${typeLabel} · ${contact.company}` : typeLabel,
        phone: contact.phone || undefined,
        email: contact.email || undefined,
        notes: contact.agentNotes || undefined,
      };
    }

    // Fallback to internal warehouse/chief if external directory has no match
    const fallbackAdmin = await this.prisma.user.findFirst({
      where: { tenantId: params.tenantId, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    return {
      name: params.item.supplierName || fallbackAdmin?.fullName || 'Contacto de Obra',
      roleOrTypeLabel: 'Proveedor / Responsable',
      phone: fallbackAdmin?.phone || undefined,
      email: fallbackAdmin?.email,
    };
  }

  private async executeLiveAction(params: {
    ctx: AuthUserContext;
    ruleId: string;
    ruleName: string;
    item: SiteWorkingItem;
    action: AutomationActionStep;
    autoSimulateReply: boolean;
  }): Promise<{ summary: string; missionId?: string; createdNewMission?: boolean }> {
    const { ctx, item, action } = params;
    const p = action.params;

    switch (action.type) {
      case 'AGENTIC_CONTACT_MISSION': {
        // Anti-spam idempotency: reuse open mission for same rule + entity
        const existingMission = await this.prisma.agentMission.findFirst({
          where: {
            tenantId: ctx.tenantId,
            ruleId: params.ruleId,
            entityId: item.entityId,
            status: { in: ['IN_PROGRESS', 'WAITING_REPLY'] },
          },
        });
        if (existingMission) {
          return {
            summary: `Gestión ya en curso con ${existingMission.targetName} (${MISSION_CHANNEL_LABELS[existingMission.currentChannel as MissionChannel] || existingMission.currentChannel})`,
            missionId: existingMission.id,
            createdNewMission: false,
          };
        }

        const recipient = await this.resolveActionRecipient({
          tenantId: ctx.tenantId,
          projectId: item.projectId,
          item,
          actionParams: p,
        });

        const ladderRaw = Array.isArray(p.channelLadder)
          ? (p.channelLadder as MissionChannel[]).filter((c) => MissionChannels.includes(c))
          : (['CALL', 'WHATSAPP', 'EMAIL', 'ESCALATE_INTERNAL'] as MissionChannel[]);
        const ladder: MissionChannel[] =
          ladderRaw.length > 0
            ? ladderRaw
            : ['CALL', 'WHATSAPP', 'EMAIL', 'ESCALATE_INTERNAL'];

        const expectedFields = String(p.expectedFieldsText || 'fecha_despacho, compromiso')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

        const interpolatedGoal = interpolateTemplate(
          String(
            p.objectiveTemplate ||
              'Confirmar fecha y hora exacta de despacho de {{material}} ({{oc}}) para {{obra}}.',
          ),
          item,
        );

        const slaMinutes = Math.max(5, Number(p.slaMinutes ?? 30) || 30);

        const mission = await this.prisma.agentMission.create({
          data: {
            tenantId: ctx.tenantId,
            projectId: item.projectId,
            ruleId: params.ruleId,
            contactId: recipient.contactId ?? null,
            targetName: recipient.name,
            targetRoleOrType: recipient.roleOrTypeLabel,
            targetPhone: recipient.phone ?? null,
            targetEmail: recipient.email ?? null,
            entityType: item.entityType,
            entityId: item.entityId,
            entityTitle: item.title,
            objectivePrompt: interpolatedGoal,
            expectedFieldsJson: expectedFields as unknown as Prisma.InputJsonValue,
            channelLadderJson: ladder as unknown as Prisma.InputJsonValue,
            currentStepIndex: 0,
            currentChannel: ladder[0],
            slaMinutes,
            status: 'IN_PROGRESS',
            nextRetryAt: new Date(Date.now() + slaMinutes * 60_000),
          },
        });

        await this.executeMissionCurrentStep({
          ctx,
          missionId: mission.id,
          autoSimulateReply: params.autoSimulateReply,
          contactNotes: recipient.notes,
        });

        return {
          summary: `Misión iniciada con ${recipient.name} (${MISSION_CHANNEL_LABELS[ladder[0]]})`,
          missionId: mission.id,
          createdNewMission: true,
        };
      }

      case 'NOTIFY_INTERNAL_ROLE': {
        const role = String(p.projectRole || 'SITE_CHIEF') as ProjectRole;
        const channel = String(p.channel || 'WHATSAPP');
        const msg = interpolateTemplate(String(p.messageTemplate || item.title), item);

        const binding = await this.prisma.userProjectRole.findFirst({
          where: { tenantId: ctx.tenantId, projectId: item.projectId, role },
          include: { user: true },
        });
        const targetUser =
          binding?.user ||
          (await this.prisma.user.findFirst({
            where: { tenantId: ctx.tenantId, phone: { not: null }, isActive: true },
          }));

        if (targetUser?.phone) {
          if (channel === 'CALL' && this.voiceService) {
            await this.voiceService
              .createOutboundCall(ctx, {
                to: targetUser.phone,
                projectId: item.projectId,
                objective: msg,
              })
              .catch(() => null);
          } else if (this.whatsappService) {
            await this.whatsappService
              .sendMessage(
                ctx,
                { to: targetUser.phone, message: msg, projectId: item.projectId },
                { skipOperationalSignals: true },
              )
              .catch(() => null);
          }
          return {
            summary: `Aviso por ${channel === 'CALL' ? 'llamada' : 'WhatsApp'} enviado a ${targetUser.fullName}`,
          };
        }
        return { summary: `Sin teléfono configurado para ${PROJECT_ROLE_LABELS[role] || role}` };
      }

      case 'CREATE_ACTION_ITEM': {
        const ownerRole = String(p.ownerRole || 'Adquisiciones');
        const dueInDays = Math.max(0, Number(p.dueInDays ?? 1) || 1);
        const title = interpolateTemplate(String(p.titleTemplate || item.title), item);

        await this.prisma.actionItem.create({
          data: {
            tenantId: ctx.tenantId,
            projectId: item.projectId,
            title,
            ownerRole,
            dueDate: addDaysIso(dueInDays),
            status: 'PENDING',
          },
        });
        return { summary: `Tarea creada para ${ownerRole}` };
      }

      case 'CREATE_HITL_PROPOSAL': {
        const title = interpolateTemplate(String(p.proposalTitleTemplate || item.title), item);
        const existingConstraint = await this.prisma.planningConstraint.findFirst({
          where: {
            tenantId: ctx.tenantId,
            projectId: item.projectId,
            sourceRef: item.poNumber || item.entityId,
            status: { in: ['OPEN', 'CONFIRMED'] },
          },
        });

        if (!existingConstraint) {
          await this.prisma.planningConstraint.create({
            data: {
              tenantId: ctx.tenantId,
              projectId: item.projectId,
              wbsCode: item.wbsCode || 'G-04',
              taskName: title,
              cause: item.subtitle,
              sourceRef: item.poNumber || item.entityId,
              sourceText: `Propuesta generada por regla "${params.ruleName}": ${title}`,
              slipDays: Math.max(1, item.slipDays || 2),
              materialName: item.materialName ?? null,
              shortageQty: item.shortageQty || null,
              unit: item.unit ?? null,
              erpPoNumber: item.poNumber ?? null,
              status: 'OPEN',
            },
          });
        }
        return { summary: `Propuesta enviada a Trabas y Decisiones (Por aprobar)` };
      }

      case 'EMIT_LIVE_ALERT': {
        const isHse = p.severity === 'HSE_URGENT';
        this.realtimeEvents.emit({
          tenantId: ctx.tenantId,
          projectId: item.projectId,
          projectName: item.projectName,
          type: isHse ? 'hse_alert' : 'mission_updated',
          title: `${isHse ? 'Urgencia Seguridad' : 'Alerta Automatizada'} · ${item.title}`,
          detail: item.subtitle,
        });
        return { summary: `Alerta en vivo emitida en pantalla` };
      }

      case 'RECORD_AUDIT_FOLIO': {
        const prefix = String(p.folioPrefix || 'AUT');
        const entry = await this.governance.appendAuditEntry(this.prisma, {
          tenantId: ctx.tenantId,
          projectId: item.projectId,
          actorUserId: ctx.userId,
          actorEmail: ctx.email,
          folioPrefix: prefix,
          action: `AUTOMATION_${prefix}_RECORDED`,
          payload: {
            ruleId: params.ruleId,
            ruleName: params.ruleName,
            entityType: item.entityType,
            entityId: item.entityId,
            title: item.title,
          },
        });
        return { summary: `Folio ${entry.folio} firmado en bitácora` };
      }

      default:
        return { summary: 'Acción procesada' };
    }
  }

  private async executeMissionCurrentStep(params: {
    ctx: AuthUserContext;
    missionId: string;
    autoSimulateReply: boolean;
    contactNotes?: string;
  }): Promise<void> {
    const mission = await this.prisma.agentMission.findFirst({
      where: { id: params.missionId, tenantId: params.ctx.tenantId },
      include: { project: true, contact: true },
    });
    if (!mission) return;

    const ladder = (Array.isArray(mission.channelLadderJson)
      ? mission.channelLadderJson
      : ['CALL', 'WHATSAPP', 'EMAIL', 'ESCALATE_INTERNAL']) as MissionChannel[];

    const stepIndex = Math.min(mission.currentStepIndex, ladder.length - 1);
    const channel = ladder[stepIndex] || 'ESCALATE_INTERNAL';
    this.logger.log(
      `[MISSION STEP] missionId=${mission.id} target="${mission.targetName}" step=${stepIndex + 1}/${ladder.length} channel=${channel} autoSim=${params.autoSimulateReply}`,
    );
    const expectedFields = Array.isArray(mission.expectedFieldsJson)
      ? (mission.expectedFieldsJson as string[])
      : [];
    const notes = params.contactNotes || mission.contact?.agentNotes || '';

    const governanceInstruction =
      'Límite obligatorio: puedes consultar estado, pedir fechas exactas y coordinar entregas parciales, pero NUNCA comprometer pagos adicionales ni aprobar sobrecostos sin visto bueno de jefatura.';

    // Auto-skip channel if contact lacks phone or email for that rung
    if (
      (channel === 'CALL' || channel === 'WHATSAPP') &&
      !mission.targetPhone &&
      stepIndex + 1 < ladder.length
    ) {
      await this.prisma.missionAttempt.create({
        data: {
          tenantId: mission.tenantId,
          missionId: mission.id,
          stepIndex,
          channel,
          recipient: 'Sin teléfono registrado',
          outboundPayload: mission.objectivePrompt,
          status: 'FAILED',
          responseSummary: 'Contacto sin teléfono; pasando automáticamente al siguiente canal.',
        },
      });
      await this.prisma.agentMission.update({
        where: { id: mission.id },
        data: {
          currentStepIndex: stepIndex + 1,
          currentChannel: ladder[stepIndex + 1],
        },
      });
      return this.executeMissionCurrentStep(params);
    }

    if (channel === 'EMAIL' && !mission.targetEmail && stepIndex + 1 < ladder.length) {
      await this.prisma.missionAttempt.create({
        data: {
          tenantId: mission.tenantId,
          missionId: mission.id,
          stepIndex,
          channel,
          recipient: 'Sin correo registrado',
          outboundPayload: mission.objectivePrompt,
          status: 'FAILED',
          responseSummary: 'Contacto sin correo electrónico; pasando al siguiente canal.',
        },
      });
      await this.prisma.agentMission.update({
        where: { id: mission.id },
        data: {
          currentStepIndex: stepIndex + 1,
          currentChannel: ladder[stepIndex + 1],
        },
      });
      return this.executeMissionCurrentStep(params);
    }

    if (channel === 'CALL') {
      const fullObjective = [
        mission.objectivePrompt,
        notes ? `Nota del contacto: ${notes}` : '',
        governanceInstruction,
      ]
        .filter(Boolean)
        .join(' ');

      if (params.autoSimulateReply && this.voiceService) {
        try {
          const prevMode = this.voiceService.getTransportMode();
          const useSim = prevMode === 'sim' || !this.voiceService.isConfigured;
          if (useSim && prevMode !== 'sim') this.voiceService.setTransportMode('sim');
          const call = await this.voiceService.createOutboundCall(params.ctx, {
            to: mission.targetPhone!,
            projectId: mission.projectId || undefined,
            objective: fullObjective,
          });
          if (useSim && prevMode !== 'sim') this.voiceService.setTransportMode(prevMode);

          const transcriptText = (call.transcript || [])
            .map((t) => `${t.role === 'assistant' ? 'Destraba' : mission.targetName}: ${t.text}`)
            .join('\n');

          if (transcriptText) {
            const evalOut = await this.roleSimulator.evaluateMissionOutcome({
              objective: mission.objectivePrompt,
              expectedFields,
              channel: 'Llamada telefónica',
              contactName: mission.targetName,
              interactionText: transcriptText,
            });

            await this.prisma.missionAttempt.create({
              data: {
                tenantId: mission.tenantId,
                missionId: mission.id,
                stepIndex,
                channel: 'CALL',
                recipient: mission.targetPhone!,
                outboundPayload: fullObjective,
                status: evalOut.achieved ? 'ANSWERED_ACHIEVED' : 'WAITING_REPLY',
                responseSummary: evalOut.summary,
                transcriptJson: (call.transcript || []) as unknown as Prisma.InputJsonValue,
              },
            });

            if (evalOut.achieved) {
              await this.completeMissionAchieved({
                ctx: params.ctx,
                missionId: mission.id,
                summary: evalOut.summary,
                extractedData: evalOut.extractedData,
                channelUsed: 'CALL',
              });
              return;
            }
          }
        } catch (err) {
          this.logger.warn(`Llamada en misión ${mission.id}: ${String(err)}`);
        }
      } else if (
        this.voiceService &&
        this.voiceService.getTransportMode() === 'real' &&
        this.voiceService.isConfigured &&
        this.voiceService.publicBaseUrl
      ) {
        // Real Twilio outbound call
        await this.voiceService
          .createOutboundCall(params.ctx, {
            to: mission.targetPhone!,
            projectId: mission.projectId || undefined,
            objective: fullObjective,
          })
          .catch((e) => this.logger.warn(`Twilio call error: ${String(e)}`));
      }

      await this.prisma.missionAttempt.create({
        data: {
          tenantId: mission.tenantId,
          missionId: mission.id,
          stepIndex,
          channel: 'CALL',
          recipient: mission.targetPhone!,
          outboundPayload: fullObjective,
          status: 'WAITING_REPLY',
          responseSummary: `Marcando a ${mission.targetName} (${mission.targetPhone}). Si no contesta en ${mission.slaMinutes} min, pasará automáticamente al siguiente canal.`,
        },
      });

      await this.prisma.agentMission.update({
        where: { id: mission.id },
        data: {
          status: 'WAITING_REPLY',
          currentStepIndex: stepIndex,
          currentChannel: 'CALL',
          nextRetryAt: new Date(Date.now() + mission.slaMinutes * 60_000),
        },
      });

      this.realtimeEvents.emit({
        tenantId: mission.tenantId,
        projectId: mission.projectId,
        projectName: mission.project?.name,
        type: 'mission_updated',
        title: `Llamando a ${mission.targetName} · ${mission.entityTitle}`,
        detail: `Paso ${stepIndex + 1} de ${ladder.length}: Llamada telefónica activa.`,
      });
      return;
    }

    if (channel === 'WHATSAPP') {
      const waBody = [
        `Hola ${mission.targetName}, te escribimos desde *${mission.project?.name || params.ctx.tenantName}* (gestión automática Destraba).`,
        `Intentamos comunicarnos respecto a *${mission.entityTitle}*:`,
        mission.objectivePrompt,
        `¿Nos puedes confirmar por esta vía para coordinar recepción en obra? Gracias.`,
      ].join('\n\n');

      let replyText: string | undefined;
      if (this.whatsappService) {
        const prevMode = this.whatsappService.getTransportMode();
        if (params.autoSimulateReply) {
          this.whatsappService.setTransportMode('sim');
        }
        const res = await this.whatsappService
          .sendMessage(
            params.ctx,
            {
              to: mission.targetPhone!,
              message: waBody,
              projectId: mission.projectId || undefined,
            },
            { skipOperationalSignals: true },
          )
          .catch(() => null);

        if (params.autoSimulateReply) {
          this.whatsappService.setTransportMode(prevMode);
          replyText = (res as { simulatedReply?: { text: string } } | null)?.simulatedReply?.text;
        }
      }

      if (params.autoSimulateReply && replyText) {
        const evalOut = await this.roleSimulator.evaluateMissionOutcome({
          objective: mission.objectivePrompt,
          expectedFields,
          channel: 'WhatsApp',
          contactName: mission.targetName,
          interactionText: replyText,
        });

        await this.prisma.missionAttempt.create({
          data: {
            tenantId: mission.tenantId,
            missionId: mission.id,
            stepIndex,
            channel: 'WHATSAPP',
            recipient: mission.targetPhone!,
            outboundPayload: waBody,
            status: evalOut.achieved ? 'REPLIED_ACHIEVED' : 'REPLIED_INCOMPLETE',
            responseSummary: evalOut.summary,
            transcriptJson: [
              { role: 'assistant', text: waBody, timestamp: new Date().toISOString() },
              { role: 'user', text: replyText, timestamp: new Date().toISOString() },
            ] as unknown as Prisma.InputJsonValue,
          },
        });

        if (evalOut.achieved) {
          await this.completeMissionAchieved({
            ctx: params.ctx,
            missionId: mission.id,
            summary: evalOut.summary,
            extractedData: evalOut.extractedData,
            channelUsed: 'WHATSAPP',
          });
          return;
        }
      } else {
        await this.prisma.missionAttempt.create({
          data: {
            tenantId: mission.tenantId,
            missionId: mission.id,
            stepIndex,
            channel: 'WHATSAPP',
            recipient: mission.targetPhone!,
            outboundPayload: waBody,
            status: 'WAITING_REPLY',
            responseSummary: `WhatsApp enviado a ${mission.targetPhone}. Esperando respuesta (ventana ${mission.slaMinutes} min).`,
            transcriptJson: [
              { role: 'assistant', text: waBody, timestamp: new Date().toISOString() },
            ] as unknown as Prisma.InputJsonValue,
          },
        });
      }

      await this.prisma.agentMission.update({
        where: { id: mission.id },
        data: {
          status: 'WAITING_REPLY',
          currentStepIndex: stepIndex,
          currentChannel: 'WHATSAPP',
          nextRetryAt: new Date(Date.now() + mission.slaMinutes * 60_000),
        },
      });

      this.realtimeEvents.emit({
        tenantId: mission.tenantId,
        projectId: mission.projectId,
        projectName: mission.project?.name,
        type: 'mission_updated',
        title: `Fallback a WhatsApp · ${mission.targetName}`,
        detail: `Paso ${stepIndex + 1} de ${ladder.length}: Mensaje enviado por WhatsApp.`,
      });
      return;
    }

    if (channel === 'EMAIL') {
      const subject = `[Coordinación Urgente · ${mission.project?.name || 'Obra'}] ${mission.entityTitle}`;
      const body = [
        `Estimado/a ${mission.targetName}:`,
        '',
        `Tras intentar contactarle por vía telefónica y mensajería, solicitamos confirmación urgente para la obra ${mission.project?.name || params.ctx.tenantName}:`,
        '',
        `• Referencia: ${mission.entityTitle}`,
        `• Requerimiento: ${mission.objectivePrompt}`,
        '',
        'Agradecemos responder este correo indicando fecha, horario confirmado y detalle de entrega para coordinar recepción en bodega.',
        '',
        `Atentamente,\nOficina Técnica · ${params.ctx.tenantName} (vía Destraba)`,
      ].join('\n');

      const mailRes = await this.emailChannel.sendMissionEmail({
        tenantId: mission.tenantId,
        projectId: mission.projectId,
        toEmail: mission.targetEmail!,
        recipientName: mission.targetName,
        subject,
        body,
        objective: mission.objectivePrompt,
        simulateReply: params.autoSimulateReply,
      });

      if (params.autoSimulateReply && mailRes.simulatedReply) {
        const evalOut = await this.roleSimulator.evaluateMissionOutcome({
          objective: mission.objectivePrompt,
          expectedFields,
          channel: 'Correo electrónico',
          contactName: mission.targetName,
          interactionText: mailRes.simulatedReply.body,
        });

        await this.prisma.missionAttempt.create({
          data: {
            tenantId: mission.tenantId,
            missionId: mission.id,
            stepIndex,
            channel: 'EMAIL',
            recipient: mission.targetEmail!,
            outboundPayload: `Asunto: ${subject}\n\n${body}`,
            status: evalOut.achieved ? 'REPLIED_ACHIEVED' : 'WAITING_REPLY',
            responseSummary: evalOut.summary,
            transcriptJson: [
              { role: 'assistant', text: `${subject}\n\n${body}`, timestamp: mailRes.sentAt },
              {
                role: 'user',
                text: mailRes.simulatedReply.body,
                timestamp: new Date().toISOString(),
              },
            ] as unknown as Prisma.InputJsonValue,
          },
        });

        if (evalOut.achieved) {
          await this.completeMissionAchieved({
            ctx: params.ctx,
            missionId: mission.id,
            summary: evalOut.summary,
            extractedData: evalOut.extractedData,
            channelUsed: 'EMAIL',
          });
          return;
        }
      } else {
        await this.prisma.missionAttempt.create({
          data: {
            tenantId: mission.tenantId,
            missionId: mission.id,
            stepIndex,
            channel: 'EMAIL',
            recipient: mission.targetEmail!,
            outboundPayload: `Asunto: ${subject}\n\n${body}`,
            status: 'WAITING_REPLY',
            responseSummary: `Correo formal enviado a ${mission.targetEmail}. Esperando confirmación (${mission.slaMinutes} min).`,
            transcriptJson: [
              { role: 'assistant', text: `${subject}\n\n${body}`, timestamp: mailRes.sentAt },
            ] as unknown as Prisma.InputJsonValue,
          },
        });
      }

      await this.prisma.agentMission.update({
        where: { id: mission.id },
        data: {
          status: 'WAITING_REPLY',
          currentStepIndex: stepIndex,
          currentChannel: 'EMAIL',
          nextRetryAt: new Date(Date.now() + mission.slaMinutes * 60_000),
        },
      });

      this.realtimeEvents.emit({
        tenantId: mission.tenantId,
        projectId: mission.projectId,
        projectName: mission.project?.name,
        type: 'mission_updated',
        title: `Fallback a Correo · ${mission.targetName}`,
        detail: `Paso ${stepIndex + 1} de ${ladder.length}: Correo enviado a ${mission.targetEmail}.`,
      });
      return;
    }

    // Final rung: ESCALATE_INTERNAL
    const chiefBinding = mission.projectId
      ? await this.prisma.userProjectRole.findFirst({
          where: {
            tenantId: mission.tenantId,
            projectId: mission.projectId,
            role: { in: ['SITE_CHIEF', 'SITE_ADMIN'] },
          },
          include: { user: true },
        })
      : null;

    const internalTarget =
      chiefBinding?.user ||
      (await this.prisma.user.findFirst({
        where: { tenantId: mission.tenantId, isActive: true },
        orderBy: { createdAt: 'asc' },
      }));

    const escSummary = `Agotados los canales con ${mission.targetName} (${mission.entityTitle}) sin respuesta confirmada. Escalado a ${internalTarget?.fullName || 'Jefe de Obra'} con tarea urgente.`;

    if (mission.projectId) {
      await this.prisma.actionItem.create({
        data: {
          tenantId: mission.tenantId,
          projectId: mission.projectId,
          title: `[Escalado sin respuesta] Intervenir directamente con ${mission.targetName} por ${mission.entityTitle}`,
          ownerRole: 'Jefe de Obra',
          dueDate: addDaysIso(0),
          status: 'PENDING',
        },
      });
    }

    if (internalTarget?.phone && this.whatsappService) {
      await this.whatsappService
        .sendMessage(
          params.ctx,
          {
            to: internalTarget.phone,
            projectId: mission.projectId || undefined,
            message: `🚨 *Escalamiento Destraba*\n${mission.targetName} no respondió por llamada, WhatsApp ni correo respecto a *${mission.entityTitle}*.\nSe asignó tarea prioritaria en consola para intervención directa.`,
          },
          { skipOperationalSignals: true },
        )
        .catch(() => null);
    }

    await this.prisma.missionAttempt.create({
      data: {
        tenantId: mission.tenantId,
        missionId: mission.id,
        stepIndex,
        channel: 'ESCALATE_INTERNAL',
        recipient: internalTarget?.fullName || 'Jefe de Obra',
        outboundPayload: escSummary,
        status: 'SENT',
        responseSummary: escSummary,
      },
    });

    const audit = await this.governance.appendAuditEntry(this.prisma, {
      tenantId: mission.tenantId,
      projectId: mission.projectId,
      actorUserId: params.ctx.userId,
      actorEmail: params.ctx.email,
      folioPrefix: 'ESC',
      action: 'AGENT_MISSION_ESCALATED_INTERNAL',
      payload: {
        missionId: mission.id,
        targetName: mission.targetName,
        entityTitle: mission.entityTitle,
      },
    });

    await this.prisma.agentMission.update({
      where: { id: mission.id },
      data: {
        status: 'ESCALATED',
        currentStepIndex: stepIndex,
        currentChannel: 'ESCALATE_INTERNAL',
        outcomeSummary: escSummary,
        resolvedAt: new Date(),
      },
    });

    this.realtimeEvents.emit({
      tenantId: mission.tenantId,
      projectId: mission.projectId,
      projectName: mission.project?.name,
      type: 'mission_updated',
      folio: audit.folio || undefined,
      title: `Escalado a Jefatura · ${mission.entityTitle}`,
      detail: escSummary,
    });
  }

  private async completeMissionAchieved(params: {
    ctx: AuthUserContext;
    missionId: string;
    summary: string;
    extractedData: Record<string, string>;
    channelUsed: MissionChannel;
  }) {
    const mission = await this.prisma.agentMission.update({
      where: { id: params.missionId },
      data: {
        status: 'ACHIEVED',
        outcomeSummary: params.summary,
        extractedDataJson: params.extractedData as unknown as Prisma.InputJsonValue,
        resolvedAt: new Date(),
      },
      include: { project: true },
    });

    // Governance rule: never approve financial changes autonomously; leave verified task/proposal for human confirmation
    if (mission.projectId) {
      await this.prisma.actionItem.create({
        data: {
          tenantId: mission.tenantId,
          projectId: mission.projectId,
          title: `Validar compromiso conseguido con ${mission.targetName} (${mission.entityTitle}): ${params.summary.slice(0, 140)}`,
          ownerRole: 'Jefe de Obra',
          dueDate: addDaysIso(0),
          status: 'PENDING',
        },
      });
    }

    const audit = await this.governance.appendAuditEntry(this.prisma, {
      tenantId: mission.tenantId,
      projectId: mission.projectId,
      actorUserId: params.ctx.userId,
      actorEmail: params.ctx.email,
      folioPrefix: 'MIS',
      action: 'AGENT_MISSION_GOAL_ACHIEVED',
      payload: {
        missionId: mission.id,
        channelUsed: params.channelUsed,
        targetName: mission.targetName,
        entityTitle: mission.entityTitle,
        summary: params.summary,
        extractedData: params.extractedData,
      },
    });

    this.realtimeEvents.emit({
      tenantId: mission.tenantId,
      projectId: mission.projectId,
      projectName: mission.project?.name,
      type: 'mission_updated',
      folio: audit.folio || undefined,
      title: `Objetivo logrado con ${mission.targetName} (${MISSION_CHANNEL_LABELS[params.channelUsed]})`,
      detail: params.summary,
    });
  }

  async listMissions(
    ctx: AuthUserContext,
    filters?: { projectId?: string; status?: string },
  ) {
    if (filters?.projectId) {
      authorizeProjectAccess(ctx, filters.projectId, 'read');
    }

    const isElevated =
      ctx.tenantRole === 'TENANT_ADMIN' || ctx.tenantRole === 'OPERATIONS_MANAGER';
    const assignedProjectIds = ctx.projectRoles.map((r) => r.projectId);

    const missions = await this.prisma.agentMission.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(filters?.projectId
          ? { projectId: filters.projectId }
          : isElevated
            ? {}
            : { projectId: { in: assignedProjectIds } }),
        ...(filters?.status ? { status: filters.status } : {}),
      },
      include: {
        project: { select: { id: true, name: true, code: true } },
        rule: { select: { id: true, name: true } },
        contact: {
          select: {
            id: true,
            name: true,
            company: true,
            contactType: true,
            specialty: true,
          },
        },
        attempts: {
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });

    return missions.map((m) => ({
      id: m.id,
      projectId: m.projectId,
      projectName: m.project?.name || null,
      ruleId: m.ruleId,
      ruleName: m.rule?.name || 'Gestión directa',
      contactId: m.contactId,
      targetName: m.targetName,
      targetRoleOrType: m.targetRoleOrType,
      targetPhone: m.targetPhone,
      targetEmail: m.targetEmail,
      entityType: m.entityType,
      entityId: m.entityId,
      entityTitle: m.entityTitle,
      objectivePrompt: m.objectivePrompt,
      expectedFields: (Array.isArray(m.expectedFieldsJson)
        ? m.expectedFieldsJson
        : []) as string[],
      channelLadder: (Array.isArray(m.channelLadderJson)
        ? m.channelLadderJson
        : ['CALL', 'WHATSAPP', 'EMAIL', 'ESCALATE_INTERNAL']) as MissionChannel[],
      currentStepIndex: m.currentStepIndex,
      currentChannel: m.currentChannel as MissionChannel,
      slaMinutes: m.slaMinutes,
      status: m.status,
      outcomeSummary: m.outcomeSummary,
      extractedData: (m.extractedDataJson || null) as Record<string, string> | null,
      nextRetryAt: m.nextRetryAt,
      resolvedAt: m.resolvedAt,
      createdAt: m.createdAt,
      attempts: m.attempts.map((a) => ({
        id: a.id,
        stepIndex: a.stepIndex,
        channel: a.channel as MissionChannel,
        channelLabel: MISSION_CHANNEL_LABELS[a.channel as MissionChannel] || a.channel,
        recipient: a.recipient,
        outboundPayload: a.outboundPayload,
        status: a.status,
        responseSummary: a.responseSummary,
        transcript: (Array.isArray(a.transcriptJson) ? a.transcriptJson : null) as Array<{
          role: 'assistant' | 'user';
          text: string;
          timestamp: string;
        }> | null,
        createdAt: a.createdAt,
      })),
    }));
  }

  async listRuns(ctx: AuthUserContext, filters?: { ruleId?: string; projectId?: string }) {
    if (filters?.projectId) {
      authorizeProjectAccess(ctx, filters.projectId, 'read');
    }

    const runs = await this.prisma.automationRun.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(filters?.ruleId ? { ruleId: filters.ruleId } : {}),
        ...(filters?.projectId ? { projectId: filters.projectId } : {}),
      },
      include: {
        rule: { select: { id: true, name: true } },
        project: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    return runs.map((r) => ({
      id: r.id,
      ruleId: r.ruleId,
      ruleName: r.rule.name,
      projectId: r.projectId,
      projectName: r.project?.name || null,
      mode: r.mode,
      triggerSource: r.triggerSource,
      status: r.status,
      itemsEvaluated: r.itemsEvaluated,
      itemsMatched: r.itemsMatched,
      missionsCreated: r.missionsCreated,
      summary: r.summary,
      traces: r.traceJson,
      createdAt: r.createdAt,
    }));
  }

  async advanceMission(ctx: AuthUserContext, missionId: string, rawBody: unknown) {
    const parsed = AdvanceMissionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw validationError(parsed.error);
    }

    const mission = await this.prisma.agentMission.findFirst({
      where: { id: missionId, tenantId: ctx.tenantId },
      include: {
        project: true,
        contact: true,
        attempts: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!mission) {
      throw new NotFoundException('Gestión no encontrada.');
    }

    if (mission.projectId) {
      authorizeProjectAccess(ctx, mission.projectId, 'write');
    }

    if (mission.status === 'ACHIEVED' || mission.status === 'CANCELLED') {
      throw new BadRequestException('Esta gestión ya se encuentra cerrada.');
    }

    const ladder = (Array.isArray(mission.channelLadderJson)
      ? mission.channelLadderJson
      : ['CALL', 'WHATSAPP', 'EMAIL', 'ESCALATE_INTERNAL']) as MissionChannel[];

    const latestAttempt = mission.attempts[0];
    const { action, replyText } = parsed.data;
    this.logger.log(
      `[MISSION ADVANCE] missionId=${mission.id} action=${action} currentChannel=${mission.currentChannel} hasReplyText=${Boolean(replyText)}`,
    );

    if (action === 'CANCEL') {
      await this.prisma.agentMission.update({
        where: { id: mission.id },
        data: {
          status: 'CANCELLED',
          outcomeSummary: `Gestión cancelada manualmente por ${ctx.fullName}.`,
          resolvedAt: new Date(),
        },
      });
      return (await this.listMissions(ctx)).find((m) => m.id === mission.id);
    }

    if (action === 'RETRY_CURRENT_CHANNEL') {
      await this.executeMissionCurrentStep({
        ctx,
        missionId: mission.id,
        autoSimulateReply: false,
      });
      return (await this.listMissions(ctx)).find((m) => m.id === mission.id);
    }

    if (action === 'NO_ANSWER_NEXT_CHANNEL') {
      if (latestAttempt && latestAttempt.status === 'WAITING_REPLY') {
        await this.prisma.missionAttempt.update({
          where: { id: latestAttempt.id },
          data: {
            status: 'NO_ANSWER',
            responseSummary: `Sin respuesta tras ${mission.slaMinutes} min en ${MISSION_CHANNEL_LABELS[mission.currentChannel as MissionChannel] || mission.currentChannel}. Escalando al siguiente canal.`,
          },
        });
      }

      const nextIdx = Math.min(mission.currentStepIndex + 1, ladder.length - 1);
      const nextChannel = ladder[nextIdx];

      await this.prisma.agentMission.update({
        where: { id: mission.id },
        data: {
          currentStepIndex: nextIdx,
          currentChannel: nextChannel,
          status: 'IN_PROGRESS',
        },
      });

      await this.executeMissionCurrentStep({
        ctx,
        missionId: mission.id,
        autoSimulateReply: false,
      });

      return (await this.listMissions(ctx)).find((m) => m.id === mission.id);
    }

    // SIMULATE_CONTACT_REPLY on current channel
    const channel = mission.currentChannel as MissionChannel;
    const expectedFields = Array.isArray(mission.expectedFieldsJson)
      ? (mission.expectedFieldsJson as string[])
      : [];

    let interactionText = replyText?.trim() || '';
    let transcriptTurns: Array<{ role: 'assistant' | 'user'; text: string; timestamp: string }> =
      latestAttempt && Array.isArray(latestAttempt.transcriptJson)
        ? [...(latestAttempt.transcriptJson as Array<{ role: 'assistant' | 'user'; text: string; timestamp: string }>)]
        : [];

    if (!interactionText) {
      if (channel === 'CALL') {
        const simCall = await this.roleSimulator.simulateVoiceDialogue({
          tenantId: mission.tenantId,
          tenantName: ctx.tenantName,
          projectId: mission.projectId || undefined,
          projectName: mission.project?.name,
          toPhone: mission.targetPhone || '+56900000000',
          objective: mission.objectivePrompt,
        });
        transcriptTurns = simCall.turns.map((t) => ({
          ...t,
          timestamp: new Date().toISOString(),
        }));
        interactionText = simCall.turns
          .map((t) => `${t.role === 'assistant' ? 'Destraba' : mission.targetName}: ${t.text}`)
          .join('\n');
      } else if (channel === 'WHATSAPP') {
        const simWa = await this.roleSimulator.simulateWhatsappReply({
          tenantId: mission.tenantId,
          projectId: mission.projectId || undefined,
          toPhone: mission.targetPhone || '+56900000000',
          outboundMessage: latestAttempt?.outboundPayload || mission.objectivePrompt,
        });
        interactionText = simWa.replyText;
        transcriptTurns.push({
          role: 'user',
          text: simWa.replyText,
          timestamp: new Date().toISOString(),
        });
      } else {
        const simMail = await this.roleSimulator.simulateEmailReply({
          tenantId: mission.tenantId,
          projectId: mission.projectId || undefined,
          toEmail: mission.targetEmail || 'contacto@proveedor.cl',
          subject: mission.entityTitle,
          outboundBody: latestAttempt?.outboundPayload || mission.objectivePrompt,
          objective: mission.objectivePrompt,
        });
        interactionText = simMail.replyText;
        transcriptTurns.push({
          role: 'user',
          text: simMail.replyText,
          timestamp: new Date().toISOString(),
        });
      }
    } else {
      transcriptTurns.push({
        role: 'user',
        text: interactionText,
        timestamp: new Date().toISOString(),
      });
    }

    const evalOut = await this.roleSimulator.evaluateMissionOutcome({
      objective: mission.objectivePrompt,
      expectedFields,
      channel: MISSION_CHANNEL_LABELS[channel] || channel,
      contactName: mission.targetName,
      interactionText,
    });

    if (!evalOut.achieved && evalOut.followUpMessage) {
      transcriptTurns.push({
        role: 'assistant',
        text: evalOut.followUpMessage,
        timestamp: new Date().toISOString(),
      });
    }

    if (latestAttempt) {
      await this.prisma.missionAttempt.update({
        where: { id: latestAttempt.id },
        data: {
          status: evalOut.achieved ? 'REPLIED_ACHIEVED' : 'REPLIED_INCOMPLETE',
          responseSummary: evalOut.summary,
          transcriptJson: transcriptTurns as unknown as Prisma.InputJsonValue,
        },
      });
    }

    if (evalOut.achieved) {
      await this.completeMissionAchieved({
        ctx,
        missionId: mission.id,
        summary: evalOut.summary,
        extractedData: evalOut.extractedData,
        channelUsed: channel,
      });
    }

    return (await this.listMissions(ctx)).find((m) => m.id === mission.id);
  }

  async handleInboundWhatsappReply(params: {
    tenantId: string;
    fromPhone: string;
    text: string;
  }): Promise<boolean> {
    const digits = normalizeDigits(params.fromPhone);
    if (!digits || !params.text.trim()) return false;

    const openMissions = await this.prisma.agentMission.findMany({
      where: {
        tenantId: params.tenantId,
        status: { in: ['WAITING_REPLY', 'IN_PROGRESS'] },
        targetPhone: { not: null },
      },
      include: {
        attempts: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const match = openMissions.find((m) => normalizeDigits(m.targetPhone) === digits);
    if (!match) return false;

    const sysCtx = await this.resolveSystemContext(params.tenantId);
    if (!sysCtx) return false;

    await this.advanceMission(sysCtx, match.id, {
      action: 'SIMULATE_CONTACT_REPLY',
      replyText: params.text,
    });
    return true;
  }
}
