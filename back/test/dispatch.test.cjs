const test = require('node:test');
const assert = require('node:assert/strict');
const { QueueAcceptanceUnknown, WhatsappService } = require('../api/dist/whatsapp/whatsapp.service');
const { ProjectsService } = require('../api/dist/projects/projects.service');
const { openOrder, supplierMessage, previewVersion } = require('../api/dist/projects/dispatch');

function fixture(job) {
  const updates = [], events = [], audit = [];
  const order = { id: 'order', tenantId: 'a', projectId: 'one' };
  const db = {
    purchaseOrder: {
      findUnique: async () => order,
      findMany: async () => [{ dispatchWaJobId: 'dispatch-one' }],
      updateMany: async args => {
        if (updates.at(-1)?.data.dispatchWaStatus === args.data.dispatchWaStatus) return { count: 0 };
        updates.push(args);
        return { count: 1 };
      },
    },
    siteEvent: { upsert: async args => events.push(args.create) },
    $transaction: fn => fn(db),
  };
  const service = new WhatsappService(db);
  service.governance = { appendAuditEntry: async (tx, entry) => { assert.equal(tx, db); audit.push(entry); } };
  service.outboundEvents = { waitUntilReady: async () => {} };
  service.outboundQueue = { getJob: async () => job };
  return { service, updates, events, audit };
}

test('a missing dispatch job after restart cannot be treated as a failed or successful send', async () => {
  const { service, updates } = fixture(null);
  await service.syncDispatch('dispatch-expired');
  assert.deepEqual(updates, [{
    where: { tenantId: 'a', projectId: 'one', id: 'order', dispatchWaJobId: 'dispatch-expired', dispatchWaStatus: 'PENDING' },
    data: { dispatchWaStatus: 'UNKNOWN', dispatchRequested: true },
  }]);
});

test('only confirmed pre-send failures allow another dispatch attempt', async () => {
  for (const [reason, status] of [
    ['El número no está registrado en WhatsApp.', 'FAILED'],
    ['La sesión de WhatsApp cambió.', 'FAILED'],
    ['La sesión de WhatsApp ya no está conectada.', 'FAILED'],
    ['El mensaje salió, pero la sesión de WhatsApp cambió.', 'UNKNOWN'],
    ['WhatsApp no confirmó el envío.', 'UNKNOWN'],
    ['Lost connection', 'UNKNOWN'],
    ['job stalled more than allowable limit', 'UNKNOWN'],
  ]) {
    const { service, updates } = fixture({
      data: { tenantId: 'a', projectId: 'one', requestedByUserId: 'admin' },
      name: 'send-wa', getState: async () => 'failed', failedReason: reason,
    });
    await service.syncDispatch('dispatch-one');
    assert.equal(updates[0].where.dispatchWaJobId, 'dispatch-one');
    assert.equal(updates[0].where.tenantId, 'a');
    assert.equal(updates[0].where.projectId, 'one');
    assert.deepEqual(updates[0].data, { dispatchWaStatus: status, dispatchRequested: status !== 'FAILED' });
  }
});

test('restart restores the original sent message and audit only once, without replaying the send', async () => {
  const job = {
    name: 'send-wa', timestamp: Date.now(), finishedOn: Date.now(),
    data: { tenantId: 'a', projectId: 'one', requestedByUserId: 'admin',
      sessionId: 'qa', to: '56900000000', message: 'Despacho OC' },
    getState: async () => 'active',
  };
  const { service, updates, events, audit } = fixture(job);
  await service.recoverDispatches();
  assert.equal(updates.length, 0);
  job.timestamp -= 16 * 60_000;
  await service.recoverDispatches();
  assert.equal(updates[0].data.dispatchWaStatus, 'UNKNOWN');
  job.getState = async () => 'completed';
  await service.recoverDispatches();
  await service.syncDispatch('dispatch-one');
  assert.equal(updates[1].data.dispatchWaStatus, 'SENT');
  assert.equal(events.length, 1);
  assert.equal(events[0].externalId, 'out_qa_dispatch-one');
  assert.equal(events[0].capturedAt.getTime(), job.finishedOn);
  assert.equal(events[0].extractedJson.to, job.data.to);
  assert.deepEqual(audit.map(e => e.action), ['DISPATCH_WHATSAPP_UNKNOWN', 'DISPATCH_WHATSAPP_SENT']);
});

test('provider evidence for another tenant, project or operation cannot complete an order', async () => {
  const job = { name: 'send-wa', getState: async () => 'completed', data: { tenantId: 'b', projectId: 'one' } };
  const { service, updates, audit, events } = fixture(job);
  await service.syncDispatch('dispatch-one');
  job.data = { tenantId: 'a', projectId: 'two' };
  await service.syncDispatch('dispatch-one');
  job.name = 'send-wa-echo';
  job.data.projectId = 'one';
  await service.syncDispatch('dispatch-one');
  assert.deepEqual([updates, audit, events], [[], [], []]);
});

