import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// Run with the isolated web, API and mock. This also exercises a direct link after reload.
export default async function erpBrowser(page, origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const base = origin + '/api/v1/';
  const button = name => page.getByRole('button', { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });
  const table = name => page.getByRole('table', { name, exact: true });
  page.setDefaultTimeout(10000);
  assert.equal((await (await page.request.get(base + 'health')).json()).demo, true);
  await page.goto(origin + '/dev-test');
  await page.locator('form input').first().fill('admin@andes.cl');
  await page.locator('form input').nth(1).fill('Destraba2026!');
  await button('Entrar a mi constructora').click();
  await button('ERP simulado').click();
  await page.waitForURL(origin + '/dev-test/erp');
  await field('Escenario').waitFor();
  assert.match(await field('Obra').locator('option:checked').innerText(), /Cordillera/);

  const writes = [];
  page.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'GET' && path.startsWith('/api/') && !path.includes('/erp/')) writes.push(path);
  });
  const preview = async (name, status = 200) => {
    const done = page.waitForResponse(r => r.url().endsWith('/erp/preview'));
    await button(name).click();
    const response = await done;
    assert.equal(response.status(), status);
    return response.json();
  };
  assert.equal((await preview('Consultar ERP')).shortages, null);
  await table('Bodega').getByText('SAN-WC-01').waitFor();
  await table('Órdenes de compra').getByText('OC-412').waitFor();
  const sample = ext => fileURLToPath(new URL('../datasets/planificacion-semanal-cordillera.' + ext, import.meta.url));
  await field('Plan semanal').setInputFiles(sample('csv'));
  const compare = 'Comparar con plan';
  const partial = await preview(compare);
  assert.deepEqual(partial.shortages.map(s => [s.wbsCode, s.availableQty, s.shortageQty, s.poNumber]),
    [['SEM-01', 5, 15, 'OC-412']]);
  const shortage = table('Faltantes por partida').getByRole('row').filter({ hasText: 'SEM-01' });
  await shortage.getByText('15', { exact: true }).waitFor();
  await field('Escenario').selectOption('complete');
  assert.equal(await shortage.count(), 0);
  await field('Plan semanal').setInputFiles(sample('xlsx'));
  assert.deepEqual((await preview(compare)).shortages, []);
  await page.getByText(/0 faltantes/).first().waitFor();
  await field('Escenario').selectOption('outage');
  await preview(compare, 503);
  await page.getByRole('alert').first().waitFor();
  assert.equal(await table('Bodega').count(), 0);

  // A late success must not replace the active scenario.
  await field('Escenario').selectOption('complete');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const pending = page.waitForRequest('**/erp/preview');
  await page.route('**/erp/preview', async route => {
    await held;
    await route.fulfill({ json: { ...partial, shortages: [] } });
  }, { times: 1 });
  await button(compare).click();
  await pending;
  try {
    await field('Escenario').selectOption('partial');
    assert.deepEqual((await preview(compare)).shortages, partial.shortages);
    await shortage.waitFor();
  } finally {
    release();
  }
  assert.match(await field('Edificio').locator('option:checked').innerText(), /Edificio Norte/);
  assert.equal(await field('Piso').inputValue(), '4');
  assert.equal(await field('Código').inputValue(), 'WC-401');
  const created = page.waitForResponse(r => r.url().endsWith('/wcs/WC-401') && r.request().method() === 'PUT');
  await button('Crear WC').click();
  assert.equal((await created).status(), 200);
  const planned = table('WC planificados').getByRole('row').filter({ hasText: 'WC-401' });
  await planned.getByText('SAN-WC-01').waitFor();
  await shortage.waitFor();
  await page.setViewportSize({ width: 320, height: 740 });
  for (const name of ['WC planificados', 'Faltantes por partida', 'Bodega', 'Órdenes de compra']) {
    assert.ok(await table(name).evaluate(t => t.scrollWidth <= t.parentElement.clientWidth), name + ' overflows');
  }
  await field('Plan semanal').setInputFiles({
    name: 'precision.csv', mimeType: 'text/csv',
    buffer: Buffer.from('WBS,Partida,Material,Cantidad,Unidad\nS,Enfierradura,MAT-FIERRO-A630,12000.0004,kg'),
  });
  await preview(compare);
  await table('Faltantes por partida').getByText('0,0004', { exact: true }).waitFor();
  await page.reload();
  await planned.getByText(/Edificio Norte/).waitFor();
  assert.equal(await planned.count(), 1);
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile viewport overflow');
  assert.deepEqual(writes, []);
  return 'ERP · stock, partial and complete receipts, outage, retry, late response and WC-401 in Edificio Norte passed';
}
