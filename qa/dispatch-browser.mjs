// Run after qa/dispatch-browser-fixture.mjs in a disposable QA stack.
// The QA worker knows one supplier and rejects the other.
import assert from 'node:assert/strict';

export default async function dispatchQA(page, origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const base = origin + '/api/v1/';
  const button = (label, parent = page) => parent.getByRole('button', { name: label, exact: true });
  const radio = (label, parent = page) => parent.getByRole('radio', { name: label, exact: true });
  const row = po => page.getByRole('group', { name: po, exact: true });
  const show = (text, parent = page) => parent.getByText(text, { exact: false }).first().waitFor();
  const preview = '**/purchase-orders/*/dispatch-preview';
  const whatsapp = 'Enviar por WhatsApp al proveedor';
  const submit = 'Confirmar y enviar WhatsApp';
  const simulate = 'Simular contacto por WhatsApp';
  const choose = async (order, label = whatsapp) => {
    await button('Solicitar despacho', order).click();
    await radio(label, order).waitFor();
    assert.ok(!await radio(label, order).isChecked());
    assert.ok(await button('Confirmar solicitud', order).isDisabled());
    await radio(label, order).check();
  };
  const send = async (order, label, status, code = 200) => {
    const response = page.waitForResponse(r => r.url().endsWith('/dispatch-request') && r.request().method() === 'PATCH');
    await button(label, order).click();
    const res = await response;
    assert.equal(res.status(), code);
    if (status) assert.equal((await res.json()).status, status);
    return res.request().postDataJSON();
  };
  page.setDefaultTimeout(12000);
  assert.equal((await (await page.request.get(base + 'health')).json()).demo, true);
  await page.goto(origin);
  await page.locator('form input').nth(0).fill('admin@andes.cl');
  await page.locator('form input').nth(1).fill('Destraba2026!');
  const login = page.waitForResponse(base + 'auth/login');
  await button('Entrar a mi constructora').click();
  const headers = { Authorization: 'Bearer ' + (await (await login).json()).accessToken };
  async function get(path) {
    const response = await page.request.get(base + path, { headers });
    assert.equal(response.status(), 200);
    return response.json();
  }
  const changeMode = async mode => {
    const res = await page.request.post(base + 'whatsapp/mode', { headers, data: { mode } });
    assert.equal(res.status(), 201);
  };
  const state = await get('whatsapp/status');
  assert.equal(state.info?.pushname, 'QA Test');
  assert.equal(state.transportMode, 'real');
  assert.equal((await get('voice/status')).publicBaseUrl, 'https://qa.example.test');
  const orders = async () => (await get('projects')).flatMap(p => p.purchaseOrders);
  const find = async po => (await orders()).find(o => o.poNumber === po);
  const fixtures = await orders();
  const original = fixtures.find(o => o.poNumber.startsWith('QA-SEND-') && !o.dispatchRequested);
  assert.ok(original, 'Run qa/dispatch-browser-fixture.mjs before this suite');
  const other = original.poNumber.replace('QA-SEND-', 'QA-FAIL-');
  const acceptedOrder = row(original.poNumber);
  const rejectedOrder = row(other);
  assert.equal(original.dispatchRequested, false);
  await acceptedOrder.waitFor();
  await rejectedOrder.waitFor();


  // An unavailable preview cannot silently turn into an internal-only request.
  await page.route(preview, r => r.fulfill({ status: 503, json: { message: 'QA no preview' } }), { times: 1 });
  await button('Solicitar despacho', acceptedOrder).click();
  await show('QA no preview', acceptedOrder);
  assert.ok(await button('Confirmar solicitud', acceptedOrder).isDisabled());
  await button('Volver a consultar', acceptedOrder).click();
  await radio(whatsapp, acceptedOrder).waitFor();
  assert.ok(await button('Confirmar solicitud', acceptedOrder).isDisabled());
  await radio(whatsapp, acceptedOrder).check();
  await show('+56933330001', acceptedOrder);
  for (const width of [320, 390, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    const layout = await page.locator('main').evaluate(main => [
      document.documentElement.scrollWidth, main.scrollWidth - main.clientWidth,
    ]);
    assert.deepEqual(layout, [width, 0], 'dispatch layout at ' + width);
    for (const el of [button(submit, acceptedOrder), button('Cancelar', acceptedOrder), radio(whatsapp, acceptedOrder)]) {
      const box = await el.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Cancelar', acceptedOrder).click();

  // A superseded preview must never replace another order's destination.
  let release;
  let started;
  const delayed = new Promise(resolve => { release = resolve; });
  const captured = new Promise(resolve => { started = resolve; });
  await page.route(preview, async route => {
    const response = await route.fetch();
    started();
    await delayed;
    await route.fulfill({ response });
  }, { times: 1 });
  await button('Solicitar despacho', rejectedOrder).click();
  await captured;
  await choose(acceptedOrder);
  const late = page.waitForResponse(preview);
  release();
  await late;
  await show('+56933330001', acceptedOrder);
  assert.equal(await acceptedOrder.getByText('+56900000001', { exact: false }).count(), 0);
  console.log('Dispatch previews recovered, ignored late responses and fit five viewport widths');

  try {
    // A changed mode must trigger a fresh choice and a new confirmation.
    await changeMode('sim');
    const rejected = await send(acceptedOrder, submit, undefined, 409);
    assert.equal(rejected.whatsapp.transportMode, 'real');
    assert.match(rejected.whatsapp.previewVersion, /^[a-f\d]{64}$/);
    await show('Cambió el proveedor', acceptedOrder);
    await button('Volver a consultar', acceptedOrder).click();
    await radio(simulate, acceptedOrder).waitFor();
    assert.ok(!await radio(simulate, acceptedOrder).isChecked());
    await radio(simulate, acceptedOrder).check();
    await show('Simulación sin envío externo', acceptedOrder);
    const payload = await send(acceptedOrder, 'Simular WhatsApp', 'SIMULATED');
    assert.equal(payload.whatsapp.transportMode, 'sim');
    assert.notEqual(payload.whatsapp.previewVersion, rejected.whatsapp.previewVersion);
    await show('WhatsApp simulado');
    assert.equal((await find(original.poNumber)).dispatchRequested, false);
  } finally {
    await changeMode('real');
  }
  console.log('Mode change rejected stale confirmation and simulation preserved order');

  await choose(rejectedOrder);
  await show('+56900000001', rejectedOrder);
  await send(rejectedOrder, submit, 'PENDING');
  await show('Falló el envío de WhatsApp', rejectedOrder);
  assert.equal((await find(other)).dispatchRequested, false);
  assert.equal(await page.getByText('Solicitud registrada para ' + other, { exact: false }).count(), 0);
  await choose(rejectedOrder, 'Solo registro interno');
  await show('Debes contactar al proveedor por separado', rejectedOrder);
  assert.deepEqual(await send(rejectedOrder, 'Registrar solo en Destraba', 'INTERNAL'), { expectedRemainingQty: 4200 });
  await show('Sin envío de WhatsApp registrado', rejectedOrder);
  assert.equal(await button('Solicitar despacho', rejectedOrder).count(), 0);
  console.log('Rejected fake delivery allowed explicit internal request without a second send');

  // A temporary read failure and another open draft must not suppress final delivery.
  await choose(acceptedOrder);
  await show('+56933330001', acceptedOrder);
  let submissions = 0;
  page.on('request', request => {
    if (request.url().endsWith('/dispatch-request') && request.method() === 'PATCH') submissions++;
  });
  const response = page.waitForResponse(r => r.url().endsWith('/dispatch-request'));
  await button(submit, acceptedOrder).evaluate(button => {
    // Force synchronous re-entry before React's disabled state can render.
    const form = button.form;
    form.requestSubmit();
    form.requestSubmit();
  });
  const accepted = await response;
  assert.equal((await accepted.json()).status, 'PENDING');
  assert.equal(accepted.request().postDataJSON().whatsapp.phone, '56933330001');
  await show('WhatsApp en cola', acceptedOrder);
  assert.equal(await button('Solicitar despacho', acceptedOrder).count(), 0);
  await page.route(base + 'projects', r => r.fulfill({ status: 503, json: { message: 'QA poll failure' } }), { times: 1 });
  await button('Nueva obra').click();
  await page.getByLabel('Nombre de la obra').fill('Preserve this draft');
  await show('No pudimos cargar las obras');
  await show('WhatsApp enviado', acceptedOrder);
  assert.equal(await page.getByLabel('Nombre de la obra').inputValue(), 'Preserve this draft');
  await button('Cancelar').click();
  assert.equal(submissions, 1);
  const updated = await find(original.poNumber);
  assert.equal(updated.dispatchWaStatus, 'SENT');
  assert.equal(updated.remainingQty, original.remainingQty);
  assert.equal(updated.dispatchedQty, original.dispatchedQty);
  assert.equal(await button('Solicitar despacho', acceptedOrder).count(), 0);

  // Simulate a worker with no acknowledgment. A refresh is safe, resending is not.
  await page.route(base + 'projects', async route => {
    const response = await route.fetch();
    const json = await response.json();
    const target = json.flatMap(p => p.purchaseOrders).find(o => o.id === original.id);
    target.dispatchWaStatus = 'UNKNOWN';
    target.dispatchRequested = false;
    await route.fulfill({ response, json });
  });
  await page.reload();
  await show('Envío sin confirmar', acceptedOrder);
  assert.equal(await button('Solicitar despacho', acceptedOrder).count(), 0);
  await page.unroute(base + 'projects');
  await button('Actualizar', acceptedOrder).click();
  await show('WhatsApp enviado', acceptedOrder);
  assert.equal(submissions, 1);
  return 'Dispatch checks passed · explicit choices, one submission, persistent drafts, polling recovery, receipt status and unknown acknowledgment';
}
