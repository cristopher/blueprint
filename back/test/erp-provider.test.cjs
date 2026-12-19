const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createErpMock } = require('../../qa/erp-mock.cjs');
const { DefontanaMockProvider } = require('../api/dist/integrations/erp/defontana-mock');

const ref = { companyId: 'ANDES', businessCenterId: 'CORD-01', storageId: 'BOD-CORD' };
const wc = { buildingId: 'north', floor: 4, code: 'WC-401', sku: 'SAN-WC-01' };
const products = '/api/sale/GetProducts';
const list = '/api/PurchaseOrder/List';
const detail = '/api/PurchaseOrder/Get';
let baseUrl, server;

test.before(async () => {
  server = createErpMock().listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());
const provider = (scenario = 'partial') => new DefontanaMockProvider(baseUrl, scenario);

// Corrupt only the designated response while retaining the simulator's HTTP behavior.
function changeResponse(t, path, change) {
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const response = await realFetch(url, options);
    if (new URL(url).pathname !== path) return response;
    const body = await response.json();
    change(body);
    return Response.json(body);
  });
}

test('partial and complete pulls replace the snapshot without adding receipts to stock', async () => {
  const [partial, complete] = await Promise.all([provider().pull(ref), provider('complete').pull(ref)]);
  assert.deepEqual(partial, {
    items: [
      { sku: 'SAN-WC-01', name: 'WC Cerámico Completo', unit: 'unidad', availableQty: 5 },
      { sku: 'HER-TAL-01', name: 'Taladro Percutor Industrial', unit: 'unidad', availableQty: 1 },
      { sku: 'MAT-FIERRO-A630', name: 'Acero A630-420H', unit: 'kg', availableQty: 12000 },
    ],
    orders: [{
      poNumber: 'OC-412', supplierName: 'Sanitarios del Pacífico S.A.', sku: 'SAN-WC-01',
      orderedQty: 20, receivedQty: 5, remainingQty: 15,
    }],
    nextCursor: null,
  });
  assert.equal(complete.items[0].availableQty, 20);
  assert.equal(complete.orders[0].remainingQty, 0);
  assert.equal(complete.orders[0].receivedQty, 20);
});

test('only the selected storage contributes to available quantity', async t => {
  changeResponse(t, products, body => {
    const item = body.productList[0];
    item.stock = 105;
    item.stockDetail.unshift({ ...item.stockDetail[0], storageID: 'OTHER', stock: 100 });
  });
  assert.equal((await provider().pull(ref)).items[0].availableQty, 5);
});

for (const code of ['SAN-WC-01', 'san-wc-01', 'SÁN-WC-01']) {
  test('rejects a second product matching weekly plan SKU SAN-WC-01 as ' + code, async t => {
    changeResponse(t, products, ({ productList }) => {
      productList[1].code = code;
      productList[1].stockDetail[0].productID = code;
    });
    await assert.rejects(provider().pull(ref), { status: 502 });
  });
}

for (const [name, path, corrupt] of [
  ['non-exact stock SKU', products, b => { b.productList[0].stockDetail[0].productID = 'san-wc-01'; }],
  ['non-exact order SKU', detail, b => { b.purchaseOrderData.purchaseOrderDetail[0].productId = 'san-wc-01'; }],
  ['wrong company', products, b => { b.productList[1].companyID = 'OTHER'; }],
  ['wrong storage', products, b => { b.productList[1].stockDetail[0].storageID = 'OTHER'; }],
  ['duplicate storage', products, b => b.productList[1].stockDetail.push(b.productList[1].stockDetail[0])],
  ['negative stock', products, b => { b.productList[2].stockDetail[0].stock = -1; }],
  ['missing product', products, b => b.productList.pop()],
  ['incomplete order page', list, b => { b.totalItems = 2; }],
  ['provider failure on HTTP 200', list, b => { b.success = false; }],
  ['wrong order number', detail, b => { b.purchaseOrderData.number = 413; }],
  ['wrong business center', detail, b => { b.purchaseOrderData.businessCenterData.businessCenterId = 'OTHER'; }],
  ['excess receipts', detail, b => { b.purchaseOrderData.purchaseOrderDetail[0].receivedQuantity = 21; }],
  ['unknown product', detail, b => { b.purchaseOrderData.purchaseOrderDetail[0].productId = 'MISSING'; }],
  ['rejected token', '/api/auth', b => { b.access_token = 'bad-token'; }],
]) {
  test('invalidates the entire batch on ' + name, async t => {
    changeResponse(t, path, corrupt);
    await assert.rejects(provider().pull(ref), error => {
      assert.equal(error.status, 502);
      assert.doesNotMatch(JSON.stringify(error), /bad-token|fixture-only|Password|\/api\/auth/);
      return true;
    });
  });
}

test('rejects unsupported cursors and foreign company references', async () => {
  await assert.rejects(provider().pull(ref, 'page2'), { status: 502 });
  await assert.rejects(provider().pull({ ...ref, companyId: 'OTHER' }), { status: 502 });
});

test('an outage during order detail discards received products', async () => {
  await assert.rejects(provider('outage').pull(ref), { status: 503 });
});

test('a timeout returns 503 without exposing the authentication URL', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!options.signal) return Response.json({});
    throw new DOMException(String(url), 'TimeoutError');
  });
  await assert.rejects(provider().pull(ref), error => {
    assert.equal(error.status, 503);
    assert.doesNotMatch(JSON.stringify(error), /fixture-only|Password|\/api\/auth/);
    return true;
  });
});

test('an upstream HTTP timeout is reported as unavailable', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('Request Timeout', { status: 408 }));
  await assert.rejects(provider().pull(ref), { status: 503 });
});

test('an unreadable HTTP 200 response is an invalid batch', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>error</html>'));
  await assert.rejects(provider().pull(ref), { status: 502 });
});

test('the simulator extension replays creation without changing stock and reports conflicts', async () => {
  const reader = provider();
  const before = await reader.pull(ref);
  assert.deepEqual(await reader.putWc('project', wc), wc);
  assert.deepEqual(await reader.putWc('project', wc), wc);
  await assert.rejects(reader.putWc('project', { ...wc, floor: 3 }), { status: 409 });
  assert.deepEqual(await reader.getWcs('project'), [wc]);
  assert.deepEqual(await reader.pull(ref), before);
});

test('a WC returned for the wrong building is not acknowledged', async t => {
  changeResponse(t, '/mock/projects/other/wcs/north/WC-401', b => { b.buildingId = 'south'; });
  await assert.rejects(provider().putWc('other', wc), { status: 502 });
});
