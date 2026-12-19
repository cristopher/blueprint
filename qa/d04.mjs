import assert from 'node:assert/strict';

// Run only against the disposable stack described in qa/README.md.
export default async function planningQA(page, origin = 'http://127.0.0.1:55174') {
  page.setDefaultTimeout(4500);
  const btn = name => page.getByRole('button', { name, exact: true });
  const see = text => page.getByText(text, { exact: true }).first().waitFor();
  const login = async email => {
    await btn('Entrar a mi constructora').waitFor();
    await page.locator('form input').first().fill(email);
    await btn('Entrar a mi constructora').click();
    await btn('Planificación').waitFor();
  };
  const fits = async () => {
    for (const width of [320, 390, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.ok(await page.locator('main').evaluate(m => m.scrollWidth <= m.clientWidth), 'overflow at ' + width);
    }
  };
  await page.goto(origin);
  await login('admin@andes.cl');
  await btn('Equipo y permisos').click();
  await btn('Planificación').click();
  await page.goBack();
  assert.equal(await page.locator('header h1').innerText(), 'Equipo y permisos');
  await btn('Planificación').click();
  await page.waitForURL(origin + '/portafolio');
  await see('Datos simulados');
  await see('Torre Sur');
  await fits();
  await btn('Torre Norte').press('Enter');
  await page.waitForURL(origin + '/obras/norte');
  await see('$3.600.000');
  await btn('C · Pintura').click();
  await see('La pintura usa los 2 días de holgura y mantiene la fecha de entrega.');
  assert.equal(await page.locator('.facts b').last().innerText(), '$0');
  await btn('B · Losa').click();
  await page.getByRole('button', { name: /^D · Entrega/ }).click();
  await see('Depende de B');
  await fits();
  await btn('Simular flete').press('Enter');
  await page.waitForURL(origin + '/obras/norte/decisiones/flete');
  await see('$2.000.000');
  await btn('Ver reporte R-016').first().press('Enter');
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.innerText.trim()), 'Ver reporte R-016');
  await fits();
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await btn('C · Pintura').click();
    await see('-$400.000');
    await see('La pintura conserva los 2 días de holgura. La fecha de entrega no cambia.');
    await see('20 dic');
    await btn('B · Losa').click();
    await see('$2.000.000');
    await see('21 dic');
  }
  await page.getByLabel('Costo del flete (CLP)').fill('500000');
  await see('$1.900.000');
  await page.getByLabel('Costo del flete (CLP)').fill('-100');
  assert.ok(await btn('Aprobar').isDisabled());
  await page.getByLabel('Costo del flete (CLP)').fill('500000');
  await btn('Restar un día').click();
  await see('$700.000');
  await btn('Aprobar').click();
  await see('Coordinar flete expreso para Losa');
  await btn('Volver a la obra').click();
  assert.equal(await page.locator('.facts b').last().innerText(), '$2.900.000');
  await btn('Ver decisión').click();
  await see('$700.000');
  await btn('Reiniciar demo').click();
  await btn('C · Pintura').click();
  await btn('Restar un día').click();
  await see('A la pintura le queda 1 día de holgura. La fecha de entrega no cambia.');
  await btn('Restar un día').click();
  await see('La pintura usa los 2 días de holgura y mantiene la fecha de entrega.');
  await btn('Sumar un día').click();
  await btn('Aprobar').click();
  await btn('Volver a la obra').click();
  await see('A la pintura le queda 1 día de holgura. La fecha de entrega no cambia.');
  await btn('Ver decisión').click();
  await btn('Reiniciar demo').click();
  await btn('Rechazar').click();
  await see('Flete rechazado');
  assert.equal(await page.getByText('Coordinar flete expreso para Losa').count(), 0);
  await page.goto(origin + '/obras/norte');
  await btn('Consultar').click();
  await page.locator('.thread').getByText('Ver reporte R-016').click();
  await page.getByRole('dialog').getByText(/Falta acero/).waitFor();
  await btn('Volver a la obra').click();
  await btn('Cerrar sesión').click();
  await login('jefe@andes.cl');
  await page.goto(origin + '/obras/norte/decisiones/flete');
  await see('$2.000.000');
  assert.equal(await btn('Aprobar').count(), 0);
  await btn('Cerrar sesión').click();
  await login('admin@litoral.cl');
  await page.goto(origin + '/obras/norte');
  await see('Obra no disponible');
  assert.equal(await page.getByText('Torre Norte').count(), 0);
  await btn('Planificación').click();
  await see('Obra Puerto');
  await see('Sin datos');
  return 'D04 passed';
}
