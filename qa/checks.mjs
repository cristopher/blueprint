import { setTimeout as sleep } from 'node:timers/promises';

const base = 'http://web/api/v1/',
  pass = 'Destraba2026!',
  report = [];
function check(name, ok, actual = '') {
  report.push({ name, ok: !!ok, actual });
  if (!ok) console.log('FAIL', name, actual);
}
async function req(path, session, body, method = body ? 'POST' : 'GET') {
  const r = await fetch(base + path, {
    signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { Authorization: 'Bearer ' + session.accessToken } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    method,
  });
  return { s: r.status, data: await r.json(), cache: r.headers.get('cache-control') };
}
const post = (name, path, u, body, code, method) =>
  req(path, u, body, method).then((r) => {
    check(name, [code].flat().includes(r.s), r.s);
    return r.data;
  });
const login = (email, password = pass) =>
  post('Login ' + email, 'auth/login', null, { email, password }, 201);
const get = (p, u) => req(p, u).then((x) => x.data);
const patch = (name, path, u, body, code = 200) => post(name, path, u, body, code, 'PATCH');
// No host ports, external providers, shared data, or production credentials.
async function until(read, ready, timeout = 15000) {
  const end = Date.now() + timeout;
  do {
    const value = await read();
    if (ready(value)) return value;
    await sleep(250);
  } while (Date.now() < end);
  throw Error('Timed out waiting for QA fixture');
}
await until(
  () => get('health').catch(() => null),
  (result) => result?.status === 'ok',
  60000,
);
async function fixture(path, user, body, method = 'POST') {
  const { s, data } = await req(path, user, body, method);
  if (s !== 201 && s !== 200) throw Error('Fixture failed ' + path + ' ' + s);
  return data;
}
// Recreate the records added in the browser walkthrough.
const seedAdmin = await fixture('auth/login', null, { email: 'admin@andes.cl', password: pass });
const fakeStatus = await until(
  () => get('whatsapp/status', seedAdmin),
  (result) => result?.status === 'CONNECTED',
);
if (fakeStatus.info?.pushname !== 'QA Test') throw Error('Expected isolated provider');
await until(
  () => get('whatsapp/messages', seedAdmin),
  (rows) => rows?.length >= 2,
);
await fixture('auth/register-tenant', null, {
  companySlug: 'nueva-qa',
  companyName: 'Empresa Nueva QA',
  fullName: 'QA Test',
  initialProjectName: 'QA Inicial',
  email: 'nuevo@example.test',
  password: 'QA-Demo-2026!',
});
const first = await fixture('projects', seedAdmin, { code: 'ui-qa', name: 'QA Valle' });
await fixture('projects/' + first.id + '/buildings', seedAdmin, {
  code: 'torre',
  name: 'Torre QA',
  floors: 11,
});
await fixture(
  'projects/' + first.id + '/working-hours',
  seedAdmin,
  { start: '07:20', end: '16:40' },
  'PATCH',
);
const manager = await fixture('users', seedAdmin, {
  fullName: 'QA Usuaria',
  email: 'qa.ui@example.test',
  password: 'QA-Acceso-2026',
  projectAssignments: [{ projectId: first.id, role: 'FIELD_CHIEF' }],
});
await fixture('users/' + manager.id + '/roles', seedAdmin, { tenantRole: 'OPERATIONS_MANAGER' }, 'PATCH');
check('Health endpoint', (await get('health')).status === 'ok');
for (const p of [
  'projects',
  'users',
  'auth/me',
  'whatsapp/status',
  'whatsapp/messages',
  'whatsapp/send/1',
  'ai/status',
])
  await post('Authentication required for ' + p, p, null, null, 401);
await post(
  'Reject incorrect password',
  'auth/login',
  null,
  { email: 'admin@andes.cl', password: 'NoLogin!' },
  401,
);
const a = await login('admin@andes.cl'),
  m = await login('jefe@andes.cl'),
  b = await login('admin@litoral.cl'),
  ops = await login('qa.ui@example.test', 'QA-Acceso-2026'),
  t = await login('nuevo@example.test', 'QA-Demo-2026!');
