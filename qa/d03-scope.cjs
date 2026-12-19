// Run via stdin in the isolated api container with the demo seed installed.
const assert = require('node:assert/strict');
const { PrismaClient, scopedClient, inProject } = require('@destraba/database');
assert.equal(process.env.NODE_ENV, 'test');
const prisma = new PrismaClient();
const scoped = scopedClient(prisma);
async function run() {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'andes' } });
  const projects = await prisma.project.findMany({ where: { tenantId: tenant.id } });
  const north = projects.find(p => p.demoKey === 'norte');
  const south = projects.find(p => p.demoKey === 'sur');
  const puerto = await prisma.project.findFirstOrThrow({ where: { code: 'PTO-01' } });
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@andes.cl' } });
  const scope = { tenantId: tenant.id, projectId: north.id };
  const ctx = { ...scope, actorId: admin.id, permissions: ['plan.read','plan.publish'] };
  const foreign = await prisma.budgetAccount.findFirstOrThrow({ where: { projectId: south.id } });
  await assert.rejects(async () => scoped.ganttTask.count(), /contexto/);
  const counter = id => scoped.auditCounter.upsert({
    where: { id }, create: { id, sequence: 1 }, update: { sequence: { increment: 1 } },
  });
  await inProject(ctx, async () => {
    await assert.rejects(async () => counter('project/' + south.id), /fuera/);
    await assert.rejects(async () => counter('project/' + north.id + '/DEC'), /fuera/);
    assert.equal(await scoped.budgetAccount.findUnique({ where: { id: foreign.id } }), null);
    assert.equal((await scoped.budgetAccount.findMany({ where: { OR: [{ projectId: south.id }] } })).length, 0);
    assert.equal((await scoped.budgetAccount.aggregate({ _count: true }))._count, 7);
    assert.equal((await scoped.budgetAccount.groupBy({ by: ['projectId'] })).length, 1);
    assert.equal((await scoped.planVersion.findFirst({ include: { tasks: true } })).tasks.length, 4);
    assert.equal(await scoped.ganttTask.count(), 4);
    await assert.rejects(async () => scoped.$queryRaw`SELECT 1`, /SQL/);
    await assert.rejects(async () => scoped.planVersion.findFirst({ include: { project: true } }), /Relación/);
    await assert.rejects(async () => scoped.planVersion.findFirst({ select: { author: true } }), /Relación/);
    await assert.rejects(async () => scoped.planVersion.findMany({ where: { author: { id: admin.id } } }), /Relación/);
    await assert.rejects(async () => scoped.planVersion.create({ data: {
      project: { connect: { id: south.id } },
    }}), /anidada/);
    await assert.rejects(async () => scoped.ganttTask.createMany({ data: [{ projectId: south.id }] }), /fuera/);
    await assert.rejects(async () => scoped.ganttTask.deleteMany(), /permitida/);
  });
  await inProject({ ...ctx, permissions:['plan.read'] }, async () => {
    await assert.rejects(async () => counter('project/' + north.id), /permitida/);
    await assert.rejects(async () => scoped.auditLog.create({ data: { action:'DEMO' } }), /permitida/);
  });
  const beta = await prisma.resourceItem.findFirstOrThrow({ where: scope });
  await assert.rejects(async () => prisma.inventoryStock.create({ data: {
    ...scope, projectId: south.id, resourceId: beta.id, onHandQty: 0, reservedQty: 0, availableQty: 0,
  } }), { code: 'P2003' });
  await assert.rejects(async () => prisma.qrPoint.create({ data: {
    ...scope, projectId: puerto.id, floor: '3', sector: 'B', code:'qa', label:'qa', tokenHash:'qa',
  }}), { code: 'P2003' });
  await assert.rejects(async () => prisma.ganttTask.updateMany({
    where: scope, data: { name: 'Forbidden' },
  }), /immutable/);
  await assert.rejects(async () => prisma.$transaction(async tx => {
    const parent = await tx.planVersion.findFirstOrThrow({ where: scope });
    await tx.ganttTask.create({ data: { ...scope, planVersionId: parent.id, wbsCode:'EXTRA', name:'Late edit', durationDays:1, predecessorsJson:[] } });
    throw new Error('Unexpected insertion');
  }), /immutable/);
  console.log('D03 · Project scopes, relations, raw SQL, composite keys and immutability passed');
}
run().finally(() => prisma.$disconnect());
