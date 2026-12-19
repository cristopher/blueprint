const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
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
  const put = (resource, body) => fetch(url + '/console/' + resource, {
    method: 'PUT', headers: { 'X-ERP-Console': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { url, auth, reader, put, server };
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
