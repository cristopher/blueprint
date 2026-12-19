// Disposable QA stack only: docker compose -f qa/compose.yaml exec -T api node --input-type=module < qa/dispatch.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { PrismaClient } from '@destraba/database';

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.WA_CLIENT_ID, 'isolated-qa');
assert.equal(process.env.OPENAI_BASE_URL, 'http://model:3900/v1');
const db = new PrismaClient();
const require = createRequire(import.meta.url);
const { Queue } = require('bullmq');
const { getWaConfig, WA_QUEUES } = require('@destraba/shared');
async function request(token, path, body, method = body ? 'PATCH' : 'GET', expected = 200) {
  const response = await fetch('http://localhost:3000/api/v1/' + path, {
    method, signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  if (expected) assert.equal(response.status, expected, path + ' ' + JSON.stringify(data.message));
  return expected ? data : response.status;
}
const login = async email => (await request(null, 'auth/login', { email, password: 'Destraba2026!' }, 'POST', 201)).accessToken;
async function until(read, done) {
  for (let i = 0; i < 50; i++) {
    const value = await read();
    if (done(value)) return value;
    await sleep(200);
  }
  assert.fail('Timed out waiting for the fake WhatsApp worker');
}

try {
  const admin = await login('admin@andes.cl');
  const state = await request(admin, 'whatsapp/status');
  assert.equal(state.info?.pushname, 'QA Test');
  const project = (await request(admin, 'projects')).find(p => p.code === 'CORD-01');
  const scope = { tenantId: project.tenantId, projectId: project.id };
  const sku = project.stocks.find(s => s.resource.sku === 'SAN-WC-01');
  const poNumber = 'QA-' + randomUUID().slice(0, 8);
  const order = await db.purchaseOrder.create({ data: {
    ...scope, poNumber, supplierName: poNumber + ' Ltda.', resourceId: sku.resource.id, orderedQty: 7, remainingQty: 7,
  } });
  const root = 'projects/' + project.id + '/purchase-orders/' + order.id + '/dispatch-';
  const preview = () => request(admin, root + 'preview');
  const send = (whatsapp, expected = 200) => request(admin, root + 'request',
    { expectedRemainingQty: 7, whatsapp }, 'PATCH', expected);
  const read = () => db.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } });
  const confirmation = async () => {
    const { recipient: { name, ...whatsapp } } = await preview();
    assert.equal(name, 'Proveedor QA');
    assert.ok(whatsapp.message.includes(poNumber) && whatsapp.message.includes('7 unidades'));
    return whatsapp;
  };

  await request(await login('jefe@andes.cl'), root + 'preview', undefined, 'GET', 403);
  await request(await login('admin@litoral.cl'), root + 'preview', undefined, 'GET', 404);
  assert.ok((await preview()).reason);
  const data = { ...scope, name: 'Proveedor QA', company: poNumber, phone: '+56900000001' };
  const supplier = await db.externalContact.create({ data });
  const duplicate = await db.externalContact.create({ data });
  assert.match((await preview()).reason, /varios/);
  await db.externalContact.update({ where: { id: duplicate.id }, data: { isActive: false } });
  const original = await confirmation();
  assert.deepEqual(await confirmation(), original, 'a second preview must not invalidate the first');
  await send({ ...original, previewVersion: '0'.repeat(64) }, 409);
  await send({ ...original, contactId: duplicate.id }, 409);
  await send({ ...original, phone: '56900000000' }, 409);
  await send({ ...original, message: 'Mensaje distinto' }, 409);
  assert.equal((await read()).dispatchRequested, false);
  console.log('PASS permissions, missing/ambiguous supplier, changed recipient and message');

  await request(admin, 'whatsapp/mode', { mode: 'sim' }, 'POST', 201);
  try {
    await send(original, 409);
    assert.equal((await read()).dispatchWaStatus, null, 'an outdated mode cannot mark an order failed');
    assert.equal(await db.auditLog.count({ where: {
      ...scope, action: 'DISPATCH_REQUESTED', payloadJson: { path: ['orderId'], equals: order.id },
    } }), 0);
    assert.equal((await send(await confirmation())).status, 'SIMULATED');
    assert.equal((await read()).dispatchRequested, false);
  } finally {
    await request(admin, 'whatsapp/mode', { mode: 'real' }, 'POST', 201);
  }
  console.log('PASS mode change and simulation leave the order open');

  assert.equal((await send(original)).status, 'PENDING');
  const failed = await until(read, o => o.dispatchWaStatus === 'FAILED');
  assert.equal(failed.dispatchRequested, false);
  await send(original, 409);
  assert.equal((await read()).dispatchWaJobId, failed.dispatchWaJobId, 'stale confirmation reused after failure');
  assert.notEqual((await confirmation()).previewVersion, original.previewVersion);
  await db.externalContact.update({ where: { id: supplier.id }, data: { phone: '+56933330001' } });
  await send(original, 409);
  const confirmed = await confirmation();
  const results = await Promise.all([send(confirmed, 0), send(confirmed, 0)]);
  assert.deepEqual(results.sort(), [200, 409]);
  const sent = await until(read, o => o.dispatchWaStatus === 'SENT');
  assert.ok(sent.dispatchRequested && sent.remainingQty === 7 && sent.dispatchedQty === 0);
  const events = await until(() => db.siteEvent.findMany({
    where: { ...scope, rawText: confirmed.message, externalId: { startsWith: 'out_' } },
  }), rows => rows.length > 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].extractedJson.to, confirmed.phone);
  const audit = await db.auditLog.findMany({
    where: { ...scope, payloadJson: { path: ['orderId'], equals: order.id } }, orderBy: { createdAt: 'asc' },
  });
  assert.deepEqual(audit.map(a => a.action), [
    'DISPATCH_REQUESTED', 'DISPATCH_WHATSAPP_FAILED', 'DISPATCH_REQUESTED', 'DISPATCH_WHATSAPP_SENT',
  ]);
  assert.ok(audit.every(a => a.entryHash && a.prevHash));
  console.log('PASS failed send, explicit retry, concurrent confirmation, single outbound message and unchanged balance');

  // Exercise a real failed BullMQ job whose provider result is ambiguous. The fake
  // worker returns a negative acknowledgement for this exact fixture text.
  const { prefix, redisUrl, statusKey } = getWaConfig();
  const queue = new Queue(WA_QUEUES.OUTBOUND, { prefix, connection: { url: redisUrl } });
  try {
    const session = JSON.parse(await (await queue.client).get(statusKey));
    assert.equal(session.info?.pushname, 'QA Test');
    const jobId = 'dispatch-' + randomUUID();
    const pending = await db.purchaseOrder.create({ data: {
      ...scope, poNumber: poNumber + '-ACK', supplierName: order.supplierName, resourceId: order.resourceId,
      orderedQty: 7, remainingQty: 7, dispatchRequested: true, dispatchWaJobId: jobId, dispatchWaStatus: 'PENDING',
    } });
    const job = await queue.add('send-wa', {
      ...scope, requestedByUserId: audit[0].actorUserId, to: confirmed.phone,
      message: 'negative', sessionId: session.sessionId,
    }, { jobId });
    const unknown = await until(() => db.purchaseOrder.findUniqueOrThrow({ where: { id: pending.id } }),
      row => row.dispatchWaStatus === 'UNKNOWN');
    assert.equal(await job.getState(), 'failed');
    assert.equal(unknown.dispatchRequested, true);
    await request(admin, root.replace(order.id, pending.id) + 'request', { expectedRemainingQty: 7 }, 'PATCH', 409);
    assert.equal(await db.siteEvent.count({ where: { ...scope, externalId: 'out_' + session.sessionId + '_' + jobId } }), 0);
    console.log('PASS unconfirmed provider receipt stays claimed, with no false sent message or repeat dispatch');
  } finally {
    await queue.close();
  }
} finally {
  await db.$disconnect();
}
