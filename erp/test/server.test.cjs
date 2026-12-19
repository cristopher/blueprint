const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createErp } = require('../server.cjs');

const credentials = { Client: 'demo', Company: 'ANDES', User: 'reader', Password: 'secret' };
const products = '/api/sale/GetProducts';
const orders = '/api/PurchaseOrder/List';
const detail = '/api/PurchaseOrder/Get?Number=412&Series=OC';
const units = '/api/Construction/Units?businessCenterId=CORD-01';

async function start(t, file) {
  const env = { ERP_CLIENT: 'demo', ERP_USER: 'reader', ERP_PASSWORD: 'secret' };
  const server = createErp({ file, env }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const auth = values => fetch(url + '/api/auth?' + new URLSearchParams(values));
  const reader = async () => {
    const token = await (await auth(credentials)).json();
    assert.equal(token.token_type, 'Bearer');
    assert.ok(token.access_token);
    return (path, method = 'GET') => fetch(url + path, {
      method, headers: { Authorization: 'Bearer ' + token.access_token },
    });
  };
  const call = (resource, method = 'GET', body) => fetch(url + '/console/' + resource, {
    method,
    headers: {
      'X-ERP-Console': '1',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const put = (resource, body) => call(resource, 'PUT', body);
  return { url, auth, reader, call, put, server };
}

test('requires four credentials and a read-only token', async t => {
  const { url, auth, reader } = await start(t);
  for (const key of Object.keys(credentials)) {
    assert.equal((await auth({ ...credentials, [key]: 'wrong' })).status, 401);
  }
  const read = await reader();
  for (const path of [products, orders, detail, units]) {
    assert.equal((await fetch(url + path)).status, 401);
    assert.equal((await read(path, 'PUT')).status, 405);
  }
  assert.equal((await read('/console/units', 'PUT')).status, 403);
  assert.equal((await fetch(url + '/console/state', {
    headers: { 'X-ERP-Console': '1', Origin: 'http://example.invalid' },
  })).status, 403);
  const host = new URL(url).host;
  assert.equal((await fetch(url + '/console/state', {
    headers: { 'X-ERP-Console': '1', Origin: 'https://' + host },
  })).status, 200);
  assert.equal((await read('/api/Construction/Units?businessCenterId=other')).status, 404);
});

test('each token sees consistent quantities even during a receipt or outage', async t => {
  const { reader, put } = await start(t);
  const before = await reader();
  for (const received of [-1, 1.5, 21, '2']) {
    assert.equal((await put('supply', { received, outage: false })).status, 400);
  }
  await put('supply', { received: 12, outage: false });
  const after = await reader();
  await put('supply', { received: 12, outage: true });
  for (const [get, qty] of [[before, 5], [after, 12]]) {
    const { productList } = await (await get(products)).json();
    assert.equal(productList[0].stockDetail[0].stock, qty);
    const { purchaseOrderData } = await (await get(detail)).json();
    assert.equal(purchaseOrderData.purchaseOrderDetail[0].receivedQuantity, qty);
  }
  const failed = await reader();
  assert.equal((await failed(orders)).status, 200);
  assert.equal((await failed(detail)).status, 503);
});

test('WC creation is idempotent per building and survives a restart with stock intact', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'erp-test-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const file = join(directory, 'state.json');
  const { put, server } = await start(t, file);
  const wc = { buildingCode: 'ED-S', floor: 4, code: 'WC-401' };
  for (const code of ['wc-1', 'WC-', 'WC-1234567', 'XX-4']) {
    assert.equal((await put('units', { ...wc, code })).status, 400);
  }
  for (const floor of [0, 8, 2.1, '2']) assert.equal((await put('units', { ...wc, floor })).status, 400);
  assert.equal((await put('units', { ...wc, buildingCode: 'other' })).status, 400);
  await put('supply', { received: 7, outage: false });
  const creations = await Promise.all([put('units', wc), put('units', wc)]);
  assert.deepEqual(creations.map(r => r.status).sort(), [200, 201]);
  assert.equal((await put('units', { ...wc, floor: 5 })).status, 409);
  await new Promise(resolve => server.close(resolve));
  const restarted = await start(t, file);
  const get = await restarted.reader();
  const data = await (await get(units)).json();
  assert.deepEqual(data.units.map(u => u.buildingCode), ['ED-N', 'ED-S']);
  assert.deepEqual(data.units[1], { ...wc, sku: 'SAN-WC-01' });
  assert.equal((await (await get(products)).json()).productList[0].stock, 7);
});

test('supports full product lifecycle, Kardex stock movements, reservations and legacy state migration', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'erp-full-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const file = join(directory, 'state.json');
  // Seed legacy format first to verify automatic migration
  writeFileSync(file, JSON.stringify({ received: 9, outage: false, units: [{ buildingCode: 'ED-N', floor: 4, code: 'WC-401', sku: 'SAN-WC-01' }] }));

  const { call, reader } = await start(t, file);
  const migrated = await (await call('state')).json();
  assert.equal(migrated.products.find(p => p.code === 'SAN-WC-01').stock, 9);

  // Create new SKU
  const createRes = await call('products', 'POST', {
    code: 'mat-cem-25',
    name: 'Cemento Especial 25kg',
    unit: 'saco',
    stock: 100,
    reservedStock: 15,
  });
  assert.equal(createRes.status, 201);
  const cem = await createRes.json();
  assert.equal(cem.code, 'MAT-CEM-25');
  assert.equal(cem.availableStock, 85);

  // Reject duplicate normalized SKU
  assert.equal((await call('products', 'POST', {
    code: 'MAT-CEM-25', name: 'Duplicado', unit: 'saco', stock: 10,
  })).status, 409);

  // Inventory movements: IN, OUT, RESERVE, UNRESERVE, ADJUST
  assert.equal((await call('inventory/movements', 'POST', {
    sku: 'MAT-CEM-25', type: 'IN', quantity: 20, note: 'Ingreso guía 101',
  })).status, 201); // stock: 120, reserved: 15 -> avail: 105

  // Cannot consume into reserved stock
  assert.equal((await call('inventory/movements', 'POST', {
    sku: 'MAT-CEM-25', type: 'OUT', quantity: 110,
  })).status, 409);

  assert.equal((await call('inventory/movements', 'POST', {
    sku: 'MAT-CEM-25', type: 'OUT', quantity: 25, note: 'Salida losa piso 2',
  })).status, 201); // stock: 95, reserved: 15 -> avail: 80

  assert.equal((await call('inventory/movements', 'POST', {
    sku: 'MAT-CEM-25', type: 'RESERVE', quantity: 10, note: 'Reserva estuco',
  })).status, 201); // stock: 95, reserved: 25 -> avail: 70

  // Verify Defontana API reflects exact stock & totalReservedStock
  const get = await reader();
  const catalog = await (await get(products)).json();
  const apiCem = catalog.productList.find(p => p.code === 'MAT-CEM-25');
  assert.ok(apiCem);
  assert.equal(apiCem.stockDetail[0].stock, 95);
  assert.equal(apiCem.stockDetail[0].totalReservedStock, 25);

  // Cannot delete SAN-WC-01 while referenced by OC-412
  assert.equal((await call('products/SAN-WC-01', 'DELETE')).status, 409);
  // Can delete unreferenced product after creating a temp SKU
  await call('products', 'POST', { code: 'TMP-01', name: 'Temporal', unit: 'unidad', stock: 1 });
  assert.equal((await call('products/TMP-01', 'DELETE')).status, 200);
});

test('supports creating multi-line purchase orders, partial/full receipts, status transitions and pagination', async t => {
  const { call, reader } = await start(t);

  // Add a new product and supplier
  assert.equal((await call('suppliers', 'POST', {
    name: 'Hormigones y Morteros Sur SpA', rut: '76.111.222-3', specialty: 'Obra gruesa',
  })).status, 201);
  assert.equal((await call('products', 'POST', {
    code: 'MAT-MOR-40', name: 'Mortero Predosificado 40kg', unit: 'saco', stock: 10,
  })).status, 201);

  // Create multi-line OC-413
  const createOc = await call('orders', 'POST', {
    series: 'OC',
    number: 413,
    providerName: 'Hormigones y Morteros Sur SpA',
    businessCenterId: 'CORD-01',
    notes: 'Pedido semanal albañilería',
    lines: [
      { productId: 'MAT-MOR-40', quantity: 50, unitPriceClp: 4800 },
      { productId: 'HER-TAL-01', quantity: 3, unitPriceClp: 145000 },
    ],
  });
  assert.equal(createOc.status, 201);
  const oc413 = await createOc.json();
  assert.equal(oc413.poNumber, 'OC-413');
  assert.equal(oc413.status, 'APROBADO');

  // Partial receipt on OC-413 updates both OC receivedQuantity and warehouse stock
  const rec1 = await call('orders/OC/413/receive', 'POST', {
    mode: 'delta',
    reference: 'GD-9901',
    lines: [{ productId: 'MAT-MOR-40', quantity: 30 }],
  });
  assert.equal(rec1.status, 200);
  assert.equal((await rec1.json()).status, 'PARCIALMENTE RECEPCIONADO');

  const stAfterPartial = await (await call('state')).json();
  assert.equal(stAfterPartial.products.find(p => p.code === 'MAT-MOR-40').stock, 40); // 10 + 30

  // Over-receiving is rejected
  assert.equal((await call('orders/OC/413/receive', 'POST', {
    mode: 'delta',
    lines: [{ productId: 'MAT-MOR-40', quantity: 25 }],
  })).status, 400);

  // Complete remaining lines
  const rec2 = await call('orders/OC/413/receive', 'POST', {
    mode: 'delta',
    lines: [
      { productId: 'MAT-MOR-40', quantity: 20 },
      { productId: 'HER-TAL-01', quantity: 3 },
    ],
  });
  assert.equal(rec2.status, 200);
  assert.equal((await rec2.json()).status, 'COMPLETAMENTE RECEPCIONADO');

  // Verify Defontana wire format & pagination on List and Get
  const get = await reader();
  const page0 = await (await get('/api/PurchaseOrder/List?ItemsPerPage=1&Page=0')).json();
  const page1 = await (await get('/api/PurchaseOrder/List?ItemsPerPage=1&Page=1')).json();
  assert.equal(page0.totalItems, 2);
  assert.equal(page0.data.length, 1);
  assert.equal(page1.data.length, 1);

  const detail413 = await (await get('/api/PurchaseOrder/Get?Number=413&Series=OC')).json();
  assert.equal(detail413.purchaseOrderData.providerInfo.name, 'Hormigones y Morteros Sur SpA');
  assert.equal(detail413.purchaseOrderData.purchaseOrderDetail.length, 2);

  // Cancel OC-413 and verify status becomes ANULADO
  const cancelRes = await call('orders/OC/413', 'PATCH', { status: 'ANULADO' });
  assert.equal(cancelRes.status, 200);
  assert.equal((await cancelRes.json()).status, 'ANULADO');
  // Receiving on a cancelled order fails with 409
  assert.equal((await call('orders/OC/413/receive', 'POST', {
    mode: 'set', lines: [{ productId: 'MAT-MOR-40', quantity: 0 }],
  })).status, 409);
});
