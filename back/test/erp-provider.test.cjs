const test = require('node:test');
const assert = require('node:assert/strict');
const { DefontanaProvider } = require('../api/dist/integrations/erp/defontana');
const { erpBinding, projectErpBinding } = require('../api/dist/integrations/erp/config');

const ref = { companyId: 'ANDES', businessCenterId: 'CORD-01', storageId: 'BOD-CORD' };
const config = { baseUrl: 'https://erp.test', client: 'client', user: 'user', password: 'fixture-only' };
const provider = () => new DefontanaProvider(config);
const products = '/api/sale/GetProducts';
const list = '/api/PurchaseOrder/List';
const detail = '/api/PurchaseOrder/Get';
const product = (code, stock) => ({
  companyID: 'ANDES', code, name: code, unit: 'unidad',
  stockDetail: [{ companyID: 'ANDES', productID: code, storageID: 'BOD-CORD', stock }],
});

// Independent examples of the wire contract, with no runtime dependency on an ERP.
function response(url, options) {
  const path = url.pathname;
  if (path === '/api/auth') {
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      Client: config.client, Company: 'ANDES', User: config.user, Password: config.password,
    });
    return Response.json({ success: true, token_type: 'Bearer', access_token: 'token' });
  }
  if (options.headers.Authorization !== 'Bearer token') return new Response(null, { status: 401 });
  if (path === products) return Response.json({
    totalItems: 3, itemsPerPage: 100, pageNumber: 1,
    productList: [product('SAN-WC-01', 5), product('A', 3), product('B', 0)],
  });
  if (path === list) return Response.json({
    success: true, page: 0, totalItems: 1, itemsPerPage: 100,
    data: [{ number: 412, documentSerie: 'OC', providerName: 'Proveedor', status: 'APROBADO' }],
  });
  if (path === detail) return Response.json({
    success: true, purchaseOrderData: {
      number: Number(url.searchParams.get('Number')), series: 'OC', providerInfo: { name: 'Proveedor' },
      businessCenterData: { businessCenterId: 'CORD-01' },
      purchaseOrderDetail: [{ productId: 'SAN-WC-01', quantity: 20, receivedQuantity: 5 }],
    },
  });
  throw Error('Unexpected provider URL');
}
test.beforeEach(t => t.mock.method(globalThis, 'fetch', response));

test('normal integration requires a scoped binding, authorized role and safe transport', () => {
  const env = {
    NODE_ENV: 'production', ERP_PROVIDER: 'defontana', ERP_BASE_URL: config.baseUrl,
    ERP_CLIENT: config.client, ERP_USER: config.user, ERP_PASSWORD: config.password, ERP_TENANT_ID: 't',
    ERP_PROJECT_ID: 'p', ERP_COMPANY_ID: 'ANDES', ERP_BUSINESS_CENTER_ID: 'CORD-01', ERP_STORAGE_ID: 'BOD-CORD',
  };
  const actor = { tenantId: 't', tenantRole: 'TENANT_ADMIN', tenantSlug: 'andes' };
  const site = { id: 'p', code: 'CORD-01', status: 'ACTIVE' };
  assert.deepEqual(erpBinding(actor, site, env), {
    connection: { ...config, includeUnits: false }, name: 'Defontana', ref,
  });
  assert.ok(erpBinding({ ...actor, tenantRole: 'OPERATIONS_MANAGER' }, site, env));
  assert.equal(projectErpBinding({ ...actor, tenantRole: 'MEMBER' }, site, env).kind, 'connected');
  assert.equal(projectErpBinding(actor, { ...site, id: 'other' }, env).kind, 'local');
  assert.equal(projectErpBinding(actor, site, { ...env, ERP_PASSWORD: '' }).kind, 'invalid');
  assert.equal(projectErpBinding(actor, site, { ...env, ERP_PROJECT_ID: '' }).kind, 'invalid');
  for (const change of [{ tenantId: 'other' }, { tenantRole: 'MEMBER' }]) {
    assert.equal(erpBinding({ ...actor, ...change }, site, env), undefined);
  }
  for (const change of [{ id: 'other' }, { status: 'ARCHIVED' }]) {
    assert.equal(erpBinding(actor, { ...site, ...change }, env), undefined);
  }
  for (const change of [{ ERP_PROVIDER: '' }, { ERP_PASSWORD: '' }, { ERP_PROJECT_ID: '' },
    { ERP_BASE_URL: 'https://name:secret@erp.test' }, { ERP_BASE_URL: 'http://erp.test', ERP_ALLOW_HTTP: 'true' }]) {
    assert.equal(erpBinding(actor, site, { ...env, ...change }), undefined);
  }
  const local = { ...env, ERP_TENANT_ID: '', ERP_PROJECT_ID: '', ERP_TENANT_SLUG: 'andes', ERP_PROJECT_CODE: 'CORD-01' };
  assert.equal(erpBinding(actor, site, local), undefined);
  assert.ok(erpBinding(actor, site, { ...local, NODE_ENV: 'development' }));
});

function changeResponse(t, path, change) {
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const response = await realFetch(url, options);
    if (new URL(url).pathname !== path) return response;
    const body = await response.json();
    change(body, url);
    return Response.json(body);
  });
}

test('handles paginated products, multi-line orders and reserved quantities', async t => {
  changeResponse(t, products, (body, url) => {
    body.pageNumber = Number(url.searchParams.get('pageNumber'));
    body.itemsPerPage = 2;
    body.productList[0].stockDetail[0].totalReservedStock = 2;
    body.productList.push(product('C', 7));
    body.totalItems = 4;
    body.productList = body.productList.slice((body.pageNumber - 1) * 2, body.pageNumber * 2);
  });
  changeResponse(t, list, (body, url) => {
    body.page = Number(url.searchParams.get('Page'));
    body.itemsPerPage = 1;
    body.totalItems = 2;
    body.data[0].number += body.page;
  });
  changeResponse(t, detail, body => {
    body.purchaseOrderData.purchaseOrderDetail.push({ productId: 'C', quantity: 5, receivedQuantity: 5 });
  });
  const batch = await provider().pull(ref);
  assert.deepEqual(batch.items.map(i => i.availableQty), [3, 3, 0, 7]);
  assert.deepEqual(batch.orders.map(o => [o.poNumber, o.sku, o.remainingQty]), [
    ['OC-412', 'SAN-WC-01', 15], ['OC-412', 'C', 0], ['OC-413', 'SAN-WC-01', 15], ['OC-413', 'C', 0],
  ]);
  assert.equal(batch.units, undefined);
});

test('filters out orders assigned to other business centers', async () => {
  assert.deepEqual((await provider().pull({ ...ref, businessCenterId: 'OTHER' })).orders, []);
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
  ['over-reserved stock', products, b => { b.productList[0].stockDetail[0].totalReservedStock = 6; }],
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

test('rejects unsupported cursors', async () => {
  await assert.rejects(provider().pull(ref, 'page2'), { status: 502 });
});

test('an outage during order detail discards received products', async t => {
  t.mock.method(globalThis, 'fetch', (url, options) =>
    url.pathname === detail ? new Response(null, { status: 503 }) : response(url, options));
  await assert.rejects(provider().pull(ref), { status: 503 });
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