for (const email of ['bodega@andes.cl', 'prevencion@andes.cl']) {
  const user = await login(email);
  check(
    email + ' assigned project only',
    (await get('projects', user)).map((p) => p.code).join() === 'CORD-01',
  );
}
const [ap, mp, bp, tp] = await Promise.all([a, m, b, t].map((u) => get('projects', u)));
const cord = ap.find((p) => p.code === 'CORD-01'),
  pon = ap.find((p) => p.code === 'PON-02');
check(
  'Correct dashboard counts and visibility',
  ap.length === 3 &&
    mp.length === 1 &&
    bp.length === 1 &&
    tp.length === 1 &&
    mp[0].code === 'CORD-01' &&
    bp[0].code === 'PTO-01',
);
check(
  'Default building and site admin on registration',
  tp[0].buildings[0]?.floors === 5 && t.user.projectRoles[0]?.role === 'SITE_ADMIN',
);
check(
  'Seven initial budget accounts on registered tenant project',
  tp[0].budgetAccounts.length === 7,
  tp[0].budgetAccounts.length,
);
check('Every seeded project has all seven accounts', [cord, pon, bp[0]].every(p =>
  p.budgetAccounts.map(account => account.code).join() === '01,02,03,04,05,06,07'));
check('Seeded budget account count', cord.budgetAccounts.length === 7);
check(
  'Inventory and remaining PO',
  cord.stocks.length === 2 &&
    cord.purchaseOrders[0].remainingQty === 15 &&
    cord.purchaseOrders[0].poNumber === 'OC-412',
);
const ui = ap.find((p) => p.code === 'UI-QA');
check(
  'Project, building and hours persist',
  ui.buildings[0].floors === 11 &&
    ui.workingHoursJson.start === '07:20' &&
    ui.workingHoursJson.end === '16:40' &&
    ui.budgetAccounts.length === 7,
);
const reg = {
  companySlug: 'nueva-qa',
  companyName: 'Otra QA',
  fullName: 'Example QA',
  email: 'qa-one@example.test',
  password: pass,
};
const badSlug = await post('Reject single-character identifier', 'auth/register-tenant', null,
  { ...reg, companySlug: 'c' }, 400);
check('Identifier validation names the field', JSON.stringify(badSlug.message ?? '').includes('Identificador corto'));
await post('Reject duplicate tenant slug', 'auth/register-tenant', null, reg, 409);
await post(
  'Reject duplicate registration email',
  'auth/register-tenant',
  null,
  { ...reg, companySlug: 'other-qa', email: t.user.email },
  409,
);
const newP = { code: 'qa-99', name: 'QA Edificio', siteFixedDailyClp: 0 };
const project = await post('Create project as operations manager', 'projects', ops, newP, 201);
check(
  'Project uppercasing, zero cost and timezone',
  project.code === 'QA-99' &&
    project.siteFixedDailyClp === 0 &&
    project.workingHoursJson.timezone === 'America/Santiago',
);
await post('Trim duplicate project code', 'projects', ops, { ...newP, code: ' QA-99 ' }, 409);
await post('Duplicate project rejected as conflict', 'projects', ops, newP, [409, 400]);
await post('Negative project cost', 'projects', a, { ...newP, siteFixedDailyClp: -1 }, 400);
await post('Blank project name and code', 'projects', t, { code: '  ', name: '   ' }, 400);
await post('Member cannot create project', 'projects', m, newP, 403);
const path = 'projects/' + project.id;
const building = { code: 'uno', name: 'Torre Uno', floors: 120 };
const tower = await post('Add building at upper floor limit', path + '/buildings', ops, building, 201);
await post('Duplicate building rejected as conflict', path + '/buildings', ops, building, [409, 400]);
await post('Reject building above floor limit', path + '/buildings', ops, { ...building, floors: 121 }, 400);
await post('Member cannot add building', path + '/buildings', m, building, 403);
await post('Cross-company building prevented', path + '/buildings', b, building, 404);
const projectEdit = { name: ' QA Renombrada ', siteFixedDailyClp: 853000 };
await patch('Member cannot edit project', path, m, projectEdit, 403);
await patch('Other company cannot edit project', path, b, projectEdit, 404);
await patch('Cannot change project code', path, ops, { code: 'OTHER' }, 400);
await patch('Blank project name', path, ops, { name: '   ' }, 400);
for (const cost of [-1, 0.5, 2147483648]) {
  await patch('Invalid daily cost ' + cost, path, ops, { siteFixedDailyClp: cost }, 400);
}
await patch('Edit project and cost', path, ops, projectEdit);
const edited = (await get('projects', a)).find(p => p.id === project.id);
check('Project edits persist without changing accounts', edited.name === 'QA Renombrada' &&
  edited.siteFixedDailyClp === 853000 && edited.budgetAccounts.length === 7);
