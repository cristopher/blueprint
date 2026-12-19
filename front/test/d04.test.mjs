import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';

const output = await build({
  logLevel: 'silent',
  build: { ssr: 'src/planning/client.ts', write: false },
  ssr: { noExternal: ['zod'] },
});
const { LocalClient, defaultOption } = await import(
  'data:text/javascript,' + encodeURIComponent(output.output[0].code)
);

const projects = [{ id: '2', code: 'PON-02', name: 'Poniente' }, { id: '1', code: 'CORD-01', name: 'Cordillera' }];
function client(role = 'SITE_ADMIN', tenantRole = 'TENANT_ADMIN', slug = 'andes') {
  return new LocalClient({ tenant: { slug }, tenantRole, projectRoles: [{ projectId: '1', role }] }, projects);
}

test('portfolio ranks exposure above missing plans, keeps unknown budgets and scopes citations', () => {
  const demo = client();
  const [north, south] = demo.portfolio();
  assert.equal(north.name, 'Torre Norte');
  assert.equal(north.scenario.totalClp, '3600000');
  assert.equal(north.accounts.length, 7);
  assert.equal(north.accounts[0].balance, '2000000');
  assert.equal(north.accounts[1].balance, null);
  assert.equal(south.scenario, null);
  assert.equal(demo.ask('norte', '¿Qué obra está en riesgo?').source, 'R-016');
  const other = client('SITE_ADMIN', 'TENANT_ADMIN', 'litoral');
  assert.equal(other.project('norte'), undefined);
  assert.throws(() => other.ask('norte', 'riesgo'));
  assert.equal(other.portfolio().some(p => p.scenario), false);
});

test('switching B to C consumes float without moving delivery or altering the published plan', () => {
  const demo = client();
  const steel = demo.simulate('norte', defaultOption);
  assert.equal(steel.forecast.lastWorkDay, '2026-12-21');
  assert.equal(steel.projectedBenefitClp, '2000000');
  const paint = demo.simulate('norte', { ...defaultOption, wbs: 'C' });
  assert.equal(paint.withoutAction.delayDays, 0);
  assert.equal(paint.projectedBenefitClp, '-400000');
  assert.equal(demo.project('norte').scenario.current.lastWorkDay, '2026-12-20');
  assert.throws(() => demo.simulate('sur', defaultOption));
  assert.throws(() => demo.simulate('norte', { ...defaultOption, recoverDays: 4 }));
});

test('a project role is required to decide and a rejected option creates no task', () => {
  for (const role of ['AUDITOR_ITO', 'SITE_CHIEF', 'WAREHOUSE_KEEPER']) {
    const demo = client(role);
    assert.throws(() => demo.resolve('norte', defaultOption, 'APPROVED'));
  }
  const demo = client();
  demo.resolve('norte', defaultOption, 'REJECTED');
  assert.equal(demo.project('norte').task, null);
  assert.equal(demo.project('norte').scenario.current.lastWorkDay, '2026-12-20');
  assert.throws(() => demo.resolve('norte', defaultOption, 'APPROVED'));
});

test('approval freezes the chosen cost, changes the current plan once and links the purchasing task', () => {
  const demo = client();
  demo.resolve('norte', { ...defaultOption, costClp: '325000', recoverDays: 1 }, 'APPROVED');
  const project = demo.project('norte');
  assert.equal(project.scenario.baseline.lastWorkDay, '2026-12-20');
  assert.equal(project.scenario.current.lastWorkDay, '2026-12-22');
  assert.equal(project.scenario.totalClp, '2725000');
  assert.equal(project.task.status, 'OPEN');
  assert.equal(project.task.owner, 'Adquisiciones');
  assert.throws(() => demo.resolve('norte', defaultOption, 'APPROVED'));
  demo.reset();
  assert.equal(demo.project('norte').task, null);
});

test('site chief can review the report in their project and the portfolio reflects the correction', () => {
  const demo = client('SITE_CHIEF', 'MEMBER');
  assert.equal(demo.portfolio().length, 1);
  demo.review('norte', 'C');
  assert.equal(demo.project('norte').scenario.totalClp, '0');
  assert.equal(demo.ask('norte', '¿Por qué?').source, 'R-017');
  assert.throws(() => client('AUDITOR_ITO', 'MEMBER').review('norte', 'C'));
});
