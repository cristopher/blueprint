import type { Prisma } from '@destraba/database';
import { authorizeProjectAccess } from '../common/guards/project.guard';
import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import * as XLSX from 'xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { GovernanceService } from '../governance/governance.service';
import { NotificationDispatcherService } from '../omnichannel/notification-dispatcher.service';
import { AutomationsService } from '../automations/automations.service';
import { VoiceService } from '../voice/voice.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import type { AuthUserContext } from '../common/tenant-context';

export interface WeeklyPlanRow {
  wbsCode: string;
  ganttRef?: string;
  taskName: string;
  plannedStart: string;
  plannedEnd: string;
  durationDays: number;
  materialName?: string;
  requiredQty: number;
  unit: string;
  owner?: string;
  programType?: string;
  status?: string;
  restrictionText?: string;
  critical?: boolean;
}

export interface AlertActionLog {
  id: string;
  action: 'call_warehouse' | 'whatsapp_manager' | 'call_manager';
  targetName: string;
  targetPhone: string;
  status: 'ok' | 'error';
  detail: string;
  summary?: string;
  replyText?: string;
  transcript?: Array<{ role: 'user' | 'assistant'; text: string; timestamp: string }>;
  timestamp: string;
}

export interface PreventiveAlert {
  id: string;
  constraintId?: string;
  ganttWbs?: string;
  tenantId: string;
  projectId: string;
  projectName: string;
  planVersionNumber: number;
  wbsCode: string;
  taskName: string;
  plannedStart: string;
  materialName: string;
  requiredQty: number;
  availableQty: number;
  shortageQty: number;
  unit: string;
  severity: 'HIGH' | 'MEDIUM';
  reason: string;
  erpCheck: {
    poNumber?: string;
    supplierName?: string;
    remainingQty?: number;
    dispatchRequested?: boolean;
    summary: string;
  };
  warehouseContact?: { name: string; phone: string };
  managerContact?: { name: string; phone: string };
  resolutionStatus?: 'PENDING_APPROVAL' | 'APPROVED' | 'DISMISSED';
  resolvedAt?: string;
  actions: AlertActionLog[];
  createdAt: string;
}

export interface WeeklyUploadRecord {
  id: string;
  tenantId: string;
  projectId: string;
  projectName: string;
  filename: string;
  planVersionNumber: number;
  rowCount: number;
  alertCount: number;
  uploadedBy: string;
  uploadedAt: string;
  rows: WeeklyPlanRow[];
  alerts: PreventiveAlert[];
}

