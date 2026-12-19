import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import * as XLSX from 'xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { GovernanceService } from '../governance/governance.service';
import { ErpService } from '../integrations/erp/erp.service';
import { VoiceService } from '../voice/voice.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import type { AuthUserContext } from '../common/tenant-context';

export type ConstraintCategory =
  | 'MATERIALES'
  | 'MANO_DE_OBRA'
  | 'SEGURIDAD'
  | 'TERRENO'
  | 'ARQUITECTURA';

export type ExecutionMode = 'POR_LA_CASA' | 'SUBCONTRATISTA';

export type ConstraintOrigin = 'TEMPLATE' | 'AI_SUGGESTED' | 'MANUAL' | 'LEARNED';

export type ConstraintApprovalStatus = 'APPROVED' | 'PENDING_REVIEW' | 'REJECTED';

export type ConstraintReleaseStatus =
  | 'PENDIENTE'
  | 'EN_GESTION'
  | 'BLOQUEADA'
  | 'LIBERADA';

export type UnblockActionType =
  | 'VERIFY_ERP'
  | 'CALL_SUPPLIER'
  | 'WHATSAPP_SUBCONTRACTOR'
  | 'CALL_SUBCONTRACTOR'
  | 'CALL_FIELD_CHIEF'
  | 'WHATSAPP_FIELD_CHIEF'
  | 'MARK_RELEASED';

export interface ErpCheckSnapshot {
  matched: boolean;
  sku?: string;
  resourceName?: string;
  budgetSpec?: string;
  requiredQty?: number;
  unit?: string;
  onHandQty?: number;
  availableQty?: number;
  shortageQty?: number;
  poNumber?: string;
  supplierName?: string;
  poRemainingQty?: number;
  budgetAccountLabel?: string;
  budgetRemainingClp?: number;
  summary: string;
}

export interface ConstraintAutomationLog {
  id: string;
  action: UnblockActionType;
  channel: 'ERP' | 'WHATSAPP' | 'CALL' | 'MANUAL';
  targetName: string;
  targetPhone?: string;
  status: 'OK' | 'FALLBACK' | 'ERROR';
  detail: string;
  replyText?: string;
  timestamp: string;
}

export interface LookaheadConstraintItem {
  id: string;
  category: ConstraintCategory;
  title: string;
  detail: string;
  origin: ConstraintOrigin;
  approvalStatus: ConstraintApprovalStatus;
  releaseStatus: ConstraintReleaseStatus;
  learnedIntoTemplate?: boolean;
  materialQuery?: string;
  requiredQty?: number;
  unit?: string;
  recommendedAction: UnblockActionType;
  erp?: ErpCheckSnapshot;
  automationLogs: ConstraintAutomationLog[];
  updatedAt: string;
}

export interface LookaheadTask {
  id: string;
  wbsCode: string;
  weekNumber: 1 | 2 | 3;
  name: string;
  zone: string;
  plannedStart: string;
  plannedEnd: string;
  executionMode: ExecutionMode;
  subcontractorName?: string;
  subcontractorPhone?: string;
  templateKey?: string;
  templateMatched: boolean;
  constraints: LookaheadConstraintItem[];
}

export interface ErpProjectSummary {
  connected: boolean;
  systemName: string;
  lastSyncedAt: string;
  materialsBudgetClp: number;
  materialsAvailableClp: number;
  subcontractsBudgetClp: number;
  skuCount: number;
  openPoCount: number;
}

export interface LookaheadPlanRecord {
  id: string;
  tenantId: string;
  projectId: string;
  projectName: string;
  projectCode: string;
  title: string;
  sourceFilename: string;
  horizonWeeks: number;
  uploadedBy: string;
  uploadedAt: string;
  erpSummary: ErpProjectSummary;
  tasks: LookaheadTask[];
}

export interface ChecklistTemplateItem {
  id: string;
  category: ConstraintCategory;
  title: string;
  detail: string;
  materialQuery?: string;
  defaultQty?: number;
  unit?: string;
  recommendedAction: UnblockActionType;
  learned?: boolean;
  createdAt: string;
}

export interface ChecklistTemplate {
  key: string;
  name: string;
  keywords: string[];
  defaultExecutionMode: ExecutionMode;
  items: ChecklistTemplateItem[];
  learnedCount: number;
}

