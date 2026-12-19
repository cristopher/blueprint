// Run in a fresh Playwright context against qa/compose.yaml + qa/browser.yaml.
// Delivery failure, retry and simulated outbound checks live in communications-browser.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export default async function browserQA(page, origin = 'http://127.0.0.1:55174') {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const api = origin + '/api/v1/';
  assert.equal((await (await page.request.get(api + 'health')).json()).demo, true);
  page.setDefaultTimeout(8000);
  const tag = randomUUID().slice(0, 8);
  const button = (name, p = page) => p.getByRole('button', { name, exact: true });
  const click = name => button(name).click();
  const navigate = name => page.getByRole('link', { name, exact: true }).click();
  const see = text => page.getByText(text, { exact: false }).first().waitFor();
  const fields = page.locator('form input');
  const fill = async (...values) => {
    for (const [i, value] of values.entries()) await fields.nth(i).fill(value);
  };
  const signIn = async (p, email, pass = 'Destraba2026!') => {
    const inputs = p.locator('form input');
    await button('Entrar a mi constructora', p).waitFor();
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(pass);
    await button('Entrar a mi constructora', p).click();
    await p.locator('main h3').first().waitFor();
  };
  const signOut = async (p = page) => {
    await button('Cerrar sesión', p).click();
    await button('Entrar a mi constructora', p).waitFor();
  };
  const noForeignMessages = async () => {
    const inbox = page.waitForResponse(api + 'whatsapp/messages');
    await navigate('WhatsApp');
    assert.deepEqual(await (await inbox).json(), []);
    await see('Sin conexión');
    assert.equal(await page.getByText(/qa-inbound/).count(), 0);
    assert.equal(await page.getByTitle('Enviar mensaje').count(), 0);
  };

  async function tabs() {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(origin);
    await button('Entrar a mi constructora').waitFor();
    assert.equal(await fields.nth(0).inputValue(), 'admin@andes.cl');
    assert.equal(await fields.nth(1).inputValue(), 'Destraba2026!');
    await see('Cuentas de prueba');
    await page.getByRole('button', { name: /admin@litoral.cl/ }).click();
    await click('Entrar a mi constructora');
    await see('Obra Puerto');
    await noForeignMessages();
    await navigate('Obras y Edificios');
    await click('Nueva obra');
    await fill('TABS-QA', 'Stale draft');
    const second = await page.context().newPage();
    try {
      await second.goto(origin);
      await second.getByText('Obra Puerto', { exact: true }).first().waitFor();
      await signOut(second);
      await button('Entrar a mi constructora').waitFor();
      await signIn(second, 'admin@andes.cl');
      await see('Conjunto Cordillera');
      assert.equal(await button('Guardar').count(), 0);
      assert.doesNotMatch(await page.locator('body').innerText(), /Litoral|Stale draft|Obra Puerto/);
      await see('Constructora Andes SpA');
      await see('5 unidad en bodega');
      await see('Saldo 15 sin despacho pedido');
    } finally {
      await second.close();
    }
    const status = page.waitForResponse(r => r.url() === api + 'whatsapp/status');
    await navigate('WhatsApp');
    assert.equal((await (await status).json()).info?.pushname, 'QA Test');
    await see('qa-inbound Grupo');
    await see('qa-inbound DM');
  }

  async function recovery() {
    const refresh = page.getByTitle('Actualizar chats');
    for (const endpoint of ['status', 'messages']) {
      const pattern = api + 'whatsapp/' + endpoint;
      const outage = page.getByText(endpoint === 'status' ? 'Sin conexión' : 'No se pudo actualizar la bandeja.');
      await page.route(pattern, route => route.fulfill({ status: 503, json: { message: 'QA outage' } }));
      try {
        await refresh.click();
        await outage.waitFor();
        await see(endpoint === 'status' ? 'qa-inbound Grupo' : 'En línea');
      } finally {
        await page.unroute(pattern);
      }
      await refresh.click();
      await outage.waitFor({ state: 'hidden' });
      await see('En línea');
      await see('qa-inbound Grupo');
    }
  }

  async function responsive() {
    for (const [name, ready] of [
      ['Equipo y permisos', 'Guardar persona'],
      ['Consultas rápidas', 'Asistente activo'],
      ['WhatsApp', 'qa-inbound DM'],
      ['Obras y Edificios', 'Conjunto Cordillera'],
    ]) {
      await navigate(name);
      if (name === 'Equipo y permisos') await click('Agregar persona');
      await see(ready);
      for (const width of [320, 390, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const dimensions = await page.locator('main').evaluate(main => [
          document.documentElement.scrollWidth, main.clientWidth, main.scrollWidth,
        ]);
        assert.deepEqual(dimensions, [width, dimensions[1], dimensions[1]], name + ' overflows at ' + width);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }

  async function member() {
    await signOut();
    await signIn(page, 'jefe@andes.cl');
    await see('Conjunto Cordillera');
    assert.equal(await button('Nueva obra').count(), 0);
    assert.equal(await page.getByText('Obra Poniente').count(), 0);
    await navigate('Equipo y permisos');
    await see('solo lectura');
    assert.equal(await button('Agregar persona').count(), 0);
    await navigate('WhatsApp');
    await see('En línea');
    await see('qa-inbound DM');
    assert.equal(await page.getByTitle('Enviar mensaje').count(), 0);
    await signOut();
    await page.reload();
    await button('Entrar a mi constructora').waitFor();
  }

  async function register() {
    await click('Crear constructora');
    await fields.nth(0).pressSequentially('Constructora Ejemplo');
    assert.equal(await fields.nth(1).inputValue(), 'constructora-ejemplo');
    await fields.nth(0).fill('Constructora Pacífico');
    assert.equal(await fields.nth(1).inputValue(), 'constructora-pacifico');
    await fill('Empresa Nueva QA', 'c', 'QA Test', 'QA Inicial', tag + '@example.test', 'QA-Demo-2026!');
    await click('Crear constructora y entrar');
    await see('Identificador corto — mínimo 2');
    await fields.nth(1).fill('nueva-qa-' + tag);
    await fields.nth(0).pressSequentially(' SpA');
    assert.equal(await fields.nth(1).inputValue(), 'nueva-qa-' + tag);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await click('Crear constructora y entrar');
    await see('QA Inicial');
    await see('Edificio 1 (5 pisos)');
    await noForeignMessages();
    await signOut();
    await click('Crear constructora');
    await fields.nth(0).pressSequentially('Constructora Ejemplo ' + tag);
    for (const [i, value] of [
      'QA Ejemplo', 'QA Ejemplo Norte', 'qa-ejemplo-' + tag + '@example.test', 'QA-Demo-2026!',
    ].entries()) await fields.nth(i + 2).fill(value);
    await click('Crear constructora y entrar');
    await see('QA Ejemplo Norte');
  }

  async function projects() {
    await click('Nueva obra');
    await fill('obra-01', 'QA Valle', '1473000');
    await click('Guardar');
    await see('Ya existe una obra');
    assert.equal(await fields.nth(1).inputValue(), 'QA Valle');
    assert.equal(await fields.nth(2).inputValue(), '1473000');
    await fields.nth(0).fill('ui-qa');
    await click('Guardar');
    await see('$1.473.000');
    const action = name => page.locator('div')
      .filter({ has: page.getByRole('heading', { name: 'QA Valle', exact: true }) })
      .filter({ has: button(name) }).last().getByRole('button', { name, exact: true }).click();
    await action('+ Agregar edificio');
    await fill('torre', 'Torre QA', '11');
    await click('Guardar');
    await see('Torre QA (11 pisos)');
    await action('+ Agregar edificio');
    await fill('torre', 'Duplicado', '11');
    await click('Guardar');
    await see('Ya existe un edificio');
    assert.equal(await fields.nth(1).inputValue(), 'Duplicado');
    await page.reload();
    await action('Cambiar horario');
    await fill('07:20', '07:20');
    await click('Guardar horario');
    await see('debe ser distinta');
    await fields.nth(1).fill('16:40');
    await click('Guardar horario');
    await see('Lun, Mar, Mié, Jue, Vie · 07:20–16:40');
    await page.reload();
    await see('Lun, Mar, Mié, Jue, Vie · 07:20–16:40');
    await see('Torre QA (11 pisos)');
    await see('$1.473.000');
    await action('Cambiar horario');
    assert.equal(await fields.nth(0).inputValue(), '07:20');
    assert.equal(await fields.nth(1).inputValue(), '16:40');
    await click('Cancelar');
  }

  async function team() {
    const email = 'qa.ui-' + tag + '@example.test';
    await navigate('Equipo y permisos');
    await click('Agregar persona');
    await fill('QA Usuaria', email, '+56900000005', 'QA-Acceso-2026');
    await page.locator('form select').nth(1).selectOption({ label: 'QA Valle' });
    await click('Guardar persona');
    const row = page.getByRole('row').filter({ hasText: email });
    await row.getByText('QA Valle', {exact:false}).waitFor();
    await row.locator('select').selectOption('OPERATIONS_MANAGER');
    await see('Permisos actualizados');
    await signOut();
    await signIn(page, email, 'QA-Acceso-2026');
    await see('Gerente de Operaciones');
    await see('QA Valle');
    await see('QA Ejemplo Norte');
    await navigate('Consultas rápidas');
    await click('Consultar ahora');
    await see('QA respuesta');
    await click('Clasificar aviso');
    await see('QA material');
    await see('Alerta de Seguridad');
    await signOut();
  }

  await tabs();
  await recovery();
  await responsive();
  await member();
  await register();
  await projects();
  await team();
  return 'Browser checks passed · cross-tab login, inbox recovery, 20 responsive views, member scope, registration, projects, buildings, working hours, team and assistant';
}
