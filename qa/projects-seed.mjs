// Run last on a disposable QA stack. This test edits seeded demo projects and enables the optional Chile dataset.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@destraba/database';

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.WA_CLIENT_ID, 'isolated-qa');
assert.equal(new URL(process.env.DATABASE_URL).host, 'db:5432');
const db = new PrismaClient();
const seed = () => execFileSync('npm', ['run', 'seed', '--workspace=@destraba/database'], {
  env:{...process.env, SEED_CHILE_MVP:'true'},
});
const project = code => db.project.findFirstOrThrow({
  where:{tenant:{slug:'andes'},code},
  include:{
    buildings:{orderBy:{code:'asc'}}, stocks:{orderBy:{resourceId:'asc'}},
    budgetAccounts:{orderBy:{code:'asc'}}, externalContacts:{orderBy:{id:'asc'}},
  },
});
try {
  seed();
  const read = () => Promise.all(['CORD-01','OBRA-CL-2026-01'].map(project));
  for (const site of await read()) {
    const [first,second] = site.buildings;
    const material = site.stocks[0];
    const account = site.budgetAccounts[0];
    const contact = site.externalContacts.find(c => c.contactType === 'SUPPLIER');
    assert.ok(first && material && account && contact);
    await db.project.update({where:{id:site.id},data:{name:'Nueva ' + site.code, siteFixedDailyClp:123456}});
    await db.projectBuilding.delete({where:{id:first.id}});
    if (second) await db.projectBuilding.update({where:{id:second.id},data:{code:'EDITADA',name:'Otra torre',floors:8}});
    await db.inventoryStock.update({where:{id:material.id},data:{availableQty:41,onHandQty:45,reservedQty:4}});
    await db.budgetAccount.update({where:{id:account.id},data:{budgetClp:9000001,committedClp:8000002}});
    await db.externalContact.update({where:{id:contact.id},data:{specialty:'Acuerdo actualizado',preferredChannel:'EMAIL'}});
  }
  const before = await read();
  seed();
  assert.deepEqual(await read(),before);
  console.log('Projects · repeated seed preserves both demo project edits, deleted buildings, budgets, stock and supplier preferences');
} finally {
  await db.$disconnect();
}