interface PersistedLookaheadStore {
  plans: LookaheadPlanRecord[];
  templatesByTenant: Record<string, ChecklistTemplate[]>;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizeColKey(k: string): string {
  return normalizeText(k)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function defaultTemplates(): ChecklistTemplate[] {
  const now = new Date().toISOString();
  return [
    {
      key: 'ceramica_bano',
      name: 'Instalación de cerámica en baño',
      keywords: ['ceramica', 'porcelanato', 'revestimiento', 'enchape'],
      defaultExecutionMode: 'SUBCONTRATISTA',
      learnedCount: 0,
      items: [
        {
          id: 'tpl_cer_1',
          category: 'MATERIALES',
          title: 'Cerámica / Porcelanato según presupuesto',
          detail: 'Verificar modelo, lote/tono y m² presupuestados disponibles en bodega.',
          materialQuery: 'porcelanato',
          defaultQty: 28,
          unit: 'm2',
          recommendedAction: 'VERIFY_ERP',
          createdAt: now,
        },
        {
          id: 'tpl_cer_2',
          category: 'MATERIALES',
          title: 'Adhesivo / Pegamento cerámico',
          detail: 'Confirmar stock en bodega de sacos de adhesivo según rendimiento presupuestado.',
          materialQuery: 'adhesivo',
          defaultQty: 12,
          unit: 'saco',
          recommendedAction: 'CALL_SUPPLIER',
          createdAt: now,
        },
        {
          id: 'tpl_cer_3',
          category: 'MATERIALES',
          title: 'Fragüe y separadores plásticos (crucetas)',
          detail: 'Verificar disponibilidad de fragüe del color especificado y separadores de 2 mm.',
          materialQuery: 'frague',
          defaultQty: 6,
          unit: 'kg',
          recommendedAction: 'CALL_SUPPLIER',
          createdAt: now,
        },
        {
          id: 'tpl_cer_4',
          category: 'MANO_DE_OBRA',
          title: 'Maestro ceramista confirmado para el lunes',
          detail: 'Confirmar asistencia de cuadrilla, herramientas de corte y compromiso de inicio.',
          recommendedAction: 'WHATSAPP_SUBCONTRACTOR',
          createdAt: now,
        },
        {
          id: 'tpl_cer_5',
          category: 'SEGURIDAD',
          title: 'Charla de inducción y capacitación uso de esmeril angular',
          detail: 'Validar registro firmado de inducción HSE y EPP (careta, guantes, protección auditiva).',
          recommendedAction: 'CALL_FIELD_CHIEF',
          createdAt: now,
        },
        {
          id: 'tpl_cer_6',
          category: 'TERRENO',
          title: 'Iluminación provisoria y punto de agua/electricidad',
          detail: 'Confirmar foco LED provisorio, tablero eléctrico y agua disponible en el baño.',
          recommendedAction: 'WHATSAPP_FIELD_CHIEF',
          createdAt: now,
        },
      ],
    },
    {
      key: 'wc_vanitorio',
      name: 'Instalación de WC y mueble vanitorio',
      keywords: ['wc', 'vanitorio', 'sanitario', 'inodoro', 'lavamanos'],
      defaultExecutionMode: 'SUBCONTRATISTA',
      learnedCount: 0,
      items: [
        {
          id: 'tpl_wc_1',
          category: 'MATERIALES',
          title: 'Kit Artefactos Sanitarios (WC + Lavamanos)',
          detail: 'Confirmar disponibilidad en bodega y revisión visual sin fisuras.',
          materialQuery: 'sanitario',
          defaultQty: 6,
          unit: 'unidad',
          recommendedAction: 'CALL_SUPPLIER',
          createdAt: now,
        },
        {
          id: 'tpl_wc_2',
          category: 'MATERIALES',
          title: 'Mueble vanitorio, sello de cera y flexibles',
          detail: 'Validar vanitorios completos con fijaciones, pernos anclaje y silicona antihongos.',
          materialQuery: 'vanitorio',
          defaultQty: 6,
          unit: 'unidad',
          recommendedAction: 'VERIFY_ERP',
          createdAt: now,
        },
        {
          id: 'tpl_wc_3',
          category: 'MANO_DE_OBRA',
          title: 'Maestro gasfiter / instalador sanitario comprometido',
          detail: 'Confirmar cuadrilla sanitaria asignada para iniciar lunes a las 08:00.',
          recommendedAction: 'WHATSAPP_SUBCONTRACTOR',
          createdAt: now,
        },
        {
          id: 'tpl_wc_4',
          category: 'TERRENO',
          title: 'Cerámica de piso y muro terminada y fraguada (Semana 1)',
          detail: 'Verificar liberación de cancha previa y puntos de descarga despejados.',
          recommendedAction: 'CALL_FIELD_CHIEF',
          createdAt: now,
        },
      ],
    },
    {
      key: 'griferia_espejo',
      name: 'Instalación de grifería, sifón y espejo',
      keywords: ['griferia', 'sifon', 'espejo', 'accesorio', 'llave'],
      defaultExecutionMode: 'POR_LA_CASA',
      learnedCount: 0,
      items: [
        {
          id: 'tpl_gri_1',
          category: 'MATERIALES',
          title: 'Grifería monomando, sifón y espejo',
          detail: 'Verificar kit completo en bodega según especificación de terminaciones.',
          materialQuery: 'griferia',
          defaultQty: 6,
          unit: 'kit',
          recommendedAction: 'VERIFY_ERP',
          createdAt: now,
        },
        {
          id: 'tpl_gri_2',
          category: 'MANO_DE_OBRA',
          title: 'Maestro de terminaciones (Por la casa) asignado',
          detail: 'Confirmar disponibilidad de maestro propio con Jefe de Terreno.',
          recommendedAction: 'CALL_FIELD_CHIEF',
          createdAt: now,
        },
        {
          id: 'tpl_gri_3',
          category: 'TERRENO',
          title: 'WC y vanitorio instalados + presión de red verificada',
          detail: 'Asegurar prueba de presión de agua fría/caliente antes de instalar grifería.',
          recommendedAction: 'WHATSAPP_FIELD_CHIEF',
          createdAt: now,
        },
      ],
    },
    {
      key: 'enfierradura_hormigon',
      name: 'Obra gruesa: Enfierradura / Hormigón',
      keywords: ['fierro', 'enfierradura', 'hormigon', 'losa', 'muro', 'moldaje'],
      defaultExecutionMode: 'POR_LA_CASA',
      learnedCount: 0,
      items: [
        {
          id: 'tpl_og_1',
          category: 'MATERIALES',
          title: 'Acero A630S / Hormigón H30 según presupuesto',
          detail: 'Cruzar cubicación requerida con stock en bodega y OC vigente en ERP.',
          materialQuery: 'acero',
          defaultQty: 3000,
          unit: 'kg',
          recommendedAction: 'CALL_SUPPLIER',
          createdAt: now,
        },
        {
          id: 'tpl_og_2',
          category: 'SEGURIDAD',
          title: 'Permiso de trabajo en altura y recepción ITO',
          detail: 'Verificar barandas perimetrales, arnés y aviso previo a ITO.',
          recommendedAction: 'CALL_FIELD_CHIEF',
          createdAt: now,
        },
      ],
    },
  ];
}

function fallbackAiSuggestionsForTask(
  taskName: string,
  executionMode: ExecutionMode,
  existingTitles: string[],
): Array<{
  category: ConstraintCategory;
  title: string;
  detail: string;
  recommendedAction: UnblockActionType;
}> {
  const norm = normalizeText(taskName);
  const existingNorm = existingTitles.map(normalizeText);
  const candidates: Array<{
    category: ConstraintCategory;
    title: string;
    detail: string;
    recommendedAction: UnblockActionType;
  }> = [];

  if (norm.includes('ceram') || norm.includes('porcelan')) {
    candidates.push(
      {
        category: 'ARQUITECTURA',
        title: 'Definir "partida" de cerámica y color de fragüe con arquitecto',
        detail:
          'Confirmar eje de inicio de palmetas y tono de fragüe aprobado para evitar rehacer el lunes.',
        recommendedAction: 'CALL_FIELD_CHIEF',
      },
      {
        category: 'TERRENO',
        title: 'Verificar plomo, impermeabilización y limpieza de tabiques',
        detail:
          'Asegurar que la impermeabilización en zona húmeda esté seca y recibida antes de pegar cerámica.',
        recommendedAction: 'WHATSAPP_FIELD_CHIEF',
      },
    );
  } else if (norm.includes('wc') || norm.includes('vanitorio') || norm.includes('sanitar')) {
    candidates.push(
      {
        category: 'ARQUITECTURA',
        title: 'Validar altura de montaje de vanitorio y descarga en plano sanitario',
        detail:
          'Confirmar cotas de eje WC y altura de mueble vanitorio con arquitectura/ITO.',
        recommendedAction: 'CALL_FIELD_CHIEF',
      },
      {
        category: 'SEGURIDAD',
        title: 'Protocolo de prueba de estanqueidad y protección de cerámica instalada',
        detail:
          'Proteger porcelanato recién instalado con cartón corrugado antes de ingresar artefactos.',
        recommendedAction: 'WHATSAPP_FIELD_CHIEF',
      },
    );
  } else if (norm.includes('grifer') || norm.includes('sifon') || norm.includes('espejo')) {
    candidates.push(
      {
        category: 'ARQUITECTURA',
        title: 'Confirmar ubicación y altura de espejo y accesorios con arquitectura',
        detail:
          'Validar plantilla de perforaciones para no dañar cañerías embutidas en muro.',
        recommendedAction: 'CALL_FIELD_CHIEF',
      },
      {
        category: 'TERRENO',
        title: 'Protocolo de entrega limpia y verificación de filtraciones en sifón',
        detail:
          'Asegurar llave de paso operativa y prueba de descarga continua sin goteos.',
        recommendedAction: 'WHATSAPP_FIELD_CHIEF',
      },
    );
  } else {
    candidates.push(
      {
        category: 'SEGURIDAD',
        title: 'Charla de 5 minutos y AST específica de la partida',
        detail:
          'Verificar análisis seguro de trabajo firmado y EPP específico antes del inicio.',
        recommendedAction: 'CALL_FIELD_CHIEF',
      },
      {
        category: 'MANO_DE_OBRA',
        title:
          executionMode === 'SUBCONTRATISTA'
            ? 'Confirmar dotación y herramientas del subcontratista'
            : 'Confirmar asignación de cuadrilla propia con Jefe de Terreno',
        detail:
          'Asegurar disponibilidad completa de personal y herramientas menores antes del viernes.',
        recommendedAction:
          executionMode === 'SUBCONTRATISTA'
            ? 'WHATSAPP_SUBCONTRACTOR'
            : 'CALL_FIELD_CHIEF',
      },
    );
  }

  return candidates.filter(
    (c) => !existingNorm.some((e) => e.includes(normalizeText(c.title).slice(0, 18))),
  );
}

@Injectable()
export class LookaheadService {
  private store: PersistedLookaheadStore = {
    plans: [],
    templatesByTenant: {},
  };
  private readonly storagePath: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiService: AiService,
    private readonly governance: GovernanceService,
    private readonly voiceService: VoiceService,
    private readonly whatsappService: WhatsappService,
    @Optional() private readonly erpService?: ErpService,
  ) {
    this.storagePath =
      process.env.LOOKAHEAD_LOG_PATH ||
      path.join(
        path.dirname(
          process.env.VOICE_LOG_PATH ||
            path.join(process.cwd(), 'data', 'voice-calls-log.json'),
        ),
        'lookahead-plans.json',
      );
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(this.storagePath)) {
        const raw = fs.readFileSync(this.storagePath, 'utf-8');
        const parsed = JSON.parse(raw) as PersistedLookaheadStore;
        if (parsed && Array.isArray(parsed.plans)) {
          this.store = {
            plans: parsed.plans.slice(0, 20),
            templatesByTenant: parsed.templatesByTenant || {},
          };
        }
      }
    } catch (err) {
      console.error('[LookaheadService] Could not load persisted store:', err);
    }
  }

  private persistToDisk() {
    try {
      const dir = path.dirname(this.storagePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        this.storagePath,
        JSON.stringify(
          {
            plans: this.store.plans.slice(0, 20),
            templatesByTenant: this.store.templatesByTenant,
          },
          null,
          2,
        ),
        'utf-8',
      );
    } catch (err) {
      console.error('[LookaheadService] Could not persist store:', err);
    }
  }

  private getTemplatesForTenant(tenantId: string): ChecklistTemplate[] {
    if (!this.store.templatesByTenant[tenantId]) {
      this.store.templatesByTenant[tenantId] = defaultTemplates();
      this.persistToDisk();
    }
    return this.store.templatesByTenant[tenantId];
  }

  listTemplates(ctx: AuthUserContext): ChecklistTemplate[] {
    return this.getTemplatesForTenant(ctx.tenantId);
  }

  listPlans(ctx: AuthUserContext, projectId?: string): LookaheadPlanRecord[] {
    return this.store.plans.filter(
      (p) => p.tenantId === ctx.tenantId && (!projectId || p.projectId === projectId),
    );
  }

  private async getErpContext(ctx: AuthUserContext, projectId: string) {
    const tenantId = ctx.tenantId;
    const [project, prismaResources, budgetAccounts, contacts, users] = await Promise.all([
      this.prisma.project.findFirst({
        where: { id: projectId, tenantId },
      }),
      this.prisma.resourceItem.findMany({
        where: { tenantId, projectId },
        include: {
          stocks: true,
          purchaseOrders: { orderBy: { createdAt: 'desc' } },
        },
      }),
      this.prisma.budgetAccount.findMany({
        where: { tenantId, projectId },
      }),
      this.prisma.externalContact.findMany({
        where: {
          tenantId,
          isActive: true,
          OR: [{ projectId }, { projectId: null }],
        },
      }),
      this.prisma.user.findMany({
        where: { tenantId, isActive: true },
        include: {
          projectRoles: { where: { projectId } },
        },
      }),
    ]);

    if (!project) {
      throw new NotFoundException('Obra no encontrada en tu constructora.');
    }

    // Merge live Defontana ERP mock data when enabled for this project
    let liveErpConnected = false;
    let liveErpName: string | null = null;
    type MergedResource = {
      sku: string;
      name: string;
      unit: string;
      stocks: Array<{ onHandQty: number; availableQty: number }>;
      purchaseOrders: Array<{
        poNumber: string;
        supplierName: string;
        remainingQty: number;
        status: string;
      }>;
    };

    const mergedBySku = new Map<string, MergedResource>();
    for (const r of prismaResources) {
      mergedBySku.set(r.sku, {
        sku: r.sku,
        name: r.name,
        unit: r.unit,
        stocks: r.stocks.map((s) => ({ onHandQty: s.onHandQty, availableQty: s.availableQty })),
        purchaseOrders: r.purchaseOrders.map((po) => ({
          poNumber: po.poNumber,
          supplierName: po.supplierName,
          remainingQty: po.remainingQty,
          status: po.status,
        })),
      });
    }

    if (this.erpService) {
      try {
        const snap = await this.erpService.projectSnapshot(ctx, project);
        if (snap) {
          liveErpConnected = true;
          liveErpName = snap.source;
          for (const item of snap.items) {
            const itemOrders = snap.orders
              .filter((o) => o.sku === item.sku)
              .map((o) => ({
                poNumber: o.poNumber,
                supplierName: o.supplierName,
                remainingQty: o.remainingQty,
                status: o.remainingQty > 0 ? 'OPEN' : 'CLOSED',
              }));
            mergedBySku.set(item.sku, {
              sku: item.sku,
              name: item.name,
              unit: item.unit,
              stocks: [{ onHandQty: item.availableQty, availableQty: item.availableQty }],
              purchaseOrders: itemOrders,
            });
          }
        }
      } catch {
        // Fallback silently to Prisma ERP tables when external ERP is not active or unreachable
      }
    }

    const resources = Array.from(mergedBySku.values());
    const matBudget = budgetAccounts.find((b) => b.accountType === 'MATERIALES');
    const subBudget = budgetAccounts.find((b) => b.accountType === 'SUBCONTRATOS');
    const openPoCount = resources.reduce(
      (acc, r) => acc + r.purchaseOrders.filter((po) => po.status === 'OPEN').length,
      0,
    );

    const materialsBudgetClp = Math.round(matBudget?.budgetClp || 0);
    const materialsAvailableClp = Math.max(
      0,
      Math.round(
        (matBudget?.budgetClp || 0) -
          (matBudget?.spentClp || 0) -
          (matBudget?.committedClp || 0),
      ),
    );

    const erpSummary: ErpProjectSummary = {
      connected: true,
      systemName: liveErpConnected
        ? `${liveErpName || 'Defontana ERP'} (Live) · Bodega & Presupuesto`
        : 'ERP Obra · Bodega & Presupuesto',
      lastSyncedAt: new Date().toISOString(),
      materialsBudgetClp,
      materialsAvailableClp,
      subcontractsBudgetClp: Math.round(subBudget?.budgetClp || 0),
      skuCount: resources.length,
      openPoCount,
    };

    return { project, resources, budgetAccounts, contacts, users, erpSummary };
  }

  private matchErpForConstraint(
    query: string | undefined,
    requiredQty: number | undefined,
    unit: string | undefined,
    resources: Array<{
      sku: string;
      name: string;
      unit: string;
      stocks: Array<{ onHandQty: number; availableQty: number }>;
      purchaseOrders: Array<{
        poNumber: string;
        supplierName: string;
        remainingQty: number;
        status: string;
      }>;
    }>,
    materialsAvailableClp: number,
  ): ErpCheckSnapshot {
    if (!query) {
      return {
        matched: false,
        summary: 'Sin cruce directo en bodega ERP; verificar en terreno.',
      };
    }

    const q = normalizeText(query);
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    const matchedRes = resources.find((r) => {
      const rn = normalizeText(`${r.name} ${r.sku}`);
      return (
        rn.includes(q) ||
        tokens.some((tok) => rn.includes(tok)) ||
        (q.includes('ceram') && (rn.includes('porcelan') || rn.includes('ceram'))) ||
        ((q.includes('wc') || q.includes('sanitar')) &&
          (rn.includes('sanitar') || rn.includes('wc') || rn.includes('san-wc'))) ||
        (q.includes('pegamento') && rn.includes('adhesiv'))
      );
    });

    if (!matchedRes) {
      return {
        matched: false,
        requiredQty,
        unit: unit || 'unidad',
        budgetAccountLabel: '01 · Materiales',
        budgetRemainingClp: materialsAvailableClp,
        summary: `No figura stock en bodega ERP para "${query}" (Presupuesto disponible Materiales: $${materialsAvailableClp.toLocaleString('es-CL')}).`,
      };
    }

    const stock = matchedRes.stocks[0];
    const onHandQty = stock?.onHandQty ?? 0;
    const availableQty = stock?.availableQty ?? 0;
    const req = requiredQty ?? 1;
    const shortageQty = Math.max(0, req - availableQty);
    const openPo = matchedRes.purchaseOrders.find((po) => po.status === 'OPEN');

    const summary =
      shortageQty <= 0
        ? `Stock OK en ERP (${availableQty} ${matchedRes.unit} disponibles vs ${req} ${matchedRes.unit} presupuestados · SKU ${matchedRes.sku}).`
        : openPo
          ? `Faltan ${shortageQty} ${matchedRes.unit} en bodega (${availableQty}/${req}). Existe ${openPo.poNumber} con ${openPo.supplierName} (${openPo.remainingQty} ${matchedRes.unit} por despachar).`
          : `Faltan ${shortageQty} ${matchedRes.unit} en bodega (${availableQty}/${req}) y no hay OC abierta registrada en ERP.`;

    return {
      matched: true,
      sku: matchedRes.sku,
      resourceName: matchedRes.name,
      budgetSpec: `${matchedRes.name} (${matchedRes.sku})`,
      requiredQty: req,
      unit: matchedRes.unit,
      onHandQty,
      availableQty,
      shortageQty,
      poNumber: openPo?.poNumber,
      supplierName: openPo?.supplierName,
      poRemainingQty: openPo?.remainingQty,
      budgetAccountLabel: '01 · Materiales',
      budgetRemainingClp: materialsAvailableClp,
      summary,
    };
  }

  private findMatchingTemplate(
    templates: ChecklistTemplate[],
    taskName: string,
  ): ChecklistTemplate | undefined {
    const norm = normalizeText(taskName);
    return templates.find((tpl) =>
      tpl.keywords.some((kw) => norm.includes(normalizeText(kw))),
    );
  }

  private async buildTaskWithChecklist(
    tenantId: string,
    raw: {
      wbsCode: string;
      weekNumber: 1 | 2 | 3;
      name: string;
      zone: string;
      plannedStart: string;
      plannedEnd: string;
      executionMode?: ExecutionMode;
      materialHint?: string;
      qtyHint?: number;
      unitHint?: string;
    },
    erpCtx: Awaited<ReturnType<LookaheadService['getErpContext']>>,
  ): Promise<LookaheadTask> {
    const templates = this.getTemplatesForTenant(tenantId);
    const matchedTemplate = this.findMatchingTemplate(templates, raw.name);
    const executionMode: ExecutionMode =
      raw.executionMode || matchedTemplate?.defaultExecutionMode || 'SUBCONTRATISTA';

    const subcontractor =
      erpCtx.contacts.find(
        (c) =>
          c.contactType === 'SUBCONTRACTOR' ||
          normalizeText(c.specialty || '').includes('ceram') ||
          normalizeText(c.specialty || '').includes('sanitar'),
      ) || erpCtx.contacts[0];

    const now = new Date().toISOString();
    const constraints: LookaheadConstraintItem[] = [];

    if (matchedTemplate) {
      for (const tplItem of matchedTemplate.items) {
        const isMaterial = tplItem.category === 'MATERIALES';
        const erp = isMaterial
          ? this.matchErpForConstraint(
              tplItem.materialQuery || raw.materialHint,
              tplItem.defaultQty || raw.qtyHint,
              tplItem.unit || raw.unitHint,
              erpCtx.resources,
              erpCtx.erpSummary.materialsAvailableClp,
            )
          : undefined;

        let releaseStatus: ConstraintReleaseStatus = 'PENDIENTE';
        if (erp) {
          releaseStatus =
            erp.matched && (erp.shortageQty ?? 0) <= 0 ? 'LIBERADA' : 'BLOQUEADA';
        }

        const recommendedAction: UnblockActionType =
          tplItem.category === 'MANO_DE_OBRA'
            ? executionMode === 'SUBCONTRATISTA'
              ? 'WHATSAPP_SUBCONTRACTOR'
              : 'CALL_FIELD_CHIEF'
            : erp && erp.matched && (erp.shortageQty ?? 0) > 0
              ? 'CALL_SUPPLIER'
              : tplItem.recommendedAction;

        constraints.push({
          id: makeId('cst'),
          category: tplItem.category,
          title:
            erp?.matched && erp.budgetSpec
              ? `${tplItem.title} — ${erp.budgetSpec}`
              : tplItem.title,
          detail: tplItem.detail,
          origin: tplItem.learned ? 'LEARNED' : 'TEMPLATE',
          approvalStatus: 'APPROVED',
          releaseStatus,
          learnedIntoTemplate: tplItem.learned,
          materialQuery: tplItem.materialQuery,
          requiredQty: tplItem.defaultQty,
          unit: tplItem.unit,
          recommendedAction,
          erp,
          automationLogs: [],
          updatedAt: now,
        });
      }
    } else if (raw.materialHint) {
      const erp = this.matchErpForConstraint(
        raw.materialHint,
        raw.qtyHint || 1,
        raw.unitHint || 'unidad',
        erpCtx.resources,
        erpCtx.erpSummary.materialsAvailableClp,
      );
      constraints.push({
        id: makeId('cst'),
        category: 'MATERIALES',
        title: `Material requerido: ${raw.materialHint}`,
        detail: 'Validar disponibilidad en bodega ERP y despacho.',
        origin: 'TEMPLATE',
        approvalStatus: 'APPROVED',
        releaseStatus: erp.matched && (erp.shortageQty ?? 0) <= 0 ? 'LIBERADA' : 'BLOQUEADA',
        materialQuery: raw.materialHint,
        requiredQty: raw.qtyHint || 1,
        unit: raw.unitHint || 'unidad',
        recommendedAction: erp.matched && (erp.shortageQty ?? 0) > 0 ? 'CALL_SUPPLIER' : 'VERIFY_ERP',
        erp,
        automationLogs: [],
        updatedAt: now,
      });
    }

    // Generate AI recommendations (with automatic domain fallback)
    const erpSummaryText = constraints
      .filter((c) => c.erp)
      .map((c) => `${c.title}: ${c.erp?.summary}`)
      .join(' | ');

    const aiSuggestions =
      (await this.aiService.suggestChecklistConstraints({
        taskName: raw.name,
        weekNumber: raw.weekNumber,
        executionMode,
        existingTitles: constraints.map((c) => c.title),
        erpContext: erpSummaryText,
      })) ||
      fallbackAiSuggestionsForTask(
        raw.name,
        executionMode,
        constraints.map((c) => c.title),
      );

    for (const sug of aiSuggestions.slice(0, 3)) {
      constraints.push({
        id: makeId('ai'),
        category: sug.category,
        title: sug.title,
        detail: sug.detail,
        origin: 'AI_SUGGESTED',
        approvalStatus: 'PENDING_REVIEW',
        releaseStatus: 'PENDIENTE',
        recommendedAction: sug.recommendedAction,
        automationLogs: [],
        updatedAt: now,
      });
    }

    return {
      id: makeId('tsk'),
      wbsCode: raw.wbsCode,
      weekNumber: raw.weekNumber,
      name: raw.name,
      zone: raw.zone,
      plannedStart: raw.plannedStart,
      plannedEnd: raw.plannedEnd,
      executionMode,
      subcontractorName: subcontractor?.name,
      subcontractorPhone: subcontractor?.phone || undefined,
      templateKey: matchedTemplate?.key,
      templateMatched: Boolean(matchedTemplate),
      constraints,
    };
  }

  async createBathroomDemoPlan(
    ctx: AuthUserContext,
    projectId: string,
  ): Promise<LookaheadPlanRecord> {
    const erpCtx = await this.getErpContext(ctx, projectId);
    const demoRows = [
      {
        wbsCode: 'B-S1',
        weekNumber: 1 as const,
        name: 'Instalar cerámica en baño (piso y muros)',
        zone: 'Baño Tipo · Piso 3',
        plannedStart: '2026-12-21',
        plannedEnd: '2026-12-25',
        executionMode: 'SUBCONTRATISTA' as const,
        materialHint: 'porcelanato',
        qtyHint: 28,
        unitHint: 'm2',
      },
      {
        wbsCode: 'B-S2',
        weekNumber: 2 as const,
        name: 'Instalar WC y mueble vanitorio',
        zone: 'Baño Tipo · Piso 3',
        plannedStart: '2026-12-28',
        plannedEnd: '2027-01-01',
        executionMode: 'SUBCONTRATISTA' as const,
        materialHint: 'sanitario',
        qtyHint: 6,
        unitHint: 'unidad',
      },
      {
        wbsCode: 'B-S3',
        weekNumber: 3 as const,
        name: 'Instalar grifería, sifón y espejo',
        zone: 'Baño Tipo · Piso 3',
        plannedStart: '2027-01-04',
        plannedEnd: '2027-01-08',
        executionMode: 'POR_LA_CASA' as const,
        materialHint: 'griferia',
        qtyHint: 6,
        unitHint: 'kit',
      },
    ];

    const tasks = await Promise.all(
      demoRows.map((row) => this.buildTaskWithChecklist(ctx.tenantId, row, erpCtx)),
    );

    const record: LookaheadPlanRecord = {
      id: makeId('lkp'),
      tenantId: ctx.tenantId,
      projectId: erpCtx.project.id,
      projectName: erpCtx.project.name,
      projectCode: erpCtx.project.code,
      title: 'Planificación 3 Semanas · Terminación Baño',
      sourceFilename: 'planificacion-bano-3-semanas.csv',
      horizonWeeks: 3,
      uploadedBy: ctx.email,
      uploadedAt: new Date().toISOString(),
      erpSummary: erpCtx.erpSummary,
      tasks,
    };

    this.store.plans = [
      record,
      ...this.store.plans.filter(
        (p) => !(p.tenantId === ctx.tenantId && p.projectId === projectId),
      ),
    ];
    this.persistToDisk();

    await this.governance
      .appendAuditEntry(this.prisma, {
        tenantId: ctx.tenantId,
        projectId: erpCtx.project.id,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        action: 'LOOKAHEAD_PLAN_CREATED',
        payload: {
          planId: record.id,
          tasks: record.tasks.length,
          source: 'DEMO_BATHROOM_3W',
        },
      })
      .catch(() => undefined);

    return record;
  }

  async uploadLookaheadPlan(
    ctx: AuthUserContext,
    projectId: string,
    file: Express.Multer.File,
  ): Promise<LookaheadPlanRecord> {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Adjunta un archivo Excel (.xlsx) o CSV.');
    }

    const erpCtx = await this.getErpContext(ctx, projectId);
    const workbook = XLSX.read(file.buffer, { type: 'buffer' });
    const firstSheet = workbook.SheetNames[0];
    if (!firstSheet) {
      throw new BadRequestException('El archivo no contiene hojas de datos.');
    }

    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[firstSheet],
      { defval: '', raw: false },
    );

    if (rawRows.length === 0) {
      throw new BadRequestException('El archivo está vacío.');
    }

    const parsedTasks = rawRows
      .slice(0, 18)
      .map((raw, idx) => {
        const norm: Record<string, string> = {};
        for (const [k, v] of Object.entries(raw)) {
          norm[normalizeColKey(k)] = String(v ?? '').trim();
        }
        const name =
          norm.tarea || norm.partida || norm.actividad || norm.description || norm.nombre || '';
        if (!name) return null;

        const weekRaw = Number(norm.semana || norm.week || ((idx % 3) + 1));
        const weekNumber = (Math.min(3, Math.max(1, Math.round(weekRaw || 1))) as 1 | 2 | 3);
        const modeRaw = normalizeText(norm.modalidad || norm.ejecucion || norm.tipo_mano_obra || '');
        const executionMode: ExecutionMode | undefined = modeRaw.includes('casa')
          ? 'POR_LA_CASA'
          : modeRaw.includes('sub')
            ? 'SUBCONTRATISTA'
            : undefined;

        return {
          wbsCode: norm.wbs || norm.codigo || norm.id || `S${weekNumber}-${idx + 1}`,
          weekNumber,
          name,
          zone: norm.zona || norm.sector || norm.ubicacion || 'Sector Obra',
          plannedStart: norm.fecha_inicio || norm.inicio || norm.start || '2026-12-21',
          plannedEnd: norm.fecha_fin || norm.fin || norm.end || '2026-12-25',
          executionMode,
          materialHint: norm.material || norm.insumo || undefined,
          qtyHint: Number((norm.cantidad || norm.qty || '0').replace(',', '.')) || undefined,
          unitHint: norm.unidad || norm.unit || undefined,
        };
      })
      .filter((t): t is NonNullable<typeof t> => Boolean(t));

    if (parsedTasks.length === 0) {
      throw new BadRequestException(
        'No se encontraron tareas válidas. Incluye columnas como "semana", "tarea", "fecha_inicio".',
      );
    }

    const tasks = await Promise.all(
      parsedTasks.map((row) => this.buildTaskWithChecklist(ctx.tenantId, row, erpCtx)),
    );

    const record: LookaheadPlanRecord = {
      id: makeId('lkp'),
      tenantId: ctx.tenantId,
      projectId: erpCtx.project.id,
      projectName: erpCtx.project.name,
      projectCode: erpCtx.project.code,
      title: `Planificación 3 Semanas · ${file.originalname.replace(/\.[^.]+$/, '')}`,
      sourceFilename: file.originalname,
      horizonWeeks: 3,
      uploadedBy: ctx.email,
      uploadedAt: new Date().toISOString(),
      erpSummary: erpCtx.erpSummary,
      tasks,
    };

    this.store.plans = [
      record,
      ...this.store.plans.filter(
        (p) => !(p.tenantId === ctx.tenantId && p.projectId === projectId),
      ),
    ];
    this.persistToDisk();

    await this.governance
      .appendAuditEntry(this.prisma, {
        tenantId: ctx.tenantId,
        projectId: erpCtx.project.id,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        action: 'LOOKAHEAD_PLAN_UPLOADED',
        payload: {
          planId: record.id,
          filename: file.originalname,
          tasks: record.tasks.length,
        },
      })
      .catch(() => undefined);

    return record;
  }

  private findPlanAndTask(ctx: AuthUserContext, planId: string, taskId: string) {
    const plan = this.store.plans.find(
      (p) => p.id === planId && p.tenantId === ctx.tenantId,
    );
    if (!plan) throw new NotFoundException('Planificación no encontrada.');
    const task = plan.tasks.find((t) => t.id === taskId);
    if (!task) throw new NotFoundException('Tarea no encontrada en la planificación.');
    return { plan, task };
  }

  private learnConstraintIntoTemplate(
    tenantId: string,
    task: LookaheadTask,
    item: LookaheadConstraintItem,
  ): boolean {
    const templates = this.getTemplatesForTenant(tenantId);
    let tpl = task.templateKey
      ? templates.find((t) => t.key === task.templateKey)
      : this.findMatchingTemplate(templates, task.name);

    if (!tpl) {
      const slug = normalizeColKey(task.name).slice(0, 32) || makeId('tpl');
      tpl = {
        key: slug,
        name: task.name,
        keywords: normalizeText(task.name)
          .split(/\s+/)
          .filter((w) => w.length >= 4)
          .slice(0, 3),
        defaultExecutionMode: task.executionMode,
        items: [],
        learnedCount: 0,
      };
      templates.push(tpl);
      task.templateKey = tpl.key;
      task.templateMatched = true;
    }

    const exists = tpl.items.some(
      (existing) => normalizeText(existing.title) === normalizeText(item.title),
    );
    if (exists) return false;

    tpl.items.push({
      id: makeId('tpl_lrn'),
      category: item.category,
      title: item.title,
      detail: item.detail,
      materialQuery: item.materialQuery,
      defaultQty: item.requiredQty,
      unit: item.unit,
      recommendedAction: item.recommendedAction,
      learned: true,
      createdAt: new Date().toISOString(),
    });
    tpl.learnedCount += 1;
    return true;
  }

  updateTaskExecutionMode(
    ctx: AuthUserContext,
    planId: string,
    taskId: string,
    executionMode: ExecutionMode,
  ): LookaheadPlanRecord {
    const { plan, task } = this.findPlanAndTask(ctx, planId, taskId);
    task.executionMode = executionMode;
    for (const c of task.constraints) {
      if (c.category === 'MANO_DE_OBRA') {
        c.recommendedAction =
          executionMode === 'SUBCONTRATISTA'
            ? 'WHATSAPP_SUBCONTRACTOR'
            : 'CALL_FIELD_CHIEF';
        c.updatedAt = new Date().toISOString();
      }
    }
    this.persistToDisk();
    return plan;
  }

  reviewConstraint(
    ctx: AuthUserContext,
    planId: string,
    taskId: string,
    constraintId: string,
    decision: 'APPROVE' | 'REJECT',
    saveToTemplate = true,
  ): LookaheadPlanRecord {
    const { plan, task } = this.findPlanAndTask(ctx, planId, taskId);
    const item = task.constraints.find((c) => c.id === constraintId);
    if (!item) throw new NotFoundException('Restricción no encontrada.');

    item.approvalStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    item.updatedAt = new Date().toISOString();

    if (decision === 'APPROVE' && saveToTemplate) {
      const learned = this.learnConstraintIntoTemplate(ctx.tenantId, task, item);
      if (learned) item.learnedIntoTemplate = true;
    }

    this.persistToDisk();
    return plan;
  }

  async addManualConstraint(
    ctx: AuthUserContext,
    planId: string,
    taskId: string,
    input: {
      category: ConstraintCategory;
      title: string;
      detail?: string;
      materialQuery?: string;
      requiredQty?: number;
      unit?: string;
      saveToTemplate?: boolean;
    },
  ): Promise<LookaheadPlanRecord> {
    if (!input.title?.trim()) {
      throw new BadRequestException('Ingresa un título para la restricción.');
    }
    const { plan, task } = this.findPlanAndTask(ctx, planId, taskId);

    let erp: ErpCheckSnapshot | undefined;
    let releaseStatus: ConstraintReleaseStatus = 'PENDIENTE';
    if (input.category === 'MATERIALES') {
      const erpCtx = await this.getErpContext(ctx, plan.projectId);
      erp = this.matchErpForConstraint(
        input.materialQuery || input.title,
        input.requiredQty || 1,
        input.unit || 'unidad',
        erpCtx.resources,
        erpCtx.erpSummary.materialsAvailableClp,
      );
      releaseStatus =
        erp.matched && (erp.shortageQty ?? 0) <= 0 ? 'LIBERADA' : 'BLOQUEADA';
    }

    const recommendedAction: UnblockActionType =
      input.category === 'MATERIALES'
        ? erp && erp.matched && (erp.shortageQty ?? 0) > 0
          ? 'CALL_SUPPLIER'
          : 'VERIFY_ERP'
        : input.category === 'MANO_DE_OBRA' && task.executionMode === 'SUBCONTRATISTA'
          ? 'WHATSAPP_SUBCONTRACTOR'
          : 'CALL_FIELD_CHIEF';

    const newItem: LookaheadConstraintItem = {
      id: makeId('man'),
      category: input.category,
      title: input.title.trim(),
      detail:
        input.detail?.trim() ||
        'Restricción agregada manualmente por el equipo de obra.',
      origin: 'MANUAL',
      approvalStatus: 'APPROVED',
      releaseStatus,
      materialQuery: input.materialQuery,
      requiredQty: input.requiredQty,
      unit: input.unit,
      recommendedAction,
      erp,
      automationLogs: [],
      updatedAt: new Date().toISOString(),
    };

    if (input.saveToTemplate !== false) {
      const learned = this.learnConstraintIntoTemplate(ctx.tenantId, task, newItem);
      if (learned) newItem.learnedIntoTemplate = true;
    }

    task.constraints.push(newItem);
    this.persistToDisk();
    return plan;
  }

  async regenerateAiSuggestions(
    ctx: AuthUserContext,
    planId: string,
    taskId: string,
  ): Promise<LookaheadPlanRecord> {
    const { plan, task } = this.findPlanAndTask(ctx, planId, taskId);
    const erpSummaryText = task.constraints
      .filter((c) => c.erp)
      .map((c) => `${c.title}: ${c.erp?.summary}`)
      .join(' | ');

    const existingTitles = task.constraints
      .filter((c) => c.approvalStatus !== 'REJECTED')
      .map((c) => c.title);

    const suggestions =
      (await this.aiService.suggestChecklistConstraints({
        taskName: task.name,
        weekNumber: task.weekNumber,
        executionMode: task.executionMode,
        existingTitles,
        erpContext: erpSummaryText,
      })) || fallbackAiSuggestionsForTask(task.name, task.executionMode, existingTitles);

    const now = new Date().toISOString();
    for (const sug of suggestions) {
      const dup = task.constraints.some(
        (c) => normalizeText(c.title) === normalizeText(sug.title),
      );
      if (!dup) {
        task.constraints.push({
          id: makeId('ai'),
          category: sug.category,
          title: sug.title,
          detail: sug.detail,
          origin: 'AI_SUGGESTED',
          approvalStatus: 'PENDING_REVIEW',
          releaseStatus: 'PENDIENTE',
          recommendedAction: sug.recommendedAction,
          automationLogs: [],
          updatedAt: now,
        });
      }
    }

    this.persistToDisk();
    return plan;
  }

  async triggerUnblockAction(
    ctx: AuthUserContext,
    planId: string,
    taskId: string,
    constraintId: string,
    action: UnblockActionType,
  ): Promise<LookaheadPlanRecord> {
    const { plan, task } = this.findPlanAndTask(ctx, planId, taskId);
    const item = task.constraints.find((c) => c.id === constraintId);
    if (!item) throw new NotFoundException('Restricción no encontrada.');

    const now = new Date().toISOString();

    if (action === 'MARK_RELEASED') {
      item.releaseStatus = 'LIBERADA';
      item.updatedAt = now;
      item.automationLogs.unshift({
        id: makeId('log'),
        action,
        channel: 'MANUAL',
        targetName: ctx.email,
        status: 'OK',
        detail: 'Restricción marcada como liberada para iniciar la tarea el lunes.',
        timestamp: now,
      });
      this.persistToDisk();
      return plan;
    }

    const erpCtx = await this.getErpContext(ctx, plan.projectId);

    if (action === 'VERIFY_ERP') {
      const erp = this.matchErpForConstraint(
        item.materialQuery || item.title,
        item.requiredQty,
        item.unit,
        erpCtx.resources,
        erpCtx.erpSummary.materialsAvailableClp,
      );
      item.erp = erp;
      item.releaseStatus =
        erp.matched && (erp.shortageQty ?? 0) <= 0 ? 'LIBERADA' : 'BLOQUEADA';
      item.updatedAt = now;
      item.automationLogs.unshift({
        id: makeId('log'),
        action,
        channel: 'ERP',
        targetName: erpCtx.erpSummary.systemName,
        status: 'OK',
        detail: erp.summary,
        timestamp: now,
      });
      plan.erpSummary = erpCtx.erpSummary;
      this.persistToDisk();
      return plan;
    }

    // Resolve contact target
    const fieldChief =
      erpCtx.users.find((u) =>
        u.projectRoles.some(
          (r) => r.role === 'FIELD_CHIEF' || r.role === 'SITE_CHIEF' || r.role === 'SITE_ADMIN',
        ),
      ) || erpCtx.users[0];

    const supplierContact =
      (item.erp?.supplierName &&
        erpCtx.contacts.find(
          (c) =>
            normalizeText(c.company || '').includes(normalizeText(item.erp!.supplierName!)) ||
            normalizeText(c.erpSupplierMatch || '').includes(
              normalizeText(item.erp!.supplierName!),
            ),
        )) ||
      erpCtx.contacts.find((c) => c.contactType === 'SUPPLIER');

    const subContact =
      erpCtx.contacts.find((c) => c.contactType === 'SUBCONTRACTOR') ||
      supplierContact ||
      erpCtx.contacts[0];

    const isSubAction =
      action === 'WHATSAPP_SUBCONTRACTOR' || action === 'CALL_SUBCONTRACTOR';
    const isSupplierAction = action === 'CALL_SUPPLIER';

    const targetName = isSupplierAction
      ? supplierContact?.name || item.erp?.supplierName || 'Proveedor / Bodega'
      : isSubAction
        ? subContact?.name || task.subcontractorName || 'Subcontratista'
        : fieldChief?.fullName || 'Jefe de Terreno';

    const targetPhone = isSupplierAction
      ? supplierContact?.phone || fieldChief?.phone || '+56900000000'
      : isSubAction
        ? subContact?.phone || task.subcontractorPhone || fieldChief?.phone || '+56900000000'
        : fieldChief?.phone || '+56900000000';

    const isCall =
      action === 'CALL_SUPPLIER' ||
      action === 'CALL_SUBCONTRACTOR' ||
      action === 'CALL_FIELD_CHIEF';

    const messageObjective = isSupplierAction
      ? `Consultar despacho urgente para "${item.title}" en obra ${plan.projectName} (Tarea: ${task.name}, inicio ${task.plannedStart}). ${item.erp?.summary || ''}`
      : isSubAction
        ? `Confirmar compromiso del subcontratista para "${task.name}" (Semana ${task.weekNumber}, inicio ${task.plannedStart}) en ${plan.projectName}: ¿están confirmados los maestros y herramientas para partir el lunes?`
        : `Seguimiento de restricción "${item.title}" para la tarea "${task.name}" (inicio ${task.plannedStart}) en ${plan.projectName}. Confirmar si queda liberada antes del viernes.`;

    let logEntry: ConstraintAutomationLog;
    if (isCall) {
      try {
        const call = await this.voiceService.createOutboundCall(ctx, {
          to: targetPhone,
          projectId: plan.projectId,
          objective: messageObjective,
        });
        logEntry = {
          id: makeId('log'),
          action,
          channel: 'CALL',
          targetName,
          targetPhone,
          status: 'OK',
          detail: `Llamada agéntica iniciada a ${targetName} (${call.status}).`,
          replyText: call.summary || undefined,
          timestamp: now,
        };
      } catch (err) {
        logEntry = {
          id: makeId('log'),
          action,
          channel: 'CALL',
          targetName,
          targetPhone,
          status: 'FALLBACK',
          detail: `Seguimiento telefónico encolado para ${targetName} (${err instanceof Error ? err.message : 'modo demo'}).`,
          timestamp: now,
        };
      }
    } else {
      const waText = [
        `📋 *Destraba · Chequeo de Restricciones (Semana ${task.weekNumber})*`,
        `• *Obra:* ${plan.projectName}`,
        `• *Tarea:* ${task.wbsCode} · ${task.name} (inicio ${task.plannedStart})`,
        `• *Restricción:* ${item.title}`,
        `• *Consulta:* ${messageObjective}`,
        `Responde este mensaje para confirmar y liberar la restricción antes del viernes.`,
      ].join('\n');

      try {
        const res = await this.whatsappService.sendMessage(ctx, {
          to: targetPhone,
          message: waText,
          projectId: plan.projectId,
        });
        const reply = (res as { simulatedReply?: { senderName: string; text: string } })
          .simulatedReply;
        logEntry = {
          id: makeId('log'),
          action,
          channel: 'WHATSAPP',
          targetName,
          targetPhone,
          status: 'OK',
          detail: `Mensaje de WhatsApp enviado a ${targetName}.`,
          replyText: reply ? `${reply.senderName}: ${reply.text}` : undefined,
          timestamp: now,
        };
      } catch (err) {
        logEntry = {
          id: makeId('log'),
          action,
          channel: 'WHATSAPP',
          targetName,
          targetPhone,
          status: 'FALLBACK',
          detail: `Seguimiento por WhatsApp registrado para ${targetName} (${err instanceof Error ? err.message : 'cola local'}).`,
          timestamp: now,
        };
      }
    }

    item.releaseStatus = 'EN_GESTION';
    item.updatedAt = now;
    item.automationLogs.unshift(logEntry);
    this.persistToDisk();

    await this.governance
      .appendAuditEntry(this.prisma, {
        tenantId: ctx.tenantId,
        projectId: plan.projectId,
        actorUserId: ctx.userId,
        actorEmail: ctx.email,
        action: 'CONSTRAINT_UNBLOCK_TRIGGERED',
        payload: {
          planId,
          taskId,
          constraintId,
          action,
          targetName,
        },
      })
      .catch(() => undefined);

    return plan;
  }
}
