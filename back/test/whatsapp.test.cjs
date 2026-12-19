const { test } = require('node:test');
const assert = require('node:assert/strict');
const { WhatsappService } = require('../api/dist/whatsapp/whatsapp.service');
const { WhatsappController } = require('../api/dist/whatsapp/whatsapp.controller');

process.env.WA_DEFAULT_TENANT_SLUG = 'andes';
const admin = { tenantSlug: 'andes', tenantId: 'a', tenantRole: 'TENANT_ADMIN', userId: 'u', projectRoles: [] };
const other = { ...admin, tenantSlug: 'litoral', tenantId: 'b' };
const member = { ...admin, tenantRole: 'MEMBER' };
const valid = { to: '+56 9 1234-5678', message: ' aviso ' };
const connected = { status: 'CONNECTED', sessionId: 'current', info: null, qrDataUrl: null };

function setup(snapshot = connected) {
  const jobs = [];
  const saved = [];
  const service = new WhatsappService({
    project: { findFirst: async () => null },
    tenant: { findUnique: async () => ({ id: 'a', status: 'ACTIVE' }) },
    user: {
      findFirst: async ({ where }) => {
        if (!where.tenantId) return { tenantId: 'b', fullName: 'Otro' };
        if (where.tenantId === 'a' && where.isActive && where.phone.in?.includes('+56911110001')) {
          return { tenantId: 'a', fullName: 'Carlos' };
        }
        return null;
      },
    },
    auditLog: { create: async () => {} },
    siteEvent: { upsert: async ({ create }) => saved.push(create) },
  });
  service.redis = {
    get: async () => snapshot && JSON.stringify({ ...snapshot, updatedAt: new Date().toISOString() }),
  };
  service.outboundQueue = { add: async (_name, data) => { jobs.push(data); return { id: '1' }; } };
  return { service, controller: new WhatsappController(service), jobs, saved };
}

test('only the owner administrator can retrieve the pairing QR', async () => {
  const { controller } = setup({ status: 'QR_READY', qrDataUrl: 'data:image/png;base64,AA==', info: null });
  assert.equal((await controller.status(other)).status, 'NOT_CONFIGURED');
  assert.equal((await controller.status(other)).qrDataUrl, null);
  assert.equal((await controller.status(member)).qrDataUrl, null);
  assert.equal((await controller.status(admin)).qrDataUrl, 'data:image/png;base64,AA==');
});

test('sending through a different company or as a member is forbidden', async () => {
  const { service, jobs } = setup();
  for (const user of [other, member]) await assert.rejects(service.sendMessage(user, valid), { status: 403 });
  assert.equal(jobs.length, 0);
});

test('no outbound job without a live session', async () => {
  for (const state of [null, { status: 'QR_READY', qrDataUrl: 'QR', info: null }]) {
    const { service, jobs } = setup(state);
    await assert.rejects(service.sendMessage(admin, valid), { status: 503 });
    assert.equal(jobs.length, 0);
  }
});

test('rejects invalid destinations, blank text and unrelated projects before enqueue', async () => {
  const { service, jobs } = setup();
  for (const change of [
    { to: 'abcdef' }, { to: 'status@broadcast' }, { to: '56912345678@g.us' },
    { to: '+00000000' }, { message: '   ' }, { projectId: 'foreign' },
  ]) {
    await assert.rejects(service.sendMessage(admin, { ...valid, ...change }), { status: 400 });
  }
  assert.equal(jobs.length, 0);
});

test('binds a normalized send to the session that was ready at enqueue time', async () => {
  const { service, jobs } = setup();
  assert.deepEqual(await service.sendMessage(admin, valid), { queued: true, jobId: '1' });
  assert.equal(jobs[0].to, '56912345678');
  assert.equal(jobs[0].message, 'aviso');
  assert.equal(jobs[0].sessionId, 'current');
});

const incoming = {
  externalId: 'wa-123', from: '56922220001@c.us', chatName: 'Contacto', isGroup: false,
  body: 'hola', timestampIso: '2026-12-01T10:00:00Z',
};

test('a direct message never changes tenant based on another company’s phone', async () => {
  const { service, saved } = setup();
  await service.handleInbound(incoming);
  assert.equal(saved[0].tenantId, 'a');
  assert.equal(saved[0].senderName, 'Contacto');
});

test('a group message is attributed to the participant while retaining the group name', async () => {
  const { service, saved } = setup();
  await service.handleInbound({ ...incoming, from: '123@g.us', chatName: 'Obra', isGroup: true, author: '56911110001@c.us' });
  assert.equal(saved[0].senderRef, '56911110001@c.us');
  assert.equal(saved[0].senderName, 'Carlos');
  assert.equal(saved[0].extractedJson.chatName, 'Obra');
});

test('an unresolved WhatsApp LID is never treated as a phone number', async () => {
  const { service, saved } = setup();
  await service.handleInbound({ ...incoming, from: '56911110001@lid' });
  assert.equal(saved[0].senderName, 'Contacto');
});

test('send result is private to the requesting account and user and hides provider details', async () => {
  const { service } = setup();
  const job = { data: { tenantId: 'a', requestedByUserId: 'u' }, getState: async () => 'failed', failedReason: 'private details' };
  service.outboundQueue.getJob = async () => job;
  assert.deepEqual(await service.getSendStatus(admin, '1'), { status: 'FAILED' });
  await assert.rejects(service.getSendStatus({ ...admin, userId: 'someone' }, '1'), { status: 404 });
  await assert.rejects(service.getSendStatus(other, '1'), { status: 403 });
});

test('a logging failure after enqueue does not invite a duplicate send', async () => {
  const { service, jobs } = setup();
  service.logger.error = () => {};
  service.prisma.auditLog.create = async () => { throw Error('database offline'); };
  assert.equal((await service.sendMessage(admin, valid)).queued, true);
  assert.equal(jobs.length, 1);
});

test('members see only messages from their assigned projects', async () => {
  const { service } = setup();
  service.prisma.siteEvent.findMany = async ({ where }) => where;
  const filter = await service.listMessages({ ...member, projectRoles: [{ projectId: 'one' }] });
  assert.equal(filter.tenantId, 'a');
  assert.deepEqual(filter.projectId, { in: ['one'] });
});

test('an inbound project code is resolved only inside the account owner', async () => {
  const { service, saved } = setup();
  service.prisma.project.findFirst = async ({ where }) =>
    where.tenantId === 'a' && where.code === 'CORD-01' ? { id: 'one' } : null;
  await service.handleInbound({ ...incoming, projectCode: 'CORD-01' });
  assert.equal(saved[0].projectId, 'one');
  await assert.rejects(service.handleInbound({ ...incoming, projectCode: 'unknown' }));
  assert.equal(saved.length, 1);
});
