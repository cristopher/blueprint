const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('@destraba/database');
const { projectContext } = require('../api/dist/auth/project.guard');
const { demoEnabled } = require('../api/dist/auth/demo-session');

const principal = { tenantId: 'andes', userId: 'jefe', rolesVersion: 5,
  tenantRole: 'MEMBER', projectRoles: [{ projectId: 'norte', role: 'SITE_ADMIN' }, { projectId: 'sur', role: 'AUDITOR_ITO' }] };

test('context is immutable and checks only roles on the selected project', () => {
  const ctx = projectContext(principal, 'norte', 'plan.publish');
  assert.equal(ctx.actorId, 'jefe');
  assert.ok(Object.isFrozen(ctx) && Object.isFrozen(ctx.permissions));
  assert.throws(() => projectContext(principal, 'sur', 'plan.publish'), { status: 403 });
  assert.throws(() => projectContext(principal, 'puerto', 'plan.read'), { status: 404 });
  assert.throws(() => projectContext(principal, 'norte', 'other'), { status: 403 });
  for (const tenantRole of ['OPERATIONS_MANAGER','TENANT_ADMIN']) {
    const portfolio = { ...principal, tenantRole, projectRoles: [] };
    assert.ok(projectContext(portfolio, 'sur', 'plan.read'));
    assert.throws(() => projectContext(portfolio, 'sur', 'plan.publish'), { status: 403 });
  }
});

test('project scope does not leak between concurrent async operations or outside them', async () => {
  assert.throws(() => db.currentProject(), /contexto/i);
  await Promise.all(['norte','sur'].map(id => {
    const ctx = projectContext(principal, id, 'plan.read');
    return db.inProject(ctx, async () => {
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(db.currentProject().projectId, id);
    });
  }));
  assert.throws(() => db.currentProject(), /contexto/i);
});

test('demo mode requires an explicit flag and a demo or test environment', () => {
  assert.equal(demoEnabled({}), false);
  assert.equal(demoEnabled({NODE_ENV:'demo'}), false);
  for (const NODE_ENV of ['demo', 'test']) assert.equal(demoEnabled({NODE_ENV, AUTO_SEED_DEMO:'true'}), true);
  for (const NODE_ENV of [undefined, 'production', 'development']) {
    assert.throws(() => demoEnabled({NODE_ENV, AUTO_SEED_DEMO:'true'}), /demo/i);
  }
});

test('a seeded identity cannot log in, renew, or reuse a JWT outside demo mode', async t => {
  const { AuthService } = require('../api/dist/auth/auth.service');
  const { JwtAuthGuard } = require('../api/dist/common/guards/jwt-auth.guard');
  const previous = process.env.AUTO_SEED_DEMO;
  t.after(() => {
    if (previous === undefined) delete process.env.AUTO_SEED_DEMO;
    else process.env.AUTO_SEED_DEMO = previous;
  });
  process.env.AUTO_SEED_DEMO = 'false';
  const user = { isActive: true, isDemo: true, tenant: { status: 'ACTIVE' },
    membership: { role: 'TENANT_ADMIN', rolesVersion: 1 }, projectRoles: [] };
  const store = {
    user: { findUnique: async () => user, findFirst: async () => user },
    refreshToken: { findUnique: async () => ({ user, expiresAt: new Date(Date.now() + 60000) }) },
  };
  const service = new AuthService(store, {});
  await assert.rejects(service.login({email:'admin@andes.cl', password:'Destraba2026!'}), { status:401 });
  await assert.rejects(service.refresh('previous-session'), { status:401 });
  const guard = new JwtAuthGuard({ verifyAsync: async () => ({ sub:'seed', tenantId:'andes' }) }, store);
  await assert.rejects(guard.canActivate({
    switchToHttp: () => ({ getRequest: () => ({ headers: { authorization:'Bearer old' } }) }),
  }), { status:401 });
});

test('the live event stream rechecks project access per event, including after revocation', async () => {
  const { EventsController } = require('../api/dist/governance/events.controller');
  const { RealtimeEventsService } = require('../api/dist/governance/realtime-events.service');
  const events = new RealtimeEventsService();
  let roles = [{ projectId: 'north', role: 'AUDITOR_ITO' }];
  const controller = new EventsController(events, {
    verifyAsync: async () => ({ sub: 'a', tenantId: 't', exp: Date.now() / 1000 + 60 }),
  }, { user: { findFirst: async () => ({
    isDemo: false, membership: { role: 'MEMBER' }, projectRoles: roles,
  }) } });
  const seen = [];
  const subscription = (await controller.stream('session')).subscribe(({ data }) => seen.push(data.projectId));
  try {
    const alert = projectId => events.emit({ type: 'hse_alert', projectId, tenantId: 't', title:'QA', detail:'QA' });
    alert('south');
    const north = alert('north');
    await new Promise(resolve => setImmediate(resolve));
    const viewer = { tenantRole: 'MEMBER', tenantId: 't', projectRoles: roles };
    assert.deepEqual(controller.recentHse(viewer).map(e => e.id), [north.id]);
    assert.throws(() => controller.dismissHse(viewer, north.id), { status: 403 });
    roles = [];
    alert('north');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(seen, ['north']);
  } finally {
    subscription.unsubscribe();
  }
});