@Injectable()
export class WeeklyPlanningService {
  private uploads: WeeklyUploadRecord[] = [];
  private readonly storagePath: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly governance: GovernanceService,
    private readonly voiceService: VoiceService,
    private readonly whatsappService: WhatsappService,
    @Optional() private readonly notificationDispatcher?: NotificationDispatcherService,
    @Optional()
    @Inject(forwardRef(() => AutomationsService))
    private readonly automationsService?: AutomationsService,
  ) {
    this.storagePath =
      process.env.WEEKLY_PLAN_LOG_PATH ||
      path.join(
        path.dirname(process.env.VOICE_LOG_PATH || path.join(process.cwd(), 'data', 'voice-calls-log.json')),
        'weekly-plan-alerts.json',
      );
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(this.storagePath)) {
        const raw = fs.readFileSync(this.storagePath, 'utf-8');
        const parsed = JSON.parse(raw) as WeeklyUploadRecord[];
        if (Array.isArray(parsed)) {
          this.uploads = parsed.slice(0, 30);
        }
      }
    } catch (err) {
      console.error('[WeeklyPlanning] Could not load persisted weekly alerts:', err);
    }
  }

  private persistToDisk() {
    try {
      const dir = path.dirname(this.storagePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        this.storagePath,
        JSON.stringify(this.uploads.slice(0, 30), null, 2),
        'utf-8',
      );
    } catch (err) {
      console.error('[WeeklyPlanning] Could not persist weekly alerts:', err);
    }
  }

  private normalizeKey(k: string): string {
    return k
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
  }

  private normalizeDateValue(raw: string): string {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const usMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (usMatch) {
      const m = usMatch[1].padStart(2, '0');
      const d = usMatch[2].padStart(2, '0');
      const y = usMatch[3].length === 2 ? `20${usMatch[3]}` : usMatch[3];
      return `${y}-${m}-${d}`;
    }
    return trimmed;
  }

  private parseSpreadsheet(buffer: Buffer): WeeklyPlanRow[] {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new BadRequestException('El archivo no contiene hojas de datos.');
    }

    const sheet = workbook.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: false,
    });

    if (rawRows.length === 0) {
      throw new BadRequestException('El archivo está vacío. Incluye al menos una partida semanal.');
    }

    return rawRows
      .map((raw, idx) => {
        const norm: Record<string, string> = {};
        for (const [k, v] of Object.entries(raw)) {
          norm[this.normalizeKey(k)] = String(v ?? '').trim();
        }

        const wbsCode =
          norm.wbs || norm.task_id || norm.codigo || norm.item || norm.id || `S-${idx + 1}`;
        const ganttRef = norm.gantt_ref || undefined;
        const taskName =
          norm.partida || norm.description || norm.tarea || norm.actividad || norm.nombre || '';
        const plannedStart = this.normalizeDateValue(
          norm.fecha_inicio || norm.date || norm.inicio || norm.start || '2026-12-17',
        );
        const plannedEnd = this.normalizeDateValue(
          norm.fecha_fin || norm.fin || norm.termino || norm.end || plannedStart,
        );
        const durationDays = Math.max(
          1,
          Number(norm.duracion || norm.dias || norm.duration || 1) || 1,
        );
        const restrictionText = [norm.restriction_1, norm.restriction_2]
          .filter(Boolean)
          .join(' · ');
        const programType = norm.program_type || undefined;
        const status = norm.status || undefined;
        const critical = norm.critical
          ? norm.critical.toLowerCase() === 'true' || norm.critical === '1'
          : undefined;

        let materialName =
          norm.material || norm.recurso || norm.insumo || norm.sku || '';
        let requiredQty =
          Number(
            (norm.cantidad_requerida || norm.cantidad || norm.qty || '0').replace(',', '.'),
          ) || 0;
        let unit = norm.unidad || norm.unit || 'unidad';

        // Support Last Planner System restriction strings like "OC y despacho 4.200 kg fierro"
        if (!materialName && restrictionText) {
          const qtyMatch = restrictionText.match(
            /(\d{1,3}(?:\.\d{3})+|\d+(?:,\d+)?)\s*(kg|ton|m3|m2|un|unidad|unidades|lt|litros)\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ0-9\- ]+)/i,
          );
          if (qtyMatch) {
            const rawNum = qtyMatch[1].replace(/\./g, '').replace(',', '.');
            requiredQty = Number(rawNum) || 0;
            unit = qtyMatch[2].toLowerCase();
            materialName = qtyMatch[3].trim();
          }
        }

        const owner = norm.responsable || norm.crew_id || norm.cargo || norm.owner || undefined;

        return {
          wbsCode,
          ganttRef,
          taskName,
          plannedStart,
          plannedEnd,
          durationDays,
          materialName: materialName || undefined,
          requiredQty,
          unit,
          owner,
          programType,
          status,
          restrictionText: restrictionText || undefined,
          critical,
        };
      })
      .filter((r) => r.taskName.length > 0);
  }

  private normalizeText(s: string): string {
    return s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  async uploadWeeklyPlan(
    ctx: AuthUserContext,
    projectId: string,
    file: Express.Multer.File,
    autoDispatch: boolean,
  ) {
    authorizeProjectAccess(ctx, projectId, 'write');
    if (!file?.buffer) {
      throw new BadRequestException('Adjunta un archivo .xlsx o .csv de planificación semanal.');
    }

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, tenantId: ctx.tenantId, status: 'ACTIVE' },
      include: {
        resources: {
          include: {
            stocks: true,
            purchaseOrders: { where: { status: 'OPEN' } },
          },
        },
        userRoles: {
          include: { user: true },
        },
      },
    });

    if (!project) {
      throw new NotFoundException('Obra no encontrada en tu constructora.');
    }

    const rows = this.parseSpreadsheet(file.buffer);
    if (rows.length === 0) {
      throw new BadRequestException(
        'No encontramos partidas válidas. Asegúrate de tener columnas como Partida, Material y Cantidad.',
      );
    }

    // Create a new PlanVersion in DB
    const nextVersion = await this.prisma.$transaction(async tx => {
      const scope = { tenantId: ctx.tenantId, projectId: project.id };
      const latest = await tx.planVersion.aggregate({ where: scope, _max: { versionNumber: true } });
      const versionNumber = (latest._max.versionNumber ?? 0) + 1;
      const plan = await tx.planVersion.create({ data: {
        ...scope, versionNumber, authorId: ctx.userId, kind: 'WEEKLY_UPLOAD',
        label: `Planificación semanal (${file.originalname})`,
        calendarJson: project.workingHoursJson as Prisma.InputJsonValue,
        siteFixedDailyClp: project.siteFixedDailyClp,
      } });
      await tx.ganttTask.createMany({
        data: rows.map(r => ({
          ...scope, planVersionId: plan.id, wbsCode: r.wbsCode, name: r.taskName,
          durationDays: r.durationDays, predecessorsJson: [], plannedStart: r.plannedStart,
          plannedEnd: r.plannedEnd, status: 'PENDING',
        })),
        skipDuplicates: true,
      });
      return versionNumber;
    });

    // Resolve real contacts by role (Warehouse Keeper & Site Chief / Admin)
    const warehouseBinding = project.userRoles.find(
      (r) => r.role === 'WAREHOUSE_KEEPER' && r.user.phone,
    );
    const managerBinding =
      project.userRoles.find((r) => r.role === 'SITE_CHIEF' && r.user.phone) ||
      project.userRoles.find((r) => r.role === 'SITE_ADMIN' && r.user.phone);

    const tenantAdmin = !managerBinding
      ? await this.prisma.user.findFirst({
          where: { tenantId: ctx.tenantId, membership: { role: 'TENANT_ADMIN' }, phone: { not: null } },
        })
      : null;

    const warehouseContact = warehouseBinding?.user.phone
      ? { name: warehouseBinding.user.fullName, phone: warehouseBinding.user.phone }
      : undefined;

    const managerContact = managerBinding?.user.phone
      ? { name: managerBinding.user.fullName, phone: managerBinding.user.phone }
      : tenantAdmin?.phone
        ? { name: tenantAdmin.fullName, phone: tenantAdmin.phone }
        : undefined;

    // Load base plan WBS codes so weekly alerts bind directly to real Gantt tasks in Postgres
    const basePlan = await this.prisma.planVersion.findFirst({
      where: { projectId: project.id, tenantId: ctx.tenantId, kind: { in: ['BASE', 'REVISION'] } },
      orderBy: { versionNumber: 'desc' },
      include: { tasks: { orderBy: { wbsCode: 'asc' } } },
    });
    const baseWbsSet = new Set((basePlan?.tasks || []).map((t) => t.wbsCode));
    const fallbackWbs = basePlan?.tasks.find((t) => t.wbsCode === 'B' || t.wbsCode === 'G-04')?.wbsCode || basePlan?.tasks[0]?.wbsCode;

    // Cross-check every pending/at-risk DEBE row requiring material against real InventoryStock & PurchaseOrders (ERP)
    const alerts: PreventiveAlert[] = [];
    for (const row of rows) {
      if (row.programType && row.programType.toUpperCase() === 'HABER') continue;
      if (row.status && ['cumplido', 'completed', 'done'].includes(row.status.toLowerCase())) continue;
      if (!row.materialName || row.requiredQty <= 0) continue;

      const needle = this.normalizeText(row.materialName);
      const matchedResource = project.resources.find((res) => {
        const resName = this.normalizeText(res.name);
        const resSku = this.normalizeText(res.sku);
        return (
          resName.includes(needle) ||
          needle.includes(resName) ||
          resSku === needle
        );
      });

      const availableQty = matchedResource
        ? matchedResource.stocks.reduce((sum, s) => sum + s.availableQty, 0)
        : 0;

      if (availableQty >= row.requiredQty) {
        continue; // Stock suficiente en bodega
      }

      const shortageQty = Number((row.requiredQty - availableQty).toFixed(2));
      const openPo = matchedResource?.purchaseOrders[0];

      let erpSummary = 'Sin orden de compra abierta en ERP para este material.';
      let reason = `Faltan ${shortageQty} ${row.unit} de ${row.materialName} (requerido: ${row.requiredQty}, bodega: ${availableQty}).`;

      if (openPo) {
        if (!openPo.dispatchRequested) {
          erpSummary = `ERP muestra ${openPo.poNumber} (${openPo.supplierName}) con saldo ${openPo.remainingQty} ${row.unit}, pero SIN despacho solicitado.`;
          reason = `Quiebre inminente: bodega tiene ${availableQty}/${row.requiredQty} ${row.unit} y la ${openPo.poNumber} no tiene despacho pedido.`;
        } else {
          erpSummary = `ERP muestra ${openPo.poNumber} (${openPo.supplierName}) con saldo ${openPo.remainingQty} ${row.unit} en tránsito.`;
        }
      }

      const targetWbs =
        (row.ganttRef && baseWbsSet.has(row.ganttRef) ? row.ganttRef : undefined) ||
        (baseWbsSet.has(row.wbsCode) ? row.wbsCode : undefined) ||
        fallbackWbs ||
        row.wbsCode;

      // Persist as real PlanningConstraint in Postgres so Planificación (CPM D02) reflects impact immediately
      const existingConstraint = await this.prisma.planningConstraint.findFirst({
        where: {
          tenantId: ctx.tenantId,
          projectId: project.id,
          sourceRef: row.wbsCode,
          status: { in: ['OPEN', 'CONFIRMED'] },
        },
      });

      const dbConstraint = existingConstraint
        ? await this.prisma.planningConstraint.update({
            where: { id: existingConstraint.id },
            data: {
              wbsCode: targetWbs,
              taskName: row.taskName,
              cause: reason,
              sourceText: `${row.wbsCode} · ${row.taskName} (${row.restrictionText || reason})`,
              slipDays: row.critical ? 2 : 3,
              materialName: matchedResource?.name || row.materialName,
              requiredQty: row.requiredQty,
              availableQty,
              shortageQty,
              unit: matchedResource?.unit || row.unit,
              erpPoNumber: openPo?.poNumber ?? null,
              erpSummary,
            },
          })
        : await this.prisma.planningConstraint.create({
            data: {
              tenantId: ctx.tenantId,
              projectId: project.id,
              wbsCode: targetWbs,
              taskName: row.taskName,
              cause: reason,
              sourceRef: row.wbsCode,
              sourceText: `${row.wbsCode} · ${row.taskName} (${row.restrictionText || reason})`,
              slipDays: row.critical ? 2 : 3,
              materialName: matchedResource?.name || row.materialName,
              requiredQty: row.requiredQty,
              availableQty,
              shortageQty,
              unit: matchedResource?.unit || row.unit,
              erpPoNumber: openPo?.poNumber ?? null,
              erpSummary,
              status: 'OPEN',
            },
          });

      alerts.push({
        id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        constraintId: dbConstraint.id,
        ganttWbs: targetWbs,
        tenantId: ctx.tenantId,
        projectId: project.id,
        projectName: project.name,
        planVersionNumber: nextVersion,
        wbsCode: row.wbsCode,
        taskName: row.taskName,
        plannedStart: row.plannedStart,
        materialName: matchedResource?.name || row.materialName,
        requiredQty: row.requiredQty,
        availableQty,
        shortageQty,
        unit: matchedResource?.unit || row.unit,
        severity: openPo && !openPo.dispatchRequested ? 'HIGH' : 'MEDIUM',
        reason,
        erpCheck: {
          poNumber: openPo?.poNumber,
          supplierName: openPo?.supplierName,
          remainingQty: openPo?.remainingQty,
          dispatchRequested: openPo?.dispatchRequested,
          summary: erpSummary,
        },
        warehouseContact,
        managerContact,
        resolutionStatus: 'PENDING_APPROVAL',
        actions: [],
        createdAt: new Date().toISOString(),
      });
    }

    const record: WeeklyUploadRecord = {
      id: `upload_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tenantId: ctx.tenantId,
      projectId: project.id,
      projectName: project.name,
      filename: file.originalname,
      planVersionNumber: nextVersion,
      rowCount: rows.length,
      alertCount: alerts.length,
      uploadedBy: ctx.email,
      uploadedAt: new Date().toISOString(),
      rows,
      alerts,
    };

    this.uploads.unshift(record);
    this.persistToDisk();

    await this.governance.appendAuditEntry(this.prisma, {
      tenantId: ctx.tenantId,
      projectId: project.id,
      actorUserId: ctx.userId,
      actorEmail: ctx.email,
      folioPrefix: 'PLN',
      action: 'WEEKLY_PLAN_UPLOADED',
      payload: {
        filename: file.originalname,
        planVersionNumber: nextVersion,
        rowCount: rows.length,
        alertCount: alerts.length,
        autoDispatch,
      },
    });

    // Autonomous agent operates using configured NotificationRules for STOCK_SHORTAGE (with fallback)
    if (autoDispatch && alerts.length > 0) {
      for (const alert of alerts.slice(0, 3)) {
        const waText = [
          `⚠️ *Alerta Preventiva Destraba · ${alert.projectName}*`,
          `Planificación semanal (v${alert.planVersionNumber}) — quiebre de material detectado:`,
          `• *Partida:* ${alert.wbsCode} · ${alert.taskName} (inicio ${alert.plannedStart})`,
          `• *Material:* ${alert.materialName}`,
          `• *Requerido vs Bodega:* ${alert.requiredQty} ${alert.unit} requeridos / ${alert.availableQty} disponibles (faltan ${alert.shortageQty})`,
          `• *Consulta ERP:* ${alert.erpCheck.summary}`,
        ].join('\n');
        const voiceObjective = `Verificar stock físico y coordinar quiebre de "${alert.materialName}" en ${alert.projectName}. La partida "${alert.taskName}" (${alert.plannedStart}) requiere ${alert.requiredQty} ${alert.unit}, en bodega hay ${alert.availableQty}. ${alert.erpCheck.summary}`;

        const deliveries = this.notificationDispatcher
          ? await this.notificationDispatcher
              .dispatch({
                ctx,
                tenantId: ctx.tenantId,
                projectId: alert.projectId,
                projectName: alert.projectName,
                eventType: 'STOCK_SHORTAGE',
                whatsappMessage: waText,
                voiceObjective,
              })
              .catch(() => [])
          : [];

        if (deliveries.length > 0) {
          for (const d of deliveries) {
            alert.actions.unshift({
              id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              action: d.channel === 'CALL' ? 'call_warehouse' : 'whatsapp_manager',
              targetName: d.userName,
              targetPhone: d.phone,
              status: d.status,
              detail: d.detail,
              summary: d.summary,
              replyText: d.replyText,
              transcript: d.transcript,
              timestamp: d.timestamp,
            });
          }
          this.persistToDisk();
        } else {
          if (alert.warehouseContact) {
            await this.executeAlertAction(ctx, alert.id, 'call_warehouse').catch(() => undefined);
          }
          if (alert.managerContact) {
            await this.executeAlertAction(ctx, alert.id, 'whatsapp_manager').catch(() => undefined);
          }
        }
      }
      await this.automationsService
        ?.triggerByEvent({
          tenantId: ctx.tenantId,
          projectId: project.id,
          triggerType: 'WEEKLY_PLAN_SHORTAGE',
          ctx,
        })
        .catch(() => []);
    }

    return record;
  }

  async listUploads(ctx: AuthUserContext, projectId?: string) {
    if (projectId) {
      authorizeProjectAccess(ctx, projectId, 'read');
      const project = await this.prisma.project.findFirst({
        where: { id: projectId, tenantId: ctx.tenantId, status: 'ACTIVE' }, select: { id: true },
      });
      if (!project) throw new NotFoundException('Obra no disponible.');
    }
    const list = this.uploads.filter(
      (u) =>
        u.tenantId === ctx.tenantId &&
        (ctx.tenantRole !== 'MEMBER' || ctx.projectRoles.some(r => r.projectId === u.projectId)) &&
        (!projectId || u.projectId === projectId),
    );

    const constraintIds = list.flatMap((u) =>
      u.alerts.map((a) => a.constraintId).filter((id): id is string => Boolean(id)),
    );
    if (constraintIds.length > 0) {
      const dbConstraints = await this.prisma.planningConstraint.findMany({
        where: { tenantId: ctx.tenantId, id: { in: constraintIds } },
        select: { id: true, status: true },
      });
      const statusMap = new Map(dbConstraints.map((c) => [c.id, c.status]));
      for (const u of list) {
        for (const a of u.alerts) {
          const dbStatus = a.constraintId ? statusMap.get(a.constraintId) : undefined;
          if (dbStatus === 'RESOLVED') a.resolutionStatus = 'APPROVED';
          else if (dbStatus === 'DISMISSED') a.resolutionStatus = 'DISMISSED';
        }
      }
    }

    return list;
  }

  private findAlert(ctx: AuthUserContext, alertId: string): PreventiveAlert {
    for (const u of this.uploads) {
      if (u.tenantId !== ctx.tenantId) continue;
      const found = u.alerts.find((a) => a.id === alertId);
      if (found) return found;
    }
    throw new NotFoundException('Alerta preventiva no encontrada.');
  }

  async executeAlertAction(
    ctx: AuthUserContext,
    alertId: string,
    action: 'call_warehouse' | 'whatsapp_manager' | 'call_manager' | 'approve' | 'dismiss',
  ): Promise<AlertActionLog> {
    const alert = this.findAlert(ctx, alertId);
    authorizeProjectAccess(ctx, alert.projectId, 'write');

    if (action === 'approve' || action === 'dismiss') {
      alert.resolutionStatus = action === 'approve' ? 'APPROVED' : 'DISMISSED';
      alert.resolvedAt = new Date().toISOString();

      if (alert.constraintId) {
        await this.prisma.$transaction(async (tx) => {
          await tx.planningConstraint.updateMany({
            where: { id: alert.constraintId, tenantId: ctx.tenantId },
            data: {
              status: action === 'approve' ? 'RESOLVED' : 'DISMISSED',
              ...(action === 'approve' ? { slipDays: 0 } : {}),
            },
          });

          if (action === 'approve') {
            await tx.actionItem.create({
              data: {
                tenantId: ctx.tenantId,
                projectId: alert.projectId,
                title: `Gestionar despacho urgente ${alert.erpCheck.poNumber || alert.materialName} (${alert.taskName})`,
                ownerRole: 'Adquisiciones',
                dueDate: alert.plannedStart,
                status: 'PENDING',
              },
            });
          }

          await this.governance.appendAuditEntry(tx, {
            tenantId: ctx.tenantId,
            projectId: alert.projectId,
            actorUserId: ctx.userId,
            actorEmail: ctx.email,
            folioPrefix: 'DEC',
            action:
              action === 'approve'
                ? 'PREVENTIVE_ALERT_APPROVED'
                : 'PREVENTIVE_ALERT_DISMISSED',
            payload: {
              alertId: alert.id,
              constraintId: alert.constraintId,
              material: alert.materialName,
              poNumber: alert.erpCheck.poNumber || null,
            },
          });
        });
      }

      const entry: AlertActionLog = {
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        action: 'whatsapp_manager',
        targetName: ctx.email,
        targetPhone: 'Plataforma',
        status: 'ok',
        detail:
          action === 'approve'
            ? 'Gestión urgente aprobada por jefatura'
            : 'Alerta descartada por jefatura',
        timestamp: alert.resolvedAt,
      };
      alert.actions.unshift(entry);
      this.persistToDisk();
      return entry;
    }

    // Refresh latest phone numbers from DB in case user edited them in Equipo y permisos
    const projectRoles = await this.prisma.userProjectRole.findMany({
      where: { projectId: alert.projectId, tenantId: ctx.tenantId },
      include: { user: true },
    });
    const freshWarehouse = projectRoles.find(
      (r) => r.role === 'WAREHOUSE_KEEPER' && r.user.phone,
    );
    const freshManager =
      projectRoles.find((r) => r.role === 'SITE_CHIEF' && r.user.phone) ||
      projectRoles.find((r) => r.role === 'SITE_ADMIN' && r.user.phone);

    if (freshWarehouse?.user.phone) {
      alert.warehouseContact = {
        name: freshWarehouse.user.fullName,
        phone: freshWarehouse.user.phone,
      };
    }
    if (freshManager?.user.phone) {
      alert.managerContact = {
        name: freshManager.user.fullName,
        phone: freshManager.user.phone,
      };
    }

    const logId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (action === 'call_warehouse') {
      const contact = alert.warehouseContact;
      if (!contact?.phone) {
        throw new BadRequestException(
          'No hay teléfono configurado para el Bodeguero de esta obra. Agrégalo en Equipo y permisos.',
        );
      }
      const objective = `Llamar a ${contact.name} (Bodeguero de ${alert.projectName}) para verificar stock físico real de "${alert.materialName}". La planificación semanal requiere ${alert.requiredQty} ${alert.unit} para la partida "${alert.taskName}" (${alert.plannedStart}), pero en sistema solo figuran ${alert.availableQty} ${alert.unit}. ${alert.erpCheck.summary} Pregunta si existe stock físico no registrado o si confirmamos el faltante de ${alert.shortageQty} ${alert.unit}.`;

      try {
        const call = await this.voiceService.createOutboundCall(ctx, {
          to: contact.phone,
          projectId: alert.projectId,
          objective,
        });
        const entry: AlertActionLog = {
          id: logId,
          action,
          targetName: contact.name,
          targetPhone: contact.phone,
          status: 'ok',
          detail: call.summary
            ? `Llamada completada · ${call.summary}`
            : `Llamada iniciada (SID: ${call.callSid || call.id})`,
          summary: call.summary,
          transcript: call.transcript?.length ? call.transcript : undefined,
          timestamp: new Date().toISOString(),
        };
        alert.actions.unshift(entry);
        this.persistToDisk();
        return entry;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error al llamar a bodega';
        const entry: AlertActionLog = {
          id: logId,
          action,
          targetName: contact.name,
          targetPhone: contact.phone,
          status: 'error',
          detail: msg,
          timestamp: new Date().toISOString(),
        };
        alert.actions.unshift(entry);
        this.persistToDisk();
        return entry;
      }
    }

    if (action === 'whatsapp_manager') {
      const contact = alert.managerContact;
      if (!contact?.phone) {
        throw new BadRequestException(
          'No hay teléfono configurado para el Jefe de Obra / Administrador. Agrégalo en Equipo y permisos.',
        );
      }

      const waText = [
        `⚠️ *Alerta Preventiva Destraba · ${alert.projectName}*`,
        `Al analizar la planificación semanal (v${alert.planVersionNumber}), detectamos un quiebre de material:`,
        `• *Partida:* ${alert.wbsCode} · ${alert.taskName} (inicio ${alert.plannedStart})`,
        `• *Material:* ${alert.materialName}`,
        `• *Requerido vs Bodega:* ${alert.requiredQty} ${alert.unit} requeridos / ${alert.availableQty} disponibles (faltan ${alert.shortageQty})`,
        `• *Consulta ERP:* ${alert.erpCheck.summary}`,
        `Revisa el detalle y opciones de destrabe en la plataforma.`,
      ].join('\n');

      try {
        const res = await this.whatsappService.sendMessage(ctx, {
          to: contact.phone,
          message: waText,
          projectId: alert.projectId,
        });
        const reply = (res as { simulatedReply?: { senderName: string; text: string } }).simulatedReply;
        const entry: AlertActionLog = {
          id: logId,
          action,
          targetName: contact.name,
          targetPhone: contact.phone,
          status: 'ok',
          detail: reply
            ? `WhatsApp enviado y respondido por ${reply.senderName}`
            : `Resumen enviado por WhatsApp (job ${res.jobId})`,
          replyText: reply?.text,
          timestamp: new Date().toISOString(),
        };
        alert.actions.unshift(entry);
        this.persistToDisk();
        return entry;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error al enviar WhatsApp';
        const entry: AlertActionLog = {
          id: logId,
          action,
          targetName: contact.name,
          targetPhone: contact.phone,
          status: 'error',
          detail: msg,
          timestamp: new Date().toISOString(),
        };
        alert.actions.unshift(entry);
        this.persistToDisk();
        return entry;
      }
    }

    // call_manager
    const contact = alert.managerContact;
    if (!contact?.phone) {
      throw new BadRequestException(
        'No hay teléfono configurado para el Jefe de Obra / Administrador.',
      );
    }
    const objective = `Llamar a ${contact.name} con una alerta preventiva sobre ${alert.projectName}. Al cruzar la planificación semanal recién subida, detectamos que la partida "${alert.taskName}" (inicio ${alert.plannedStart}) requiere ${alert.requiredQty} ${alert.unit} de "${alert.materialName}", pero en bodega solo hay ${alert.availableQty}. ${alert.erpCheck.summary} Informa brevemente el riesgo y pregunta si desea autorizar la gestión urgente con el proveedor.`;

    try {
      const call = await this.voiceService.createOutboundCall(ctx, {
        to: contact.phone,
        projectId: alert.projectId,
        objective,
      });
      const entry: AlertActionLog = {
        id: logId,
        action,
        targetName: contact.name,
        targetPhone: contact.phone,
        status: 'ok',
        detail: call.summary
          ? `Llamada completada · ${call.summary}`
          : `Llamada preventiva iniciada (SID: ${call.callSid || call.id})`,
        summary: call.summary,
        transcript: call.transcript?.length ? call.transcript : undefined,
        timestamp: new Date().toISOString(),
      };
      alert.actions.unshift(entry);
      this.persistToDisk();
      return entry;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al llamar al responsable';
      const entry: AlertActionLog = {
        id: logId,
        action,
        targetName: contact.name,
        targetPhone: contact.phone,
        status: 'error',
        detail: msg,
        timestamp: new Date().toISOString(),
      };
      alert.actions.unshift(entry);
      this.persistToDisk();
      return entry;
    }
  }
}