const zeroCost = await patch('Reset daily cost only', path, a, { siteFixedDailyClp: 0 });
check('Zero is valid and name is preserved', zeroCost.siteFixedDailyClp === 0 && zeroCost.name === edited.name);
await patch('Stale project edit preserves newer daily cost', path, ops,
  { ...projectEdit, expectedUpdatedAt: edited.updatedAt }, 409);
await patch('Project revision alone is not an edit', path, ops, { expectedUpdatedAt: zeroCost.updatedAt }, 400);

const towerPath = path + '/buildings/' + tower.id;
const towerEdit = { code: ' dos ', name: 'Torre Dos', floors: 9 };
const wrongParent = 'projects/' + first.id + '/buildings/' + tower.id;
for (const [desc, url, user, status] of [
  ['Member', towerPath, m, 403], ['Other company', towerPath, b, 404], ['Wrong project', wrongParent, a, 404],
]) {
  await patch(desc + ' cannot edit building', url, user, towerEdit, status);
  await post(desc + ' cannot delete building', url, user, null, status, 'DELETE');
}
await patch('Reject invalid floor count', towerPath, a, { floors: 0 }, 400);
await patch('Edit building', towerPath, a, towerEdit);
await post('Cannot delete an edited building using an old confirmation',
  towerPath + '?expectedUpdatedAt=' + encodeURIComponent(tower.updatedAt), ops, null, 409, 'DELETE');
