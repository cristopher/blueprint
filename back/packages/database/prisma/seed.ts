import { demoEnabled } from '../src/demo';
import * as fs from 'fs';
import * as path from 'path';
import { initializeBudget } from '../src/budgets';
import { type Prisma, PrismaClient, TenantRole, ProjectRole, BudgetAccountType, ResourceType } from '@prisma/client';
import bcrypt from 'bcryptjs';

const client = new PrismaClient();

const DEFAULT_WORKING_HOURS = {
  timezone: 'America/Santiago',
  days: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
  start: '08:00',
  end: '18:00',
  holidays: [],
};

async function main() {
  if (!demoEnabled()) throw new Error('La semilla solo se ejecuta en demo o test.');
  const passwordHash = await bcrypt.hash('Destraba2026!', 10);

  await client.$transaction(tx => seed(tx, passwordHash), { isolationLevel: 'Serializable', timeout: 30000 });
  console.log('Seed completado con éxito.');
}

async function seed(prisma: Prisma.TransactionClient, passwordHash: string) {
  // Do not add a publicly known demo administrator to an existing real tenant.
  const occupied = await prisma.tenant.findFirst({
    where: { slug: { in: ['andes', 'litoral'] }, users: { none: { isDemo: true } } },
  });
  if (occupied) throw new Error('La constructora ya existe fuera de la demo.');

  // 1. Constructora Andes (Tenant 1)
  const andes = await prisma.tenant.upsert({
    where: { slug: 'andes' },
    update: {},
    create: {
      slug: 'andes',
      name: 'Constructora Andes SpA',
      rut: '76.123.456-7',
      defaultCurrency: 'CLP',
      corporateFixedHrMonthlyClp: 6000000,
    },
  });

  // 2. Constructora Litoral (Tenant 2 — para probar aislamiento multi-tenant)
  const litoral = await prisma.tenant.upsert({
    where: { slug: 'litoral' },
    update: {},
    create: {
      slug: 'litoral',
      name: 'Constructora Litoral Ltda.',
      rut: '77.987.654-3',
      defaultCurrency: 'CLP',
      corporateFixedHrMonthlyClp: 4500000,
    },
  });

  // Proyectos de Andes
  const cordillera = await prisma.project.upsert({
    where: { tenantId_code: { tenantId: andes.id, code: 'CORD-01' } },
    update: {},
    create: {
      tenantId: andes.id,
      code: 'CORD-01',
      name: 'Conjunto Cordillera', demoKey: 'norte',
      location: 'Santiago, RM',
      siteFixedDailyClp: 1200000,
      workingHoursJson: DEFAULT_WORKING_HOURS,
    },
  });

  const poniente = await prisma.project.upsert({
    where: { tenantId_code: { tenantId: andes.id, code: 'PON-02' } },
    update: {},
    create: {
      tenantId: andes.id,
      code: 'PON-02',
      name: 'Obra Poniente', demoKey: 'sur',
      location: 'Maipú, RM',
      siteFixedDailyClp: 950000,
      workingHoursJson: DEFAULT_WORKING_HOURS,
    },
  });

  // 2 Edificios dentro de Conjunto Cordillera compartiendo presupuesto y bodega
  await prisma.projectBuilding.upsert({
    where: { projectId_code: { projectId: cordillera.id, code: 'ED-N' } },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      code: 'ED-N',
      name: 'Edificio Norte',
      floors: 7,
    },
  });

  await prisma.projectBuilding.upsert({
    where: { projectId_code: { projectId: cordillera.id, code: 'ED-S' } },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      code: 'ED-S',
      name: 'Edificio Sur',
      floors: 7,
    },
  });

  // Keep the example amounts on first creation and preserve later edits.
  await prisma.budgetAccount.upsert({
    where: { projectId_code: { projectId: cordillera.id, code: '01' } },
    update: {},
    create: {
      tenantId: andes.id, projectId: cordillera.id, code: '01', accountType: 'MATERIALES',
      budgetClp: 20000000, committedClp: 18000000, spentClp: 0,
    },
  });
  await initializeBudget(prisma, cordillera);
  await initializeBudget(prisma, poniente);

  // Recursos compartidos en bodega (caso WC + Taladro)
  const wcItem = await prisma.resourceItem.upsert({
    where: { projectId_sku: { projectId: cordillera.id, sku: 'SAN-WC-01' } },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      sku: 'SAN-WC-01',
      name: 'WC Cerámico Completo',
      resourceType: ResourceType.MATERIAL,
      unit: 'unidad',
    },
  });

  const drillItem = await prisma.resourceItem.upsert({
    where: { projectId_sku: { projectId: cordillera.id, sku: 'HER-TAL-01' } },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      sku: 'HER-TAL-01',
      name: 'Taladro Percutor Industrial',
      resourceType: ResourceType.TOOL,
      unit: 'unidad',
    },
  });

  await prisma.inventoryStock.upsert({
    where: { projectId_resourceId: { projectId: cordillera.id, resourceId: wcItem.id } },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      resourceId: wcItem.id,
      onHandQty: 5,
      reservedQty: 0,
      availableQty: 5,
    },
  });

  await prisma.inventoryStock.upsert({
    where: { projectId_resourceId: { projectId: cordillera.id, resourceId: drillItem.id } },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      resourceId: drillItem.id,
      onHandQty: 1,
      reservedQty: 0,
      availableQty: 1,
    },
  });

  await prisma.purchaseOrder.upsert({
    where: { projectId_poNumber: { projectId: cordillera.id, poNumber: 'OC-412' } },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      resourceId: wcItem.id,
      poNumber: 'OC-412',
      supplierName: 'Sanitarios del Pacífico S.A.',
      orderedQty: 20,
      dispatchedQty: 5,
      remainingQty: 15,
      dispatchRequested: false,
      status: 'OPEN',
    },
  });

  // Usuarios Andes
  // Proyecto y usuario de Litoral (para verificar aislamiento multi-tenant)
  const puerto = await prisma.project.upsert({
    where: { tenantId_code: { tenantId: litoral.id, code: 'PTO-01' } },
    update: {},
    create: {
      tenantId: litoral.id,
      code: 'PTO-01',
      name: 'Obra Puerto', demoKey: 'puerto',
      location: 'Valparaíso',
      siteFixedDailyClp: 1100000,
      workingHoursJson: DEFAULT_WORKING_HOURS,
    },
  });

  await initializeBudget(prisma, puerto);

  async function actor(
    project: typeof cordillera, email: string, fullName: string,
    tenantRole: TenantRole, role?: ProjectRole, phone?: string,
  ) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (!existing.isDemo || existing.tenantId !== project.tenantId) throw new Error('Identidad de prueba ocupada.');
      // Never recreate a role removed by an administrator.
      return existing;
    }
    const user = await prisma.user.create({ data: {
      tenantId: project.tenantId, email, fullName, passwordHash, phone, isDemo: true,
      membership: { create: { role: tenantRole } },
    } });
    if (role) await prisma.userProjectRole.create({ data: {
      tenantId: project.tenantId, userId: user.id, projectId: project.id, role,
    } });
    return user;
  }
  const adminAndes = await actor(cordillera, 'admin@andes.cl', 'Carlos Méndez', 'TENANT_ADMIN', 'SITE_ADMIN', '+56911110001');
  const jefeObra = await actor(cordillera, 'jefe@andes.cl', 'Rodrigo Valdés', 'MEMBER', 'SITE_CHIEF', '+56911110002');
  const bodeguero = await actor(cordillera, 'bodega@andes.cl', 'Luis Paredes', 'MEMBER', 'WAREHOUSE_KEEPER', '+56911110003');
  const hse = await actor(cordillera, 'prevencion@andes.cl', 'Marcela Rojas', 'MEMBER', 'HSE_OFFICER', '+56911110004');
  await actor(cordillera, 'gerencia@andes.cl', 'Gerencia Andes', 'OPERATIONS_MANAGER');
  await actor(cordillera, 'auditor@andes.cl', 'Auditoría Norte', 'MEMBER', 'AUDITOR_ITO');
  await actor(cordillera, 'compras@andes.cl', 'Compras Norte', 'MEMBER', 'PROCUREMENT');
  await actor(puerto, 'admin@litoral.cl', 'Sofía Herrera', 'TENANT_ADMIN', 'SITE_ADMIN', '+56922220001');

  // D03: Tasa UF diaria, PlanVersion base + GanttTask (A, B, C, D), ExternalContact y QrPoint
  await prisma.ufDailyRate.upsert({
    where: { rateDate: '2026-12-16' },
    update: { valueClp: 40000, source: 'SEED' },
    create: { rateDate: '2026-12-16', valueClp: 40000, source: 'SEED' },
  });

  const basePlan = await prisma.planVersion.upsert({
    where: {
      projectId_versionNumber: { projectId: cordillera.id, versionNumber: 1 },
    },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      versionNumber: 1,
      kind: 'BASE',
      valuationDate: '2026-12-16', ufRateJson: { clpPerUf: '40000', source: 'SEED' },
      label: 'Línea Base Oficial v1',
      calendarJson: { workdays: [1, 2, 3, 4, 5], holidays: [] },
      siteFixedDailyClp: cordillera.siteFixedDailyClp,
      isActive: true,
    },
  });

  const seedTasks = [
    {
      wbsCode: 'A',
      name: 'Obra gruesa piso 4',
      durationDays: 2,
      predecessorsJson: [],
      plannedStart: '2026-12-14',
      plannedEnd: '2026-12-15',
      actualEnd: '2026-12-15',
      status: 'DONE',
    },
    {
      wbsCode: 'B',
      name: 'Instalación sanitarios piso 4',
      durationDays: 3,
      predecessorsJson: ['A'],
      plannedStart: '2026-12-16',
      plannedEnd: '2026-12-18',
      actualEnd: null,
      status: 'IN_PROGRESS',
    },
    {
      wbsCode: 'C',
      name: 'Tabiquería hall piso 4',
      durationDays: 1,
      predecessorsJson: ['A'],
      plannedStart: '2026-12-16',
      plannedEnd: '2026-12-16',
      actualEnd: null,
      status: 'PENDING',
    },
    {
      wbsCode: 'D',
      name: 'Recepción terminaciones piso 4',
      durationDays: 2,
      predecessorsJson: ['B', 'C'],
      plannedStart: '2026-12-21',
      plannedEnd: '2026-12-22',
      actualEnd: null,
      status: 'PENDING',
    },
  ];

  for (const t of seedTasks) {
    await prisma.ganttTask.upsert({
      where: {
        planVersionId_wbsCode: {
          planVersionId: basePlan.id,
          wbsCode: t.wbsCode,
        },
      },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: cordillera.id,
        planVersionId: basePlan.id,
        ...t,
      },
    });
  }

  await prisma.qrPoint.upsert({
    where: {
      projectId_code: { projectId: cordillera.id, code: 'QR-N4-BANO' },
    },
    update: {},
    create: {
      tenantId: andes.id,
      projectId: cordillera.id,
      code: 'QR-N4-BANO',
      label: 'Edificio Norte · Piso 4 · Baños',
      floor: 'Piso 4',
      sector: 'Edificio Norte',
      tokenHash: 'seed_qr_cordillera_n4_bano_hash',
    },
  });

  const existingSupplier = await prisma.externalContact.findFirst({
    where: {
      tenantId: andes.id,
      projectId: cordillera.id,
      company: 'Sanitarios del Pacífico S.A.',
    },
  });
  if (!existingSupplier) {
    await prisma.externalContact.create({
      data: {
        tenantId: andes.id,
        projectId: cordillera.id,
        name: 'Patricio Salinas',
        company: 'Sanitarios del Pacífico S.A.',
        contactType: 'SUPPLIER',
        specialty: 'Artefactos sanitarios y grifería',
        roleLabel: 'Ejecutivo Despachos OC-412',
        phone: '+56933330001',
        email: 'despacho@sanitariospacifico.cl',
        preferredChannel: 'CALL',
        slaMinutes: 30,
        erpSupplierMatch: 'Sanitarios del Pacífico',
        agentNotes: 'Despacha de lunes a viernes hasta las 16:30. Solicitar número de guía y chofer.',
      },
    });
  } else {
    await prisma.externalContact.update({
      where: { id: existingSupplier.id },
      data: {
        contactType: 'SUPPLIER',
        specialty: 'Artefactos sanitarios y grifería',
        erpSupplierMatch: 'Sanitarios del Pacífico',
        preferredChannel: 'CALL',
        slaMinutes: 30,
      },
    });
  }

  const extraContacts = [
    {
      name: 'Héctor Morales',
      company: 'Transportes Rápidos Cordillera Ltda.',
      contactType: 'TRANSPORTER',
      specialty: 'Flete expreso camión pluma 15 ton',
      roleLabel: 'Coordinador de Flota',
      phone: '+56933330004',
      email: 'flota@transportescordillera.cl',
      preferredChannel: 'CALL',
      slaMinutes: 20,
      erpSupplierMatch: 'Transportes Rápidos Cordillera',
      agentNotes: 'Disponible para flete de emergencia en Región Metropolitana con 3 horas de aviso.',
    },
    {
      name: 'Juan Carlos Tapia',
      company: 'Subcontrato Enfierradura ENF-01',
      contactType: 'SUBCONTRACTOR',
      specialty: 'Enfierradura obra gruesa',
      roleLabel: 'Capataz General Enfierradura',
      phone: '+56933330005',
      email: 'jtapia@enfierraduraenf01.cl',
      preferredChannel: 'WHATSAPP',
      slaMinutes: 45,
      erpSupplierMatch: 'ENF-01',
      agentNotes: 'Cuadrilla de 8 maestros en terreno; responde más rápido por WhatsApp en horario de losa.',
    },
    {
      name: 'Carolina Fuentes',
      company: 'Inspección Técnica Andina (ITO)',
      contactType: 'ITO',
      specialty: 'Recepción estructural y liberación de hormigonado',
      roleLabel: 'Inspectora Técnica Residente',
      phone: '+56933330006',
      email: 'cfuentes@itoandina.cl',
      preferredChannel: 'EMAIL',
      slaMinutes: 60,
      erpSupplierMatch: null,
      agentNotes: 'Exige aviso previo de 4 horas para recepción de enfierradura antes de hormigonar.',
    },
  ];

  for (const ec of extraContacts) {
    const found = await prisma.externalContact.findFirst({
      where: { tenantId: andes.id, email: ec.email },
    });
    if (!found) {
      await prisma.externalContact.create({
        data: {
          tenantId: andes.id,
          projectId: null,
          ...ec,
        },
      });
    }
  }

  // Dataset oficial Hack CChC 2026: obra_demo_chile_mvp.json (Edificio Oficinas Cordillera)
  const datasetPath = path.join(__dirname, 'obra_demo_chile_mvp.json');
  if (process.env.SEED_CHILE_MVP === 'true' && fs.existsSync(datasetPath)) {
    const rawDataset = JSON.parse(fs.readFileSync(datasetPath, 'utf-8')) as {
      project: { project_id: string; name: string; location: string; floors: number };
      financial_parameters_clp: { fixed_site_overhead_daily_clp: number; uf_reference_clp: number };
      macro_gantt_piso_7: Array<{
        id: string;
        wbs: string;
        name: string;
        plan_start: string;
        plan_end: string;
        duration_days: number;
        predecessors: string[];
        status: string;
      }>;
      budget_module_7_accounts: {
        accounts: Array<{ code: string; name: string; budget_clp: number; committed_clp: number }>;
      };
      erp_integration_agnostic_sample: {
        purchase_orders: Array<{
          oc_number: string;
          category_4m: string;
          supplier: string;
          item: string;
          status: string;
        }>;
      };
    };

    const ufVal = rawDataset.financial_parameters_clp?.uf_reference_clp || 39640;
    await prisma.ufDailyRate.upsert({
      where: { rateDate: '2026-12-17' },
      update: { valueClp: ufVal, source: 'DATASET_MVP' },
      create: { rateDate: '2026-12-17', valueClp: ufVal, source: 'DATASET_MVP' },
    });

    const existingMvp = await prisma.project.findUnique({
      where: { tenantId_code: { tenantId: andes.id, code: rawDataset.project.project_id } },
    });
    const mvpProject = await prisma.project.upsert({
      where: {
        tenantId_code: { tenantId: andes.id, code: rawDataset.project.project_id },
      },
      update: {
        name: rawDataset.project.name,
        location: rawDataset.project.location,
        siteFixedDailyClp: rawDataset.financial_parameters_clp.fixed_site_overhead_daily_clp,
      },
      create: {
        tenantId: andes.id,
        code: rawDataset.project.project_id,
        name: rawDataset.project.name,
        location: rawDataset.project.location,
        siteFixedDailyClp: rawDataset.financial_parameters_clp.fixed_site_overhead_daily_clp,
        workingHoursJson: DEFAULT_WORKING_HOURS,
      },
    });

    await prisma.projectBuilding.upsert({
      where: { projectId_code: { projectId: mvpProject.id, code: 'TORRE-A' } },
      update: { floors: rawDataset.project.floors },
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        code: 'TORRE-A',
        name: 'Torre Oficinas Cordillera',
        floors: rawDataset.project.floors,
      },
    });

    // Asignar los 4 roles del equipo a la obra del dataset
    const roleBindings: Array<{ userId: string; role: ProjectRole }> = [
      { userId: adminAndes.id, role: 'SITE_ADMIN' }, { userId: jefeObra.id, role: 'SITE_CHIEF' },
      { userId: bodeguero.id, role: 'WAREHOUSE_KEEPER' }, { userId: hse.id, role: 'HSE_OFFICER' },
    ];
    for (const rb of existingMvp ? [] : roleBindings) {
      await prisma.userProjectRole.upsert({
        where: {
          userId_projectId_role: {
            userId: rb.userId,
            projectId: mvpProject.id,
            role: rb.role,
          },
        },
        update: {},
        create: {
          tenantId: andes.id,
          userId: rb.userId,
          projectId: mvpProject.id,
          role: rb.role,
        },
      });
    }

    // 7 Cuentas Presupuestarias reales del dataset
    const codeToAccountType: Record<string, BudgetAccountType> = {
      '01': BudgetAccountType.MATERIALES,
      '02': BudgetAccountType.SUBCONTRATOS,
      '03': BudgetAccountType.PERSONAL,
      '04': BudgetAccountType.MAQUINARIA_PROPIA,
      '05': BudgetAccountType.OTROS_EXPLOTACION,
      '06': BudgetAccountType.GASTOS_GENERALES,
      '07': BudgetAccountType.OTROS_ADMIN,
    };
    for (const acc of rawDataset.budget_module_7_accounts.accounts) {
      const accountType = codeToAccountType[acc.code] || BudgetAccountType.MATERIALES;
      await prisma.budgetAccount.upsert({
        where: { projectId_code: { projectId: mvpProject.id, code: acc.code } },
        update: {
          budgetClp: acc.budget_clp,
          committedClp: acc.committed_clp,
        },
        create: {
          tenantId: andes.id,
          projectId: mvpProject.id,
          code: acc.code,
          accountType,
          budgetClp: acc.budget_clp,
          committedClp: acc.committed_clp,
          spentClp: Math.round(acc.committed_clp * 0.65),
        },
      });
    }

    // Recursos + Stock en bodega + OCs del ERP (Fierro A630-420H y Excavadora CAT 320D)
    const fierro = await prisma.resourceItem.upsert({
      where: { projectId_sku: { projectId: mvpProject.id, sku: 'MAT-FIERRO-A630' } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        sku: 'MAT-FIERRO-A630',
        name: 'Fierro estriado A630-420H',
        resourceType: ResourceType.MATERIAL,
        unit: 'kg',
      },
    });

    await prisma.inventoryStock.upsert({
      where: { projectId_resourceId: { projectId: mvpProject.id, resourceId: fierro.id } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        resourceId: fierro.id,
        onHandQty: 400,
        reservedQty: 0,
        availableQty: 400,
      },
    });

    await prisma.purchaseOrder.upsert({
      where: { projectId_poNumber: { projectId: mvpProject.id, poNumber: 'OC-2026-4455' } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        resourceId: fierro.id,
        poNumber: 'OC-2026-4455',
        supplierName: 'Proveedor Acero A630-420H',
        orderedQty: 4200,
        dispatchedQty: 0,
        remainingQty: 4200,
        dispatchRequested: false,
        status: 'OPEN',
      },
    });

    const excavadora = await prisma.resourceItem.upsert({
      where: { projectId_sku: { projectId: mvpProject.id, sku: 'MAQ-EX-02' } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        sku: 'MAQ-EX-02',
        name: 'Excavadora CAT 320D',
        resourceType: ResourceType.TOOL,
        unit: 'hora',
      },
    });

    await prisma.inventoryStock.upsert({
      where: { projectId_resourceId: { projectId: mvpProject.id, resourceId: excavadora.id } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        resourceId: excavadora.id,
        onHandQty: 1,
        reservedQty: 0,
        availableQty: 1,
      },
    });

    await prisma.purchaseOrder.upsert({
      where: { projectId_poNumber: { projectId: mvpProject.id, poNumber: 'OC-2026-4382' } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        resourceId: excavadora.id,
        poNumber: 'OC-2026-4382',
        supplierName: 'Arriendos Maquinaria Central',
        orderedQty: 160,
        dispatchedQty: 40,
        remainingQty: 120,
        dispatchRequested: true,
        status: 'OPEN',
      },
    });

    // PlanVersion v1 + Macro Gantt Piso 7 (G-01..G-08)
    const mvpPlan = await prisma.planVersion.upsert({
      where: { projectId_versionNumber: { projectId: mvpProject.id, versionNumber: 1 } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        versionNumber: 1,
        kind: 'BASE', valuationDate: '2026-12-17', ufRateJson: { clpPerUf: String(ufVal), source: 'DATASET_MVP' },
        label: 'Macro Gantt Piso 7 (Semana 21)',
        calendarJson: { workdays: [1, 2, 3, 4, 5], holidays: [] },
        siteFixedDailyClp: rawDataset.financial_parameters_clp.fixed_site_overhead_daily_clp,
        isActive: true,
      },
    });

    for (const gt of rawDataset.macro_gantt_piso_7) {
      await prisma.ganttTask.upsert({
        where: { planVersionId_wbsCode: { planVersionId: mvpPlan.id, wbsCode: gt.id } },
        update: {},
        create: {
          tenantId: andes.id,
          projectId: mvpProject.id,
          planVersionId: mvpPlan.id,
          wbsCode: gt.id,
          name: gt.name,
          durationDays: gt.duration_days,
          predecessorsJson: gt.predecessors,
          plannedStart: gt.plan_start,
          plannedEnd: gt.plan_end,
          status: gt.status.toUpperCase(),
        },
      });
    }

    await prisma.qrPoint.upsert({
      where: { projectId_code: { projectId: mvpProject.id, code: 'QR-N7-ENF' } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        code: 'QR-N7-ENF',
        label: 'Torre Oficinas · Nivel 7 · Enfierradura',
        floor: 'Nivel 7',
        sector: 'Elevaciones Ciclo 2/2',
        tokenHash: 'seed_qr_edificio_cordillera_n7_hash',
      },
    });

    const existingSteelVendor = await prisma.externalContact.findFirst({
      where: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        company: 'Proveedor Acero A630-420H',
      },
    });
    if (!existingSteelVendor) {
      await prisma.externalContact.create({
        data: {
          tenantId: andes.id,
          projectId: mvpProject.id,
          name: 'Roberto Aguilera',
          company: 'Proveedor Acero A630-420H',
          contactType: 'SUPPLIER',
          specialty: 'Acero A630-420H dimensionado y barras',
          roleLabel: 'Jefe de Despacho OC-2026-4455',
          phone: '+56933330002',
          email: 'despacho@aceroschile.cl',
          preferredChannel: 'CALL',
          slaMinutes: 25,
          erpSupplierMatch: 'Proveedor Acero A630-420H',
          agentNotes: 'Puede liberar entregas parciales de 2.000 kg si se confirma recepción antes de las 14:00.',
        },
      });
    } else {
      await prisma.externalContact.update({
        where: { id: existingSteelVendor.id },
        data: {
          contactType: 'SUPPLIER',
          specialty: 'Acero A630-420H dimensionado y barras',
          erpSupplierMatch: 'Proveedor Acero A630-420H',
          preferredChannel: 'CALL',
          slaMinutes: 25,
        },
      });
    }

    const existingMachineryVendor = await prisma.externalContact.findFirst({
      where: {
        tenantId: andes.id,
        projectId: mvpProject.id,
        company: 'Arriendos Maquinaria Central',
      },
    });
    if (!existingMachineryVendor) {
      await prisma.externalContact.create({
        data: {
          tenantId: andes.id,
          projectId: mvpProject.id,
          name: 'Gonzalo Riquelme',
          company: 'Arriendos Maquinaria Central',
          contactType: 'MACHINERY_RENTAL',
          specialty: 'Excavadoras, grúa torre y soporte mecánico',
          roleLabel: 'Soporte Flota OC-2026-4382',
          phone: '+56933330003',
          email: 'soporte@maquinariacentral.cl',
          preferredChannel: 'CALL',
          slaMinutes: 30,
          erpSupplierMatch: 'Arriendos Maquinaria Central',
          agentNotes: 'Atiende fallas mecánicas en terreno y reposición de equipo en menos de 6 horas.',
        },
      });
    }
  }

  // Reglas de notificación configurables por persona (eventType × channel)
  const defaultRules: Array<{
    userId: string;
    eventType: string;
    channel: 'WHATSAPP' | 'CALL';
  }> = [
    // Carlos Méndez (Admin / Gerente): HSE por llamada+WA, Bloqueos y Decisiones por WA
    { userId: adminAndes.id, eventType: 'HSE_CRITICAL', channel: 'CALL' },
    { userId: adminAndes.id, eventType: 'HSE_CRITICAL', channel: 'WHATSAPP' },
    { userId: adminAndes.id, eventType: 'SCHEDULE_BLOCKER', channel: 'WHATSAPP' },
    { userId: adminAndes.id, eventType: 'DECISION_APPROVED', channel: 'WHATSAPP' },
    // Rodrigo Valdés (Jefe de Obra): Quiebres de material por WA, Bloqueos por WA+Llamada, HSE por WA
    { userId: jefeObra.id, eventType: 'STOCK_SHORTAGE', channel: 'WHATSAPP' },
    { userId: jefeObra.id, eventType: 'SCHEDULE_BLOCKER', channel: 'WHATSAPP' },
    { userId: jefeObra.id, eventType: 'SCHEDULE_BLOCKER', channel: 'CALL' },
    { userId: jefeObra.id, eventType: 'HSE_CRITICAL', channel: 'WHATSAPP' },
    // Luis Paredes (Bodeguero): Quiebres de material por Llamada+WA
    { userId: bodeguero.id, eventType: 'STOCK_SHORTAGE', channel: 'CALL' },
    { userId: bodeguero.id, eventType: 'STOCK_SHORTAGE', channel: 'WHATSAPP' },
    // Marcela Rojas (Prevencionista HSE): HSE crítica por Llamada+WA
    { userId: hse.id, eventType: 'HSE_CRITICAL', channel: 'CALL' },
    { userId: hse.id, eventType: 'HSE_CRITICAL', channel: 'WHATSAPP' },
  ];

  for (const rule of defaultRules) {
    await prisma.notificationRule.upsert({
      where: {
        userId_eventType_channel: {
          userId: rule.userId,
          eventType: rule.eventType,
          channel: rule.channel,
        },
      },
      update: {},
      create: {
        tenantId: andes.id,
        userId: rule.userId,
        eventType: rule.eventType,
        channel: rule.channel,
        enabled: true,
      },
    });
  }

}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await client.$disconnect();
  });
