const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  STARTER_AUTOMATION_TEMPLATES,
  evaluateAutomationPipeline,
  evaluateWorkingHoursWindow,
  interpolateTemplate,
} = require('../packages/shared/dist/index');
const { ContactsService } = require('../api/dist/contacts/contacts.service');
const { AutomationsService } = require('../api/dist/automations/automations.service');
const { RoleSimulatorService } = require('../api/dist/omnichannel/role-simulator.service');
const { EmailChannelService } = require('../api/dist/omnichannel/email-channel.service');
const { GovernanceService } = require('../api/dist/governance/governance.service');
const { RealtimeEventsService } = require('../api/dist/governance/realtime-events.service');

const SAMPLE_ITEMS = [
  {
    id: 'po_1',
    entityType: 'PURCHASE_ORDER',
    entityId: 'po_steel_1',
    projectId: 'proj_1',
    projectName: 'Edificio Cordillera',
    wbsCode: 'G-04',
    title: 'OC-2026-4455 · Acero A630-420H',
    subtitle: 'Proveedor Acero A630-420H · Saldo 4.200 kg (sin despacho solicitado)',
    category4m: 'MATERIALES',
    amountClp: 3700000,
    slipDays: 2,
    isCriticalPath: true,
    isHseCritical: false,
    shortageQty: 4200,
    unit: 'kg',
    materialName: 'Acero A630-420H',
    poNumber: 'OC-2026-4455',
    supplierName: 'Proveedor Acero A630-420H',
    poDispatchRequested: false,
    poDelayDays: 3,
    overdueHours: 72,
    budgetUsagePct: 0,
    matchedContactId: 'cnt_steel',
    matchedContactName: 'Roberto Aguilera (Proveedor Acero A630-420H)',
    vars: {
      obra: 'Edificio Cordillera',
      material: 'Acero A630-420H',
      faltante: '4.200 kg',
      oc: 'OC-2026-4455',
      proveedor: 'Proveedor Acero A630-420H',
      dias_atraso: 2,
      partida: 'G-04 · Enfierradura losa piso 7',
      monto_riesgo: '$3.700.000',
    },
  },
  {
    id: 'po_2',
    entityType: 'PURCHASE_ORDER',
    entityId: 'po_mach_2',
    projectId: 'proj_1',
    projectName: 'Edificio Cordillera',
    title: 'OC-2026-4382 · Excavadora CAT',
    subtitle: 'Arriendos Maquinaria Central · Despacho en tránsito',
    category4m: 'MAQUINARIA',
    amountClp: 0,
    slipDays: 0,
    isCriticalPath: false,
    isHseCritical: false,
    shortageQty: 120,
    unit: 'hora',
    materialName: 'Excavadora CAT',
    poNumber: 'OC-2026-4382',
    supplierName: 'Arriendos Maquinaria Central',
    poDispatchRequested: true,
    poDelayDays: 0,
    overdueHours: 0,
    budgetUsagePct: 0,
    vars: {
      obra: 'Edificio Cordillera',
      material: 'Excavadora CAT',
      faltante: '120 hora',
      oc: 'OC-2026-4382',
      proveedor: 'Arriendos Maquinaria Central',
      dias_atraso: 0,
      partida: 'Excavación',
      monto_riesgo: '$0',
    },
  },
  {
    id: 'ev_hse',
    entityType: 'SITE_EVENT',
    entityId: 'ev_1',
    projectId: 'proj_1',
    projectName: 'Edificio Cordillera',
    title: 'Capataz (WHATSAPP_GROUP)',
    subtitle: 'Peligro de caída en losa piso 7 sin baranda perimetral',
    category4m: 'MANO_DE_OBRA',
    amountClp: 3700000,
    slipDays: 2,
    isCriticalPath: true,
    isHseCritical: true,
    shortageQty: 0,
    poDelayDays: 0,
    overdueHours: 0,
    budgetUsagePct: 0,
    vars: {
      obra: 'Edificio Cordillera',
      canal: 'WHATSAPP_GROUP',
      partida: 'Peligro de caída en losa piso 7 sin baranda perimetral',
    },
  },
];

