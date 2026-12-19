const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createErpMock } = require('../../qa/erp-mock.cjs');

const credentials = { Client: 'destraba-demo', Company: 'ANDES', User: 'simulator', Password: 'fixture-only' };
const products = '/api/sale/GetProducts';
const orders = '/api/PurchaseOrder/List';
const detail = '/api/PurchaseOrder/Get?Number=412';
const wcs = '/mock/projects/cordillera/wcs';

async function start(t) {
  const server = createErpMock().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const auth = values => fetch(url + '/api/auth?' + new URLSearchParams(values));
  const token = await (await auth(credentials)).json();
  assert.equal(token.token_type, 'Bearer');
  assert.ok(token.access_token);
  const headers = { Authorization: 'Bearer ' + token.access_token };
  const get = (path, scenario = 'partial') => fetch(url + path, { headers: { ...headers, 'X-Mock-Scenario': scenario } });
  const put = (path, body) => fetch(url + path, {
    method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body,
  });
  return { url, auth, get, put };
}

test('ERP requires all four demo credentials and a bearer token, including for WC creation', async t => {
  const { url, auth } = await start(t);
  for (const key of Object.keys(credentials)) {
    assert.equal((await auth({ ...credentials, [key]: 'wrong' })).status, 401);
  }
  for (const path of [products, orders, detail, wcs]) {
    assert.equal((await fetch(url + path)).status, 401);
  }
  assert.equal((await fetch(url + wcs + '/north/WC-401', { method: 'PUT' })).status, 401);
});

test('ERP stock and received quantity follow each request, independent of other scenarios', async t => {
  const { get, put } = await start(t);
  for (const [scenario, qty] of [['partial', 5], ['complete', 20], ['partial', 5]]) {
    const { productList } = await (await get(products, scenario)).json();
    const wc = productList.find(product => product.code === 'SAN-WC-01');
    assert.equal(wc.stockDetail.find(s => s.storageID === 'BOD-CORD').stock, qty);
    const { purchaseOrderData } = await (await get(detail, scenario)).json();
    assert.equal(purchaseOrderData.purchaseOrderDetail[0].receivedQuantity, qty);
  }
  assert.equal((await get(products, 'unknown')).status, 400);
  for (const path of [products, orders, detail]) assert.equal((await put(path, '{}')).status, 405);
});

test('outage only interrupts order detail', async t => {
  const { get } = await start(t);
  assert.equal((await get(products, 'outage')).status, 200);
  assert.equal((await get(orders, 'outage')).status, 200);
  assert.equal((await get(detail, 'outage')).status, 503);
  assert.equal((await get(detail)).status, 200);
});

test('WC creation replays per project and building and rejects a floor change', async t => {
  const { get, put } = await start(t);
  const path = wcs + '/north/WC-401';
  const wc = { buildingId: 'north', floor: 4, code: 'WC-401', sku: 'SAN-WC-01' };
  for (const res of await Promise.all([put(path, '{"floor":4}'), put(path, '{"floor":4}')])) {
    assert.deepEqual(await res.json(), wc);
  }
  assert.equal((await put(path, '{"floor":5}')).status, 409);
  assert.deepEqual(await (await get(wcs)).json(), { wcs: [wc] });
  assert.deepEqual(await (await get('/mock/projects/other/wcs')).json(), { wcs: [] });
  assert.ok((await put(wcs + '/south/WC-401', '{"floor":5}')).ok);
  assert.equal((await (await get(wcs)).json()).wcs.length, 2);
  const restarted = await start(t);
  assert.deepEqual(await (await restarted.get(wcs)).json(), { wcs: [] });
});

test('invalid WC codes and floors cannot create records', async t => {
  const { get, put } = await start(t);
  for (const code of ['wc-1', 'WC-', 'WC-1234567', 'XX-4']) {
    assert.equal((await put(wcs + '/north/' + code, '{"floor":4}')).status, 400);
  }
  for (const body of ['{', '{}', '{"floor":0}', '{"floor":121}', '{"floor":2.1}', '{"floor":"2"}', '{"floor":4,"sku":"other"}']) {
    assert.equal((await put(wcs + '/north/WC-1', body)).status, 400);
  }
  assert.deepEqual(await (await get(wcs)).json(), { wcs: [] });
});
