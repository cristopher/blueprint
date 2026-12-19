import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';

export default async function fieldMobile(page, origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal((await (await page.request.get(origin + '/api/v1/health')).json()).demo, true);
  for (const [role, action] of [['jefe', 'Ver bloqueos'], ['bodega', 'Recibir material'], ['prevencion', 'Reportar urgencia']]) {
    const tab = role === 'jefe' ? page : await page.context().browser().newPage();
    try {
      tab.setDefaultTimeout(10000);
      await tab.setViewportSize({ width: 390, height: 844 });
      await tab.goto(origin);
      await tab.locator('form input[type=email]').fill(role + '@andes.cl');
      await tab.locator('form input[type=password]').fill('Destraba2026!');
      await tab.getByRole('button', { name: 'Entrar a mi constructora' }).click();
      const control = tab.getByRole(role === 'jefe' ? 'link' : 'button', { name: action, exact: true }).first();
      await control.waitFor();
      for (const width of [320, 768, 390]) {
        await tab.setViewportSize({ width, height: 844 });
        const box = await control.boundingBox();
        assert.ok(box && box.height >= 44 && box.y + box.height <= 844 &&
          box.x >= 0 && box.x + box.width <= width, role + ' at ' + width + JSON.stringify(box));
        assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth), width);
        assert.ok((await tab.locator('nav').first().boundingBox()).height < 100);
      }
      const shot = stage => tab.screenshot({ path: join(dirname(process.env.QA_SCREENSHOT), role + '-' + stage + '.png') });
      await shot('home');
      await control.click();
      if (role === 'jefe') await tab.getByRole('button', { name: 'Actualizar', exact: true }).first().waitFor();
      else if (role === 'bodega') await tab.getByLabel(/Cantidad recibida/).waitFor();
      else await tab.getByRole('dialog').getByLabel('Descripción').waitFor();
      await shot('action');
    } finally {
      if (tab !== page) await tab.close();
    }
  }
}