test('pure pipeline filters delayed/un-dispatched POs, interpolates variables and emits StepExecutionTrace[]', () => {
  const poTemplate = STARTER_AUTOMATION_TEMPLATES.find((t) => t.key === 'po-supplier-chase');
  assert.ok(poTemplate);

  // Wednesday 10:30 Santiago time (13:30 UTC) -> inside working hours
  const wednesdayMorning = new Date('2026-12-16T13:30:00Z');
  const res = evaluateAutomationPipeline({
    rule: {
      id: 'rule_1',
      name: poTemplate.name,
      enabled: true,
      respectWorkingHours: true,
      trigger: poTemplate.trigger,
      conditions: poTemplate.conditions,
      actions: poTemplate.actions,
    },
    candidateItems: SAMPLE_ITEMS,
    referenceDate: wednesdayMorning,
    projectWorkingHours: {
      timezone: 'America/Santiago',
      days: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
      start: '08:00',
      end: '18:00',
      holidays: [],
    },
  });

  assert.equal(res.deferredByWorkingHours, false);
  assert.equal(res.matchedItems.length, 1);
  assert.equal(res.matchedItems[0].poNumber, 'OC-2026-4455');
  assert.equal(res.traces.length, 4); // 1 trigger + 1 condition + 2 actions
  assert.equal(res.traces[0].countBefore, 3);
  assert.equal(res.traces[1].countAfter, 1);
  assert.ok(res.traces[2].simulatedPreviews[0].includes('OC-2026-4455'));
  assert.ok(res.traces[2].simulatedPreviews[0].includes('Llamada telefónica → Mensaje WhatsApp'));

  const text = interpolateTemplate('Pedir {{faltante}} de {{material}} ({{oc}}) a {{proveedor}}', SAMPLE_ITEMS[0]);
  assert.equal(text, 'Pedir 4.200 kg de Acero A630-420H (OC-2026-4455) a Proveedor Acero A630-420H');
});

test('working-hours guard defers regular rules on weekends/nights but lets HSE 24/7 bypass immediately', () => {
  // Saturday 03:45 Santiago time (06:45 UTC)
  const saturdayNight = new Date('2026-12-19T06:45:00Z');
  const wh = evaluateWorkingHoursWindow(saturdayNight, {
    timezone: 'America/Santiago',
    days: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    start: '08:00',
    end: '18:00',
    holidays: [],
  });
  assert.equal(wh.withinWindow, false);
  assert.equal(wh.localDay, 'SAT');

  const poTemplate = STARTER_AUTOMATION_TEMPLATES.find((t) => t.key === 'po-supplier-chase');
  const deferred = evaluateAutomationPipeline({
    rule: {
      id: 'rule_po',
      name: poTemplate.name,
      enabled: true,
      respectWorkingHours: true,
      trigger: poTemplate.trigger,
      conditions: poTemplate.conditions,
      actions: poTemplate.actions,
    },
    candidateItems: SAMPLE_ITEMS,
    referenceDate: saturdayNight,
  });
  assert.equal(deferred.deferredByWorkingHours, true);

  const hseTemplate = STARTER_AUTOMATION_TEMPLATES.find((t) => t.key === 'hse-fast-track-247');
  const hseEval = evaluateAutomationPipeline({
    rule: {
      id: 'rule_hse',
      name: hseTemplate.name,
      enabled: true,
      respectWorkingHours: true, // Even if someone toggled respectWorkingHours on, HSE critical bypasses!
      trigger: hseTemplate.trigger,
      conditions: hseTemplate.conditions,
      actions: hseTemplate.actions,
    },
    candidateItems: SAMPLE_ITEMS,
    referenceDate: saturdayNight,
  });
  assert.equal(hseEval.deferredByWorkingHours, false);
  assert.equal(hseEval.bypassedWorkingHoursForHse, true);
  assert.equal(hseEval.matchedItems.length, 1);
  assert.equal(hseEval.matchedItems[0].entityId, 'ev_1');
});