const order = {
  id: 'qa', tenantId: 'a', projectId: 'one', poNumber: 'OC-99', resourceId: 'item',
  project: { name: 'QA Project' }, resource: { name: 'Caja', unit: 'unidad' },
  supplierName: 'Distribuidora Ágil S.A.', remainingQty: 1, status: 'OPEN',
};
const supplier = { id: 'supplier', name: 'QA', projectId: 'one', company: 'Distribuidora agil', phone: '+56900000000' };
const contactDb = rows => ({ externalContact: { findMany: async () => rows } });

test('supplier matching honors local precedence and never substitutes conflicting ERP or company forms', async () => {
  for (const company of ['Distribuidora Agil SpA', 'Distribuidora', 'Distribuidora Agil Ltda.']) {
    assert.ok((await supplierMessage(contactDb([{ ...supplier, company }]), order)).reason);
  }
  assert.ok((await supplierMessage(contactDb([{ ...supplier, erpSupplierMatch: 'Empresa distinta' }]), order)).reason);
  assert.ok((await supplierMessage(contactDb([{ ...supplier, phone: null }]), order)).reason);
  assert.ok((await supplierMessage(contactDb([supplier, supplier]), order)).reason);
  const global = { ...supplier, id: 'global', projectId: null };
  const { recipient } = await supplierMessage(contactDb([global, supplier]), order);
  assert.equal(recipient.contactId, supplier.id);
  assert.equal(recipient.phone, '56900000000');
  assert.match(recipient.message, /1 unidad de Caja/);
});

test('new worker sessions, supplier edits and prior attempts invalidate confirmations, heartbeats do not', async () => {
  const { recipient } = await supplierMessage(contactDb([supplier]), order);
  const channel = { transportMode: 'real', sessionId: 'A' };
  const original = previewVersion(order, recipient, channel);
  assert.equal(previewVersion(order, recipient, { ...channel, updatedAt: 'later' }), original);
  assert.notEqual(previewVersion(order, recipient, { ...channel, sessionId: 'B' }), original);
  assert.notEqual(previewVersion(order, recipient, { ...channel, transportMode: 'sim' }), original);
  assert.notEqual(previewVersion({ ...order, dispatchWaJobId: 'failed' }, recipient, channel), original);
  assert.notEqual(previewVersion({ ...order, supplierName: 'Otro' }, recipient, channel), original);
});

test('claimed or invalid balances never reopen even if the legacy flag is false', async () => {
  for (const change of [{ remainingQty: NaN }, { remainingQty: 0 }, { status: 'CLOSED' },
    { dispatchRequested: true }, ...['SENT','PENDING','UNKNOWN'].map(dispatchWaStatus => ({ dispatchWaStatus }))]) {
    const db = { purchaseOrder: { findFirst: async () => ({ ...order, ...change }) } };
    await assert.rejects(openOrder(db, 'a', 'one', 'qa'), { status: 409 });
  }
});

test('loss of the queue response holds the order for reconciliation and a repeated request cannot enqueue again', async () => {
  const stored = { ...order, dispatchRequested: false };
  const db = {
    ...contactDb([supplier]),
    $transaction: fn => fn(db),
    $queryRaw: async () => [{ id: order.id }],
    purchaseOrder: {
      findFirst: async () => ({ ...stored }),
      updateMany: async ({ data }) => { Object.assign(stored, data); return { count: 1 }; },
    },
  };
  const attempts = [], actions = [];
  const service = new ProjectsService(db, {
    getTransportMode: () => 'real',
    getDispatchTransport: async () => ({ transportMode: 'real', sessionId: 'qa' }),
    sendMessage: async (_ctx, _payload, options) => {
      attempts.push(options);
      throw new QueueAcceptanceUnknown('reply lost');
    },
  }, { appendAuditEntry: async (_tx, entry) => actions.push(entry.action) });
  const ctx = { tenantId: order.tenantId, userId: 'admin' };
  const { recipient: { name, ...whatsapp } } = await service.dispatchPreview(ctx, order.projectId, order.id);
  const confirm = () => service.requestDispatch(ctx, order.projectId, order.id,
    { expectedRemainingQty: order.remainingQty, whatsapp });
  assert.deepEqual(await confirm(), { ok: false, status: 'UNKNOWN' });
  assert.equal(stored.dispatchWaStatus, 'UNKNOWN');
  assert.equal(stored.dispatchRequested, true);
  await assert.rejects(confirm(), { status: 409 });
  assert.deepEqual(attempts, [{ dispatchJobId: stored.dispatchWaJobId, dispatchSessionId: 'qa' }]);
  assert.deepEqual(actions, ['DISPATCH_REQUESTED', 'DISPATCH_WHATSAPP_UNKNOWN']);
});

test('the final session check blocks a worker swap between claiming and enqueueing', async () => {
  const service = new WhatsappService({ project: { findFirst: async () => ({ id: order.projectId }) } });
  const ctx = { tenantSlug: service.config.tenantSlug, tenantId: order.tenantId, tenantRole: 'TENANT_ADMIN' };
  service.setTransportMode(ctx.tenantId, 'real');
  service.readStatus = async () => ({ status: 'CONNECTED', sessionId: 'replacement' });
  await assert.rejects(service.sendMessage(ctx, {
    projectId: order.projectId, to: supplier.phone, message: 'QA', transportMode: 'real',
  }, { dispatchJobId: 'dispatch-id', dispatchSessionId: 'original' }), { status: 409 });
});
