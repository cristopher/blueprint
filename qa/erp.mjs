// Seeded, isolated QA stack only. Run via compose exec -T api node --input-type=module < qa/erp.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { PrismaClient } from '@destraba/database';

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.WA_CLIENT_ID, 'isolated-qa');
assert.equal(new URL(process.env.DATABASE_URL).host, 'db:5432');
assert.equal(process.env.ERP_MOCK_URL, 'http://erp-mock:3910');
const require = createRequire(import.meta.url);
const XLSX = require('xlsx');
const { Queue } = require('bullmq');
const { getWaConfig, WA_QUEUES } = require('@destraba/shared');
const { prefix, redisUrl } = getWaConfig();
const outbound = new Queue(WA_QUEUES.OUTBOUND, { prefix, connection: { url: redisUrl } });
const db = new PrismaClient();

async function request(path, token, body, status = 200, method = body ? 'POST' : 'GET') {
  const form = body instanceof FormData;
  const response = await fetch('http://web/api/v1/' + path, {
    method, signal: AbortSignal.timeout(15000),
    headers: {
      ...(!form && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: form ? body : JSON.stringify(body),
  });
  assert.ok([status].flat().includes(response.status),
    method + ' ' + path + ' returned ' + response.status + ', expected ' + status);
  return response.json();
}

const login = async email => (await request('auth/login', null, { email, password: 'Destraba2026!' }, 201)).accessToken;
function form(scenario, file, filename = 'cordillera.csv') {
  const body = new FormData();
  if (scenario !== undefined) body.set('scenario', scenario);
  if (file !== undefined) body.set('file', new Blob([file]), filename);
  return body;
}

async function snapshot(tenantIds) {
  const where = { tenantId: { in: tenantIds } };
  const orderBy = { id: 'asc' };
  const records = {};
  for (const model of [
    'projectBuilding', 'resourceItem', 'inventoryStock', 'purchaseOrder', 'budgetAccount', 'externalContact',
    'planVersion', 'ganttTask', 'planningConstraint', 'actionItem', 'automationRun', 'agentMission', 'missionAttempt',
  ]) {
    records[model] = await db[model].findMany({ where, orderBy });
  }
  // The fake worker can independently deliver inbound fixtures while these checks run.
  records.sent = await db.siteEvent.findMany({
    where: { ...where, OR: [
      { externalId: { startsWith: 'out_' } }, { externalId: { startsWith: 'sim_out_' } }, { channel: 'EMAIL' },
    ] }, orderBy,
  });
  records.outbound = await outbound.getJobCounts();
  return records;
}

// Match the demand in datasets/planificacion-semanal-cordillera.csv inside the API container.
const plan = [
  ['WBS', 'Partida', 'Fecha_Inicio', 'Material', 'Cantidad_Requerida', 'Unidad'],
  ['SEM-01', 'Instalación WC piso 4', '2026-12-21', 'WC Cerámico Completo', 20, 'unidad'],
  ['SEM-02', 'Perforación', '2026-12-22', 'Taladro Percutor Industrial', 1, 'unidad'],
  ['SEM-03', 'Enfierradura', '2026-12-23', 'Acero A630-420H', 12, 'ton'],
];
const csv = plan.map(row => row.join(',')).join('\n');
const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(plan), 'Semanal');
const xlsx = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });

function checkBatch(batch, projectId, receivedQty) {
  assert.equal(batch.simulated, true);
  assert.equal(batch.projectId, projectId);
  assert.deepEqual(batch.items.toSorted((a, b) => a.sku.localeCompare(b.sku)), [
    { sku: 'HER-TAL-01', name: 'Taladro Percutor Industrial', unit: 'unidad', availableQty: 1 },
    { sku: 'MAT-FIERRO-A630', name: 'Acero A630-420H', unit: 'kg', availableQty: 12000 },
    { sku: 'SAN-WC-01', name: 'WC Cerámico Completo', unit: 'unidad', availableQty: receivedQty },
  ]);
  assert.deepEqual(batch.orders, [{
    poNumber: 'OC-412', supplierName: 'Sanitarios del Pacífico S.A.', sku: 'SAN-WC-01',
    orderedQty: 20, receivedQty, remainingQty: 20 - receivedQty,
  }]);
}