const sibling = await post('Reuse former code', path + '/buildings', ops, building, 201);
await patch('Duplicate code on edit', towerPath, ops, { code: ' uno ' }, 409);
const readBuildings = async () => (await get('projects', a)).find(p => p.id === project.id).buildings;
const savedTower = (await readBuildings()).find(row => row.id === tower.id);
check('Building edits persist', savedTower.code === 'DOS' && savedTower.name === towerEdit.name && savedTower.floors === 9);
await post('Delete building', towerPath, ops, null, 200, 'DELETE');
await post('Missing building', towerPath, ops, null, 404, 'DELETE');
const remaining = await readBuildings();
check('Only the selected building was deleted', remaining.length === 1 && remaining[0].id === sibling.id);
const schedule = {
  start: '07:00',
  end: '17:00',
  days: ['MON', 'FRI'],
  timezone: 'America/Santiago',
  holidays: ['2026-12-25'],
};
await patch('Member cannot edit schedule', path + '/working-hours', m, schedule, 403);
await patch('Other company cannot edit schedule', path + '/working-hours', b, schedule, 404);
await patch('Schedule accepts valid policy', path + '/working-hours', ops, schedule);
for (const [desc, body] of [
  ['impossible time', { start: '99:99' }],
  ['invalid weekday', { days: ['BAD'] }],
  ['empty working week', { days: [] }],
  ['duplicate days', { days: ['SAT', 'SAT'] }],
  ['unknown timezone', { timezone: 'QA/Missing' }],
  ['zero duration', { end: '07:00' }],
  ['nonexistent date', { holidays: ['2026-02-29'] }],
  ['invalid holiday', { holidays: ['invalid'] }],
]) {
  await patch('Reject ' + desc, path + '/working-hours', ops, { ...schedule, ...body }, 400);
}
await patch('Overnight hours supported', path + '/working-hours', ops, { ...schedule, start: '21:00', end: '06:00' });
await patch('Restore valid schedule', path + '/working-hours', ops, schedule);
check(
  'Schedule readback',
  (await get('projects', a)).find((p) => p.id === project.id).workingHoursJson.holidays[0] === '2026-12-25',
);
await patch('Select weekend workdays', path + '/working-hours', ops, { ...schedule, days: ['SAT', 'SUN'] });
const weekend = (await get('projects', a)).find(p => p.id === project.id).workingHoursJson;
check('Persist workdays and holidays', weekend.days.join() === 'SAT,SUN' && weekend.holidays[0] === '2026-12-25');
await patch('An empty patch cannot reset a schedule', path + '/working-hours', ops, {}, 400);
await patch('A misspelled schedule field cannot reset a schedule', path + '/working-hours', ops, { starts: '06:00' }, 400);
await patch('Check a partial edit against the saved end', path + '/working-hours', ops, { start: weekend.end }, 400);
const changed = await patch('Change start only', path + '/working-hours', ops, { start: '06:00' });
check('A start edit leaves days, holidays, timezone and end unchanged',
  changed.workingHoursJson.start === '06:00' && changed.workingHoursJson.end === weekend.end &&
  changed.workingHoursJson.days.join() === 'SAT,SUN' && changed.workingHoursJson.timezone === weekend.timezone &&
  changed.workingHoursJson.holidays[0] === '2026-12-25');

const receipts = path + '/material-receipts';
const receipt = { quantity: 2.75, material: { kind: 'new', sku: ' cem ', name: 'Cemento', unit: 'kg' } };
await post('Member cannot record material', receipts, m, receipt, 403);
await post('Foreign tenant cannot record material', receipts, b, receipt, 404);
for (const quantity of [0, -2, 0.0001, 1e-8, 1e-10]) {
  await post('Reject invalid material quantity ' + quantity, receipts, ops, { ...receipt, quantity }, 400);
}
const stock = await post('Receive new material', receipts, ops, receipt, 201);
await post('Prevent duplicate material code', receipts, a, receipt, 409);
const existing = { quantity: 1.25, material: { kind: 'existing', resourceId: stock.resourceId } };
await post('Cannot restock a different project', 'projects/' + cord.id + '/material-receipts', a, existing, 404);
const tool = cord.stocks.find(s => s.resource.resourceType === 'TOOL');
await post('Tools cannot receive materials', 'projects/' + cord.id + '/material-receipts', a,
  { ...existing, material: { kind: 'existing', resourceId: tool.resource.id } }, 404);
await Promise.all([a, ops].map(user => post('Concurrent material receipt', receipts, user, existing, 201)));
const stocked = (await get('projects', a)).find(p => p.id === project.id);
check('Material receipts add to a single stock', stocked.resources[0].sku === 'CEM' && stocked.stocks.length === 1 &&
  stocked.stocks[0].availableQty === 5.25 && stocked.stocks[0].onHandQty === 5.25 && stocked.stocks[0].reservedQty === 0);