test('contacts service enforces contact channel presence, RBAC and matches PO supplier automatically', async () => {
  const contactsStore = [
    {
      id: 'c_steel',
      tenantId: 't_1',
      projectId: 'p_1',
      name: 'Roberto Aguilera',
      company: 'Proveedor Acero A630-420H',
      contactType: 'SUPPLIER',
      specialty: 'Acero A630-420H',
      phone: '+56933330002',
      email: 'despacho@aceroschile.cl',
      preferredChannel: 'CALL',
      slaMinutes: 25,
      erpSupplierMatch: 'Proveedor Acero A630-420H',
      isActive: true,
      project: { id: 'p_1', code: 'OBRA-1', name: 'Edificio Cordillera' },
      agentMissions: [],
      createdAt: new Date(),
    },
  ];

  const prisma = {
    externalContact: {
      findMany: async () => contactsStore,
      create: async ({ data }) => ({ id: 'c_new', ...data, createdAt: new Date() }),
    },
    purchaseOrder: {
      findMany: async () => [
        {
          id: 'po_1',
          projectId: 'p_1',
          poNumber: 'OC-2026-4455',
          supplierName: 'Proveedor Acero A630-420H',
          remainingQty: 4200,
          dispatchRequested: false,
          resource: { name: 'Acero A630-420H', unit: 'kg' },
          project: { name: 'Edificio Cordillera' },
        },
      ],
    },
    project: {
      findFirst: async () => ({ id: 'p_1', tenantId: 't_1' }),
    },
  };

  const svc = new ContactsService(prisma);
  const adminCtx = {
    userId: 'u_1',
    tenantId: 't_1',
    email: 'admin@andes.cl',
    tenantRole: 'TENANT_ADMIN',
    projectRoles: [],
  };

  // Rejects when both phone and email are empty
  await assert.rejects(
    svc.create(adminCtx, {
      name: 'Sin Canales',
      contactType: 'SUPPLIER',
      phone: '',
      email: '',
    }),
    { status: 400 },
  );

  // Member without elevated role cannot create global contact (projectId: null)
  await assert.rejects(
    svc.create(
      {
        userId: 'u_2',
        tenantId: 't_1',
        email: 'member@andes.cl',
        tenantRole: 'MEMBER',
        projectRoles: [{ projectId: 'p_1', role: 'SITE_CHIEF' }],
      },
      {
        name: 'Global Contact',
        contactType: 'TRANSPORTER',
        phone: '+56988887777',
      },
    ),
    { status: 403 },
  );

  // Lists contacts enriched with linked open POs
  const listed = await svc.list(adminCtx);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].linkedOpenPos.length, 1);
  assert.equal(listed[0].linkedOpenPos[0].poNumber, 'OC-2026-4455');

  // Resolves best external contact by supplierName
  const matched = await svc.resolveBestExternalContact({
    tenantId: 't_1',
    projectId: 'p_1',
    supplierName: 'Proveedor Acero A630-420H SpA',
  });
  assert.equal(matched.id, 'c_steel');
});

