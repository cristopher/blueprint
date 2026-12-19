import { PrismaClient, TenantRole, ProjectRole, BudgetAccountType, ResourceType } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const DEFAULT_WORKING_HOURS = {
  timezone: 'America/Santiago',
  days: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
  start: '08:00',
  end: '18:00',
  holidays: [],
};

async function main() {
  const passwordHash = await bcrypt.hash('Destraba2026!', 10);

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
      name: 'Conjunto Cordillera',
      location: 'Santiago, RM',
      siteFixedDailyClp: 1200000,
      workingHoursJson: DEFAULT_WORKING_HOURS,
    },
  });

  await prisma.project.upsert({
    where: { tenantId_code: { tenantId: andes.id, code: 'PON-02' } },
    update: {},
    create: {
      tenantId: andes.id,
      code: 'PON-02',
      name: 'Obra Poniente',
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

  // 7 Cuentas presupuestarias compartidas en Conjunto Cordillera
  const accounts: Array<{ code: string; type: BudgetAccountType; budget?: number; committed?: number; spent?: number }> = [
    { code: '01', type: BudgetAccountType.MATERIALES, budget: 20000000, committed: 18000000, spent: 0 },
    { code: '02', type: BudgetAccountType.SUBCONTRATOS },
    { code: '03', type: BudgetAccountType.PERSONAL },
    { code: '04', type: BudgetAccountType.MAQUINARIA_PROPIA },
    { code: '05', type: BudgetAccountType.OTROS_EXPLOTACION },
    { code: '06', type: BudgetAccountType.GASTOS_GENERALES },
    { code: '07', type: BudgetAccountType.OTROS_ADMIN },
  ];

  for (const acc of accounts) {
    await prisma.budgetAccount.upsert({
      where: { projectId_code: { projectId: cordillera.id, code: acc.code } },
      update: {},
      create: {
        tenantId: andes.id,
        projectId: cordillera.id,
        code: acc.code,
        accountType: acc.type,
        budgetClp: acc.budget ?? null,
        committedClp: acc.committed ?? null,
        spentClp: acc.spent ?? null,
      },
    });
  }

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
  const adminAndes = await prisma.user.upsert({
    where: { email: 'admin@andes.cl' },
    update: {},
    create: {
      tenantId: andes.id,
      email: 'admin@andes.cl',
      passwordHash,
      fullName: 'Carlos Méndez',
      phone: '+56911110001',
      tenantRole: TenantRole.TENANT_ADMIN,
    },
  });

  const jefeObra = await prisma.user.upsert({
    where: { email: 'jefe@andes.cl' },
    update: {},
    create: {
      tenantId: andes.id,
      email: 'jefe@andes.cl',
      passwordHash,
      fullName: 'Rodrigo Valdés',
      phone: '+56911110002',
      tenantRole: TenantRole.MEMBER,
    },
  });

  const bodeguero = await prisma.user.upsert({
    where: { email: 'bodega@andes.cl' },
    update: {},
    create: {
      tenantId: andes.id,
      email: 'bodega@andes.cl',
      passwordHash,
      fullName: 'Luis Paredes',
      phone: '+56911110003',
      tenantRole: TenantRole.MEMBER,
    },
  });

  const hse = await prisma.user.upsert({
    where: { email: 'prevencion@andes.cl' },
    update: {},
    create: {
      tenantId: andes.id,
      email: 'prevencion@andes.cl',
      passwordHash,
      fullName: 'Marcela Rojas',
      phone: '+56911110004',
      tenantRole: TenantRole.MEMBER,
    },
  });

  const roleBindings: Array<{ userId: string; role: ProjectRole }> = [
    { userId: adminAndes.id, role: ProjectRole.SITE_ADMIN },
    { userId: jefeObra.id, role: ProjectRole.SITE_CHIEF },
    { userId: bodeguero.id, role: ProjectRole.WAREHOUSE_KEEPER },
    { userId: hse.id, role: ProjectRole.HSE_OFFICER },
  ];

  for (const rb of roleBindings) {
    await prisma.userProjectRole.upsert({
      where: {
        userId_projectId_role: {
          userId: rb.userId,
          projectId: cordillera.id,
          role: rb.role,
        },
      },
      update: {},
      create: {
        tenantId: andes.id,
        userId: rb.userId,
        projectId: cordillera.id,
        role: rb.role,
      },
    });
  }

  // Proyecto y usuario de Litoral (para verificar aislamiento multi-tenant)
  const puerto = await prisma.project.upsert({
    where: { tenantId_code: { tenantId: litoral.id, code: 'PTO-01' } },
    update: {},
    create: {
      tenantId: litoral.id,
      code: 'PTO-01',
      name: 'Obra Puerto',
      location: 'Valparaíso',
      siteFixedDailyClp: 1100000,
      workingHoursJson: DEFAULT_WORKING_HOURS,
    },
  });

  const adminLitoral = await prisma.user.upsert({
    where: { email: 'admin@litoral.cl' },
    update: {},
    create: {
      tenantId: litoral.id,
      email: 'admin@litoral.cl',
      passwordHash,
      fullName: 'Sofía Herrera',
      phone: '+56922220001',
      tenantRole: TenantRole.TENANT_ADMIN,
    },
  });

  await prisma.userProjectRole.upsert({
    where: {
      userId_projectId_role: {
        userId: adminLitoral.id,
        projectId: puerto.id,
        role: ProjectRole.SITE_ADMIN,
      },
    },
    update: {},
    create: {
      tenantId: litoral.id,
      userId: adminLitoral.id,
      projectId: puerto.id,
      role: ProjectRole.SITE_ADMIN,
    },
  });

  console.log('Seed completado con éxito:');
  console.log('  - Constructora Andes: admin@andes.cl / jefe@andes.cl / bodega@andes.cl (pass: Destraba2026!)');
  console.log('  - Constructora Litoral: admin@litoral.cl (pass: Destraba2026!)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