const order = cord.purchaseOrders[0];
const dispatchPath = id => 'projects/' + id + '/purchase-orders/' + order.id + '/dispatch-request';
const balance = { expectedRemainingQty: order.remainingQty };
await patch('Member cannot request dispatch', dispatchPath(cord.id), m, balance, 403);
await patch('Other company cannot request dispatch', dispatchPath(cord.id), b, balance, 404);
await patch('Order must belong to project', dispatchPath(pon.id), a, balance, 404);
await patch('Reject stale balance', dispatchPath(cord.id), a, { expectedRemainingQty: 1 }, 409);
const requests = await Promise.all([ops, a].map(user => req(dispatchPath(cord.id), user, balance, 'PATCH')));
check('Only one dispatch request accepted', requests.map(r => r.s).sort().join() === '200,409');
const afterDispatch = (await get('projects', a)).find(p => p.id === cord.id);
check('Dispatch request preserves balance and stock', afterDispatch.purchaseOrders[0].dispatchRequested &&
  afterDispatch.purchaseOrders[0].remainingQty === order.remainingQty &&
  afterDispatch.purchaseOrders[0].dispatchedQty === order.dispatchedQty &&
  afterDispatch.stocks.every(s => s.availableQty === cord.stocks.find(prev => prev.id === s.id).availableQty));

const users = await get('users', a);
check(
  'User list tenant and credentials redaction',
  users.every((u) => !('passwordHash' in u) && !u.email.includes('litoral')),
);
const nu = {
  fullName: 'QA Test',
  email: 'newuser@example.test',
  password: pass,
  projectAssignments: [{ projectId: project.id, role: 'OPERATOR' }],
};
await post('Member cannot add user', 'users', m, nu, 403);
await post('Manager cannot create admin', 'users', ops, { ...nu, tenantRole: 'TENANT_ADMIN' }, 403);
await post('Prevent foreign project assignment', 'users', b, nu, 400);
const added = await post('Create assigned member', 'users', ops, nu, 201);
await post('Reject duplicate email', 'users', ops, nu, 409);
const n = await login(nu.email);
check(
  'New user restricted to their project',
  (await get('projects', n)).map((p) => p.code).join() === 'QA-99',
);
const rolePath = 'users/' + added.id + '/roles';
await patch('Manager cannot change roles', rolePath, ops, { tenantRole: 'TENANT_ADMIN' }, 403);
await patch('Foreign admin cannot edit user', rolePath, b, { isActive: false }, 404);
await patch('Reassign user to project', rolePath, a, {
  projectAssignments: [{ projectId: pon.id, role: 'SITE_CHIEF' }],
});
check(
  'Reassignment applies to existing session',
  (await get('projects', n)).map((p) => p.code).join() === 'PON-02',
);
await patch('Duplicate assignment on edit rejected', rolePath, a, {
  projectAssignments: [...nu.projectAssignments, ...nu.projectAssignments],
}, 400);
check('Rejected edit preserves previous roles', (await get('projects', n)).map(p => p.code).join() === 'PON-02');
await patch('Deactivate member', rolePath, a, { isActive: false });
await post('Disabled account session blocked', 'auth/me', n, null, 401);
await post('Disabled account login blocked', 'auth/login', null, { email: nu.email, password: pass }, 401);
await patch('Reactivate member', rolePath, a, { isActive: true });
await post(
  'Duplicate role assignments are validation errors',
  'users',
  a,
  {
    ...nu,
    email: 'duplicate-role@example.test',
    projectAssignments: [...nu.projectAssignments, ...nu.projectAssignments],
  },
  [400, 409],
);
check(
  'No partially saved duplicate user',
  !(await get('users', a)).some((u) => u.email === 'duplicate-role@example.test'),
);
const stat = await req('whatsapp/status', a);
if (stat.data.info?.pushname !== 'QA Test') throw Error('Not a QA worker, refusing simulated tests');
check(
  'Status is no-store and private',
  stat.cache === 'no-store' && !stat.data.sessionId && stat.data.canLink,
);
check('Other tenant has no account', (await get('whatsapp/status', b)).status === 'NOT_CONFIGURED');
const inbox = await get('whatsapp/messages', a);
check(
  'DM, group and no repeated or self/status events',
  inbox.length === 2 &&
    inbox.some(
      (x) =>
        x.channel === 'WHATSAPP_GROUP' &&
        x.senderName === 'Rodrigo Valdés' &&
        x.extractedJson.chatName === 'QA Grupo',
    ) &&
    inbox.some((x) => x.channel === 'WHATSAPP_DM' && x.senderName === 'QA contacto'),
);
check(
  'Inbox project assignment',
  inbox.every((e) => e.projectId === cord.id) &&
    (await get('whatsapp/messages', m)).length === 2 &&
    (await get('whatsapp/messages', n)).length === 0 &&
    (await get('whatsapp/messages', b)).length === 0,
);
const msg = { to: '+56 9 0000 0000', message: 'QA only' };
for (const [name, user, change, code] of [
  ['member', m, {}, 403],
  ['foreign', b, {}, 403],
  ['foreign project', a, { projectId: bp[0].id }, 400],
  ['blank', a, { message: ' ' }, 400],
  ['bad phone', a, { to: '1234' }, 400],
  ['long', a, { message: 'a'.repeat(2001) }, 400],
])
  await post('Reject send ' + name, 'whatsapp/send', user, { ...msg, ...change }, code);