let otherBuilding;
try {
  const [admin, manager, member, foreign] = await Promise.all(
    ['admin@andes.cl', 'gerencia@andes.cl', 'jefe@andes.cl', 'admin@litoral.cl'].map(login),
  );
  const projects = await request('projects', admin);
  const site = projects.find(p => p.code === 'CORD-01');
  const other = projects.find(p => p.code === 'PON-02');
  const coast = await request('projects', foreign);
  const north = site.buildings.find(b => b.code === 'ED-N');
  assert.equal(north.name, 'Edificio Norte');
  assert.equal(site.stocks.find(s => s.resource.sku === 'SAN-WC-01').availableQty, 5);

  // PON-02 has no seeded buildings. Create a temporary sibling-site fixture for the ownership check.
  otherBuilding = await db.projectBuilding.create({ data: {
    projectId: other.id, tenantId: other.tenantId, code: 'QA-' + randomUUID().slice(0, 8), name: 'Torre QA', floors: 7,
  } });
  const read = () => snapshot([site.tenantId, coast[0].tenantId]);
  const before = await read();
  const root = id => 'projects/' + id + '/erp/';
  const preview = (body, status, token = admin) => request(root(site.id) + 'preview', token, body, status);
  const stock = await preview(form());
  checkBatch(stock, site.id, 5);
  assert.equal(stock.shortages, null);
  assert.equal(stock.unmatched, null);

  for (const list of [projects, await request('projects', manager)]) {
    assert.equal(list.find(p => p.id === site.id).erpPreviewEnabled, true);
    assert.ok(list.filter(p => p.id !== site.id).every(p => !('erpPreviewEnabled' in p)));
  }
  for (const list of [coast, await request('projects', member)]) {
    assert.ok(list.length && list.every(p => !('erpPreviewEnabled' in p)));
  }
  const wcPath = (projectId, buildingId = north.id, code = 'WC-411') =>
    root(projectId) + 'buildings/' + buildingId + '/wcs/' + code;
  const listWcs = token => request(root(site.id) + 'wcs', token);
  const initial = await listWcs(admin);
  for (const [token, projectId, status] of [
    [null, site.id, 401], [member, site.id, 403], [foreign, site.id, 404],
    [foreign, coast[0].id, 404], [admin, other.id, 404], [admin, randomUUID(), 404],
  ]) {
    await request(root(projectId) + 'preview', token, form('outage'), status);
    await request(root(projectId) + 'wcs', token, undefined, status);
    await request(wcPath(projectId), token, { floor: 4 }, status, 'PUT');
  }
  console.log('ERP · optional plan, role visibility, session, tenant and project isolation passed');

  const partial = await preview(form('partial', csv));
  checkBatch(partial, site.id, 5);
  assert.deepEqual(partial.shortages, [{
    wbsCode: 'SEM-01', materialName: 'WC Cerámico Completo', unit: 'unidad',
    requiredQty: 20, availableQty: 5, shortageQty: 15, poNumber: 'OC-412',
  }]);
  assert.deepEqual(partial.unmatched, []);
  const complete = await preview(form('complete', csv), 200, manager);
  checkBatch(complete, site.id, 20);
  assert.deepEqual(complete.shortages, []);
  assert.deepEqual(complete.unmatched, []);
  assert.deepEqual(await read(), before);
  const outage = await preview(form('outage', csv), 503);
  assert.ok(outage.message);
  for (const key of ['items', 'orders', 'shortages', 'unmatched']) assert.ok(!(key in outage));
  assert.deepEqual(await preview(form('partial', csv)), partial);
  assert.deepEqual(await preview(form('partial', xlsx, 'cordillera.xlsx')), partial);
  console.log('ERP · partial 15, complete 0, outage with no fallback, retry and XLSX parity passed');

  const extra = await preview(form('complete', csv.replace(',20,unidad', ',21,unidad').replace(',12,ton', ',13,ton')
    + '\nSEM-04,Terminación,2026-12-24,Pintura QA,3,lt'));
  assert.deepEqual(extra.unmatched, [{ wbsCode: 'SEM-04', materialName: 'Pintura QA' }]);
  assert.deepEqual(extra.shortages, [
    { ...partial.shortages[0], requiredQty: 21, availableQty: 20, shortageQty: 1, poNumber: null },
    { wbsCode: 'SEM-03', materialName: 'Acero A630-420H', unit: 'kg', requiredQty: 13000,
      availableQty: 12000, shortageQty: 1000, poNumber: null },
  ]);
  await preview(form('invalid'), 400);
  await preview(form('partial', csv.replace(',12,ton', ',12,lt')), 400);
  await preview(form('partial', 'WBS,Cantidad\nA,5'), 400);
  await preview(form('partial', 'WBS,Partida,Cantidad\nA,Instalación,5'), 400);
  await preview(form('partial', csv, 'plan.txt'), 400);
  const maxCsvBytes = 5 * 1024 * 1024;
  const paddedCsv = Buffer.alloc(maxCsvBytes + 1, 32);
  paddedCsv.write(csv, 'utf8');
  assert.deepEqual(await preview(form('partial', paddedCsv.subarray(0, maxCsvBytes))), partial);
  await preview(form('partial', paddedCsv), [400, 413]);
  for (const [key, value] of [['url', 'https://example.invalid'], ['password', 'fixture'], ['autoDispatch', 'true']]) {
    const invalid = form('partial', csv);
    invalid.set(key, value);
    await preview(invalid, 400);
    await request(root(site.id) + 'preview?' + new URLSearchParams({ [key]: value }), admin, form(), 400);
  }
  console.log('ERP · open balance, unknown material, tonne conversion and input validation passed');

  const put = (body, status, buildingId, code) => request(wcPath(site.id, buildingId, code), admin, body, status, 'PUT');
  for (const floor of [0, 1.5, north.floors + 1, '4']) await put({ floor }, 400);
  for (const code of ['WC-A', 'WC-1234567', 'XX-411']) await put({ floor: 4 }, 400, north.id, code);
  await put({ floor: 4, sku: 'HER-TAL-01' }, 400);
  await put({ floor: 4 }, 404, randomUUID());
  await put({ floor: 4 }, 404, otherBuilding.id);
  assert.deepEqual(await listWcs(admin), initial);
  const wc = { buildingId: north.id, floor: 4, code: 'WC-411', sku: 'SAN-WC-01' };
  assert.deepEqual(await put({ floor: 4 }), wc);
  assert.deepEqual(await request(wcPath(site.id), manager, { floor: 4 }, 200, 'PUT'), wc);
  await put({ floor: 5 }, 409);
  const saved = await listWcs(manager);
  const isFixture = w => w.buildingId === north.id && w.code === wc.code;
  assert.deepEqual(saved.wcs.filter(isFixture), [wc]);
  assert.deepEqual(saved.wcs.filter(w => !isFixture(w)), initial.wcs.filter(w => !isFixture(w)));
  assert.deepEqual(await preview(form('partial', csv)), partial);
  assert.deepEqual(await read(), before);
  console.log('ERP · WC-411 in Edificio Norte floor 4, validation, replay, conflict and unchanged data and sends passed');
} finally {
  if (otherBuilding) await db.projectBuilding.delete({ where: { id: otherBuilding.id } });
  await Promise.all([outbound.close(), db.$disconnect()]);
}