test('agentic mission climbs CALL -> WHATSAPP -> EMAIL -> ESCALATE_INTERNAL ladder and closes on concrete reply', async () => {
  const prevApiKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY; // Force deterministic reproducible evaluation

  try {
    const rules = [];
    const runs = [];
    const missions = [];
    const attempts = [];
    const actionItems = [];
    const auditLogs = [];
    const siteEvents = [];
    const waSent = [];

    const project = {
      id: 'proj_1',
      tenantId: 't_1',
      code: 'OBRA-1',
      name: 'Edificio Cordillera',
      siteFixedDailyClp: 1850000,
      workingHoursJson: {
        timezone: 'America/Santiago',
        days: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
        start: '00:00',
        end: '23:59',
        holidays: [],
      },
      budgetAccounts: [],
      resources: [
        {
          id: 'res_steel',
          name: 'Acero A630-420H',
          unit: 'kg',
          stocks: [{ availableQty: 0 }],
          purchaseOrders: [],
        },
      ],
      purchaseOrders: [
        {
          id: 'po_steel_1',
          projectId: 'proj_1',
          resourceId: 'res_steel',
          poNumber: 'OC-2026-4455',
          supplierName: 'Proveedor Acero A630-420H',
          orderedQty: 4200,
          remainingQty: 4200,
          dispatchRequested: false,
          promisedDate: null,
          createdAt: new Date(Date.now() - 3 * 86_400_000),
          resource: { id: 'res_steel', name: 'Acero A630-420H', unit: 'kg' },
        },
      ],
      planVersions: [],
      planningConstraints: [],
      actionItems: [],
      siteEvents: [],
    };

    const contact = {
      id: 'cnt_1',
      tenantId: 't_1',
      projectId: 'proj_1',
      name: 'Roberto Aguilera',
      company: 'Proveedor Acero A630-420H',
      contactType: 'SUPPLIER',
      specialty: 'Acero A630-420H',
      phone: '+56933330002',
      email: 'despacho@aceroschile.cl',
      preferredChannel: 'CALL',
      slaMinutes: 25,
      erpSupplierMatch: 'Proveedor Acero A630-420H',
      agentNotes: 'Entregas parciales hasta las 14:00',
      isActive: true,
    };

    const prisma = {
      externalContact: {
        findMany: async () => [contact],
      },
      user: {
        findMany: async () => [],
        findFirst: async () => ({
          id: 'u_chief',
          tenantId: 't_1',
          email: 'jefe@andes.cl',
          fullName: 'Rodrigo Valdés',
          phone: '+56911110002',
          tenantRole: 'TENANT_ADMIN',
          isActive: true,
          tenant: { slug: 'andes', name: 'Constructora Andes' },
          projectRoles: [{ projectId: 'proj_1', role: 'SITE_CHIEF' }],
        }),
      },
      userProjectRole: {
        findFirst: async () => ({
          role: 'SITE_CHIEF',
          user: {
            id: 'u_chief',
            fullName: 'Rodrigo Valdés',
            phone: '+56911110002',
            email: 'jefe@andes.cl',
          },
        }),
      },
      project: {
        findMany: async () => [project],
      },
      automationRule: {
        count: async () => rules.length,
        create: async ({ data }) => {
          const row = {
            id: `rule_${rules.length + 1}`,
            lastRunAt: null,
            runCount: 0,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          rules.push(row);
          return row;
        },
        findMany: async () => rules,
        findFirst: async ({ where }) => rules.find((r) => r.id === where.id) || null,
        update: async ({ where, data }) => {
          const row = rules.find((r) => r.id === where.id);
          if (data.lastRunAt) row.lastRunAt = data.lastRunAt;
          if (data.runCount?.increment) row.runCount += data.runCount.increment;
          return row;
        },
      },
      automationRun: {
        create: async ({ data }) => {
          const r = { id: `run_${runs.length + 1}`, createdAt: new Date(), ...data };
          runs.push(r);
          return r;
        },
      },
      agentMission: {
        findFirst: async ({ where }) => {
          if (where.id) {
            const m = missions.find((x) => x.id === where.id);
            if (!m) return null;
            const mAttempts = attempts
              .filter((a) => a.missionId === m.id)
              .sort((a, b) => b.createdAt - a.createdAt);
            return { ...m, project, contact, attempts: mAttempts.slice(0, 1) };
          }
          return (
            missions.find(
              (x) =>
                x.ruleId === where.ruleId &&
                x.entityId === where.entityId &&
                ['IN_PROGRESS', 'WAITING_REPLY'].includes(x.status),
            ) || null
          );
        },
        findMany: async () =>
          missions.map((m) => ({
            ...m,
            project,
            rule: rules.find((r) => r.id === m.ruleId),
            contact,
            attempts: attempts.filter((a) => a.missionId === m.id),
          })),
        create: async ({ data }) => {
          const m = {
            id: `mis_${missions.length + 1}`,
            createdAt: new Date(),
            updatedAt: new Date(),
            resolvedAt: null,
            outcomeSummary: null,
            extractedDataJson: null,
            ...data,
          };
          missions.push(m);
          return m;
        },
        update: async ({ where, data }) => {
          const m = missions.find((x) => x.id === where.id);
          Object.assign(m, data, { updatedAt: new Date() });
          return { ...m, project };
        },
        updateMany: async () => ({ count: 1 }),
      },
      missionAttempt: {
        create: async ({ data }) => {
          const a = {
            id: `att_${attempts.length + 1}`,
            createdAt: new Date(),
            updatedAt: new Date(),
            responseSummary: null,
            transcriptJson: null,
            ...data,
          };
          attempts.push(a);
          return a;
        },
        update: async ({ where, data }) => {
          const a = attempts.find((x) => x.id === where.id);
          Object.assign(a, data, { updatedAt: new Date() });
          return a;
        },
      },
      actionItem: {
        create: async ({ data }) => {
          const item = { id: `ai_${actionItems.length + 1}`, ...data };
          actionItems.push(item);
          return item;
        },
      },
      auditLog: {
        findFirst: async () => auditLogs[auditLogs.length - 1] || null,
        count: async () => auditLogs.length,
        create: async ({ data }) => {
          auditLogs.push(data);
          return data;
        },
      },
      siteEvent: {
        create: async ({ data }) => {
          siteEvents.push(data);
          return data;
        },
      },
    };

    const governance = new GovernanceService(prisma);
    const realtime = new RealtimeEventsService();
    const roleSim = new RoleSimulatorService(prisma);
    const emailSvc = new EmailChannelService(prisma, roleSim);
    const contactsSvc = new ContactsService(prisma, governance);
    const fakeWa = {
      getTransportMode: () => 'sim',
      setTransportMode: () => ({ transportMode: 'sim' }),
      sendMessage: async (_ctx, body) => {
        waSent.push(body);
        return { queued: true, jobId: 'sim_1' };
      },
    };

    const automations = new AutomationsService(
      prisma,
      contactsSvc,
      governance,
      realtime,
      emailSvc,
      roleSim,
      undefined,
      fakeWa,
    );

    const ctx = {
      userId: 'u_admin',
      tenantId: 't_1',
      tenantSlug: 'andes',
      tenantName: 'Constructora Andes',
      email: 'admin@andes.cl',
      fullName: 'Carlos Méndez',
      tenantRole: 'TENANT_ADMIN',
      projectRoles: [],
    };

    // 1. Lazy Starter Seeding creates 5 starter rules
    const seededRules = await automations.listRules(ctx);
    assert.equal(seededRules.length, 5);
    const poChaseRule = seededRules.find((r) => r.starterKey === 'po-supplier-chase');
    assert.ok(poChaseRule);

    // 2. Dry-Run evaluates without creating missions
    const dryRes = await automations.runRule(ctx, poChaseRule.id, { dryRun: true });
    assert.equal(dryRes.mode, 'DRY_RUN');
    assert.equal(dryRes.itemsMatched, 1);
    assert.equal(missions.length, 0);

    // 3. Live Run creates 1 mission starting at Step 0 (CALL)
    const liveRes = await automations.runRule(ctx, poChaseRule.id, {
      dryRun: false,
      ignoreWorkingHours: true,
      autoSimulateReply: false,
    });
    assert.equal(liveRes.missionsCreated, 1);
    assert.equal(missions.length, 1);
    assert.equal(missions[0].currentChannel, 'CALL');
    assert.equal(missions[0].status, 'WAITING_REPLY');

    // Anti-spam idempotency: running again while open does not create duplicate mission
    const duplicateRun = await automations.runRule(ctx, poChaseRule.id, {
      dryRun: false,
      ignoreWorkingHours: true,
    });
    assert.equal(duplicateRun.missionsCreated, 0);
    assert.equal(missions.length, 1);

    // 4. Contact does not answer CALL -> advances automatically to WHATSAPP
    const afterNoCall = await automations.advanceMission(ctx, missions[0].id, {
      action: 'NO_ANSWER_NEXT_CHANNEL',
    });
    assert.equal(afterNoCall.currentChannel, 'WHATSAPP');
    assert.equal(waSent.length, 1);

    // 5. Evasive reply on WhatsApp ("no sé todavía, llámame más tarde") -> does NOT mark achieved
    const afterEvasive = await automations.advanceMission(ctx, missions[0].id, {
      action: 'SIMULATE_CONTACT_REPLY',
      replyText: 'Todavía no sé bien, te aviso más tarde',
    });
    assert.equal(afterEvasive.status, 'WAITING_REPLY');

    // 6. Still no confirmation -> advances to EMAIL
    const afterNoWa = await automations.advanceMission(ctx, missions[0].id, {
      action: 'NO_ANSWER_NEXT_CHANNEL',
    });
    assert.equal(afterNoWa.currentChannel, 'EMAIL');
    assert.equal(siteEvents.length, 1); // Outbound email persisted in SiteEvent

    // 7. Supplier replies to email confirming partial delivery tomorrow 08:30 -> ACHIEVED + AuditLog + ActionItem!
    const afterEmailConfirm = await automations.advanceMission(ctx, missions[0].id, {
      action: 'SIMULATE_CONTACT_REPLY',
      replyText: 'Confirmado despacho mañana a las 08:30 hrs con 2.200 kg en camión pluma.',
    });
    assert.equal(afterEmailConfirm.status, 'ACHIEVED');
    assert.ok(afterEmailConfirm.extractedData.fecha_despacho.includes('08:30'));
    assert.equal(afterEmailConfirm.extractedData.cantidad_confirmada, '2.200 kg');
    assert.ok(auditLogs.some((a) => a.folio && a.folio.startsWith('MIS-')));
    assert.ok(actionItems.some((ai) => ai.title.includes('Validar compromiso conseguido')));
  } finally {
    if (prevApiKey !== undefined) process.env.OPENAI_API_KEY = prevApiKey;
  }
});