const job = await post(
  'Enqueue as manager',
  'whatsapp/send',
  ops,
  { ...msg, projectId: cord.id, message: 'a'.repeat(2000) },
  201,
);
const j = 'whatsapp/send/' + job.jobId;
check('Pending status', (await get(j, ops)).status === 'PENDING');
await post('Protect job from other user', j, a, null, 404);
await post('Protect job from other tenant', j, b, null, 403);
await post('Protect job from member', j, m, null, 403);
await post('Unknown job', 'whatsapp/send/999999', ops, null, 404);
await post('Invalid AI ask', 'ai/ask', a, { question: '' }, 400);
await post('Invalid AI classification', 'ai/classify', a, { text: '' }, 400);
const ask = { question: 'Mostrar contexto' };
for (const [user, projectId, want] of [
  [a, cord.id, [true, false, true, true, false]],
  [m, undefined, [true, false, true, true, false]],
  [n, undefined, [false, true, false, false, false]],
  [b, undefined, [false, false, false, false, true]],
]) {
  const r = await req('ai/ask', user, { ...ask, projectId });
  const ctx = r.data.answer ? JSON.parse(r.data.answer.replace('QA respuesta ', '')) : {};
  check(
    'Scoped AI context ' + (projectId ? 'specific' : user.user.email),
    r.s === 201 && JSON.stringify(Object.values(ctx)) === JSON.stringify(want),
    ctx,
  );
}
await post('Member cannot query other project', 'ai/ask', m, { ...ask, projectId: pon.id }, 403);
await post('Admin cannot query foreign project', 'ai/ask', a, { ...ask, projectId: bp[0].id }, 400);
const classified = await post('Classify notice', 'ai/classify', m, { text: 'Materiales en riesgo' }, 201);
check(
  'HSE and category output',
  classified.classification?.isHseCritical && classified.classification?.category4m === 'MATERIALES',
);
const result = await until(
  () => get(j, ops),
  (r) => r.status !== 'PENDING',
);
check('Completed status', result.status === 'SENT', result.status);
const concurrent = await Promise.all(
  [1, 2, 3].map(() => req('auth/refresh', null, { refreshToken: n.refreshToken })),
);
check(
  'Only one simultaneous refresh succeeds',
  concurrent
    .map((r) => r.s)
    .sort()
    .join() === '201,401,401',
  concurrent.map((r) => r.s),
);
const fresh = concurrent.find((r) => r.s === 201).data;
await post('Logout', 'auth/logout', null, { refreshToken: fresh.refreshToken }, 201);
await post(
  'Logged-out refresh token blocked',
  'auth/refresh',
  null,
  { refreshToken: fresh.refreshToken },
  401,
);
console.log(
  'Totals',
  report.length,
  'pass',
  report.filter((x) => x.ok).length,
  'fail',
  report.filter((x) => !x.ok).length,
);
console.log('QA_RESULTS ' + JSON.stringify(report));
if (report.some((x) => !x.ok)) process.exitCode = 1;
