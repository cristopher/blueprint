// Disposable Docker database only. Keep the open demo orders available for the other walkthroughs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@destraba/database';

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.WA_CLIENT_ID, 'isolated-qa');
assert.equal(process.env.OPENAI_BASE_URL, 'http://model:3900/v1');
assert.equal(new URL(process.env.DATABASE_URL).host, 'db:5432');
const db = new PrismaClient();
try {
  const site = await db.project.findFirstOrThrow({
    where: { tenant: { slug: 'andes' }, code: 'CORD-01' },
    include: { resources: { where: { sku: 'SAN-WC-01' } } },
  });
  const scope = { tenantId: site.tenantId, projectId: site.id };
  const tag = randomUUID().slice(0, 8);
  await db.$transaction(async tx => {
    for (const [name, phone, amount] of [['SEND', '56933330001', 12], ['FAIL', '56900000001', 4200]]) {
      const poNumber = 'QA-' + name + '-' + tag;
      await tx.externalContact.create({ data: {
        ...scope, name: 'Proveedor QA ' + name, company: poNumber, phone: '+' + phone,
      } });
      await tx.purchaseOrder.create({ data: {
        ...scope, resourceId: site.resources[0].id, poNumber, supplierName: poNumber + ' Ltda.',
        orderedQty: amount, remainingQty: amount,
      } });
    }
  });
} finally {
  await db.$disconnect();
}
