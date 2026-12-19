// Run in a fresh Playwright context against the disposable browser QA stack.
export default async function browserQA(page) {
  page.setDefaultTimeout(6500);
  const btn = (name) => page.getByRole('button', { name, exact: true }),
    click = async (name) => btn(name).click(),
    see = async (str) => page.getByText(str, { exact: false }).first().waitFor({ state: 'visible' }),
    fields = page.locator('form input'),
    dump = async () => await page.locator('body').innerText();
  const origin = 'http://127.0.0.1:55174/';
  const safe = () => {
    if (page.url() !== origin) throw Error('QA host required');
  };
  const verify = (test, label) => {
    if (!test) throw Error(label);
  };
  const signIn = async (p, email, pass = 'Destraba2026!') => {
    const inputs = p.locator('form input');
    const button = p.getByRole('button', { name: 'Entrar a mi constructora' });
    await button.waitFor({ timeout: 5000 });
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(pass);
    await button.click();
    await p.locator('main h3').first().waitFor({ timeout: 6000 });
  };
  const signOut = async (p = page) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).click();
    await p.getByRole('button', { name: 'Entrar a mi constructora' }).waitFor();
  };
  const fill = async (...values) => {
    for (const [i, value] of values.entries()) await fields.nth(i).fill(value);
  };
  const size = async () =>
    await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.querySelector('main')?.clientWidth,
      document.querySelector('main')?.scrollWidth,
    ]);

  async function tabs() {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(origin);
    safe();
    if (await page.getByRole('button', { name: 'Cerrar sesión' }).count()) await signOut();
    await btn('Entrar a mi constructora').waitFor();
    verify(
      (await fields.nth(0).inputValue()) === 'admin@andes.cl' &&
        (await fields.nth(1).inputValue()) === 'Destraba2026!' &&
        (await dump()).includes('Cuentas de prueba'),
      'demo',
    );
    await page.getByRole('button', { name: /admin@litoral.cl/ }).click();
    await click('Entrar a mi constructora');
    await see('Obra Puerto');
    await click('WhatsApp de obra');
    await see('Sin cuenta asignada');
    verify(!(await btn('Enviar por WhatsApp').count()), 'foreign WA');
    await click('Obras y Edificios');
    await click('Nueva obra');
    await fill('TABS-QA', 'Stale draft');
    const second = await page.context().newPage();
    try {
      await second.goto(origin);
      await second.locator('main h3').first().waitFor();
      await signOut(second);
      await btn('Entrar a mi constructora').waitFor();
      await signIn(second, 'admin@andes.cl');
      await see('Conjunto Cordillera');
      verify(
        !(await btn('Guardar').count()) && !(await dump()).includes('Litoral'),
        'stale draft or identity',
      );
      await click('WhatsApp de obra');
      await see('QA Test');
      await see('qa-inbound Grupo');
      await see('Constructora Andes SpA');
    } finally {
      await second.close();
    }
  }

  async function mobile() {
    safe();
    for (const width of [320, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 844 });

      for (const name of [
        'Equipo y permisos',
        'Consultas rápidas',
        'WhatsApp de obra',
        'Obras y Edificios',
      ]) {
        await click(name);
        if (name === 'WhatsApp de obra') await see('QA Test');
        if (name === 'Equipo y permisos') await click('Agregar persona');
        const [documentWidth, main, scroll] = await size();
        verify(documentWidth === width && main === scroll, name + ' overflows at ' + width);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }

  async function projects() {
    safe();
    await see('5 unidad en bodega');
    await see('Saldo 15 sin despacho pedido');
    await click('Nueva obra');
    await fill('cord-01', 'QA Valle');
    await click('Guardar');
    await see('Ya existe una obra');
    verify((await fields.nth(1).inputValue()) === 'QA Valle', 'lost project draft');
    await fields.nth(0).fill('ui-qa');
    await click('Guardar');
    await see('QA Valle');
    await btn('+ Agregar edificio').last().click();
    await fill('torre', 'Torre QA', '11');
    await click('Guardar');
    await see('Torre QA (11 pisos)');
    await btn('+ Agregar edificio').last().click();
    await fill('torre', 'Duplicado', '11');
    await click('Guardar');
    await see('Ya existe un edificio');
    verify((await fields.nth(1).inputValue()) === 'Duplicado', 'lost building draft');
    await page.reload();
    await see('QA Valle');
    await btn('Cambiar horario').last().click();
    await fill('07:20', '07:20');
    await click('Guardar horario');
    await see('debe ser distinta');
    await fields.nth(1).fill('16:40');
    await click('Guardar horario');
    await see('07:20–16:40');
    await page.reload();
    await see('07:20–16:40');
    await see('Torre QA (11 pisos)');
  }

  async function team() {
    safe();
    await click('Equipo y permisos');
    await click('Agregar persona');
    await fill('QA Usuaria', 'qa.ui@example.test', '+56900000005', 'QA-Acceso-2026');
    await page.locator('form select').nth(1).selectOption({ label: 'QA Valle' });
    await click('Guardar persona');
    await see('QA Usuaria');
    await page
      .getByRole('row')
      .filter({ hasText: 'qa.ui@example.test' })
      .locator('select')
      .selectOption('OPERATIONS_MANAGER');
    await see('Permisos actualizados');
    await signOut();
    await signIn(page, 'qa.ui@example.test', 'QA-Acceso-2026');
    await see('Gerente de Operaciones');
    await see('QA Valle');
    await see('Obra Poniente');
    await click('Consultas rápidas');
    await click('Consultar ahora');
    await see('QA respuesta');
    await click('Clasificar aviso');
    await see('QA material');
    await see('Alerta de Seguridad');
  }

  async function sim() {
    safe();
    await click('WhatsApp de obra');
    await see('QA Test');
    await see('qa-inbound Grupo');
    await see('qa-inbound DM');
    await see('Últimos mensajes recibidos (2)');
    const to = page.locator('#wa-to'),
      message = page.locator('#wa-message'),
      send = btn('Enviar por WhatsApp');
    await message.fill('QA fixture');
    verify(await send.isDisabled(), 'short number');
    await to.fill('+56 9 0000 0000');
    safe();
    await see('QA Test');
    await send.click();
    await see('Mensaje en cola');
    verify(await send.isDisabled(), 'duplicate enabled');
    await page.getByText('WhatsApp confirmó el envío', { exact: false }).waitFor({ timeout: 9000 });
    verify((await message.inputValue()) === '', 'draft retained');
    await to.fill('56900000001');
    await message.fill('QA failed');
    safe();
    await see('QA Test');
    await send.click();
    await see('Falló el envío');
    verify((await message.inputValue()) === 'QA failed', 'lost draft');
  }

  async function recovery() {
    safe();
    await click('Actualizar');
    await see('QA Test');
    await see('qa-inbound Grupo');
    for (const endpoint of ['status', 'messages']) {
      const pattern = origin + 'api/v1/whatsapp/' + endpoint;
      await page.route(pattern, (route) => route.fulfill({ status: 503, json: { message: 'QA outage' } }));
      try {
        await click('Actualizar');
        await page.getByRole('alert').first().waitFor();
        await see(endpoint === 'status' ? 'qa-inbound Grupo' : 'QA Test');
      } finally {
        await page.unroute(pattern);
      }
      await click('Actualizar');
      await see('QA Test');
      await see('qa-inbound Grupo');
    }
    await signOut();
    await signIn(page, 'jefe@andes.cl');
    verify(
      !(await dump()).includes('Nueva obra') && !(await dump()).includes('Obra Poniente'),
      'member scope',
    );
    await click('Equipo y permisos');
    verify(!(await btn('Agregar persona').count()), 'add permission');
    await click('WhatsApp de obra');
    await see('WhatsApp conectado');
    verify(!(await btn('Enviar por WhatsApp').count()), 'send permission');
    await signOut();
    await page.reload();
    await btn('Entrar a mi constructora').waitFor();
  }

  async function register() {
    safe();
    await click('Crear constructora');
    await fields.nth(0).pressSequentially('Constructora Ejemplo');
    verify((await fields.nth(1).inputValue()) === 'constructora-ejemplo', 'stuck slug');
    await fields.nth(0).fill('Constructora Pacífico');
    verify((await fields.nth(1).inputValue()) === 'constructora-pacifico', 'accented name');
    await fill('Empresa Nueva QA', 'c', 'QA Test', 'QA Inicial', 'nuevo@example.test', 'QA-Demo-2026!');
    await click('Crear constructora y entrar');
    await see('Identificador corto — mínimo 2');
    await fields.nth(1).fill('nueva-qa');
    await fields.nth(0).pressSequentially(' SpA');
    verify((await fields.nth(1).inputValue()) === 'nueva-qa', 'manual slug lost');
    verify((await size())[0] === 390, 'Registration overflow');
  }

  async function registered() {
    safe();
    await click('Crear constructora y entrar');
    await see('QA Inicial');
    await see('Edificio 1 (5 pisos)');
    await click('WhatsApp de obra');
    await see('Sin cuenta asignada');
    verify(!(await btn('Enviar por WhatsApp').count()), 'no account');
    await signOut();
    await click('Crear constructora');
    await fields.nth(0).pressSequentially('Constructora Ejemplo');
    for (const [i, value] of [
      'QA Ejemplo',
      'QA Ejemplo Norte',
      'qa-ejemplo@example.test',
      'QA-Demo-2026!',
    ].entries())
      await fields.nth(i + 2).fill(value);
    await click('Crear constructora y entrar');
    await see('QA Ejemplo Norte');
    await signOut();
  }

  await tabs();
  await mobile();
  await projects();
  await team();
  await sim();
  await recovery();
  await register();
  await registered();
  return 'Browser checks passed';
}
