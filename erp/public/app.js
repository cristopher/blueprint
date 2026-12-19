const el = id => document.getElementById(id);
let state;
async function request(resource, body) {
  const response = await fetch('/console/' + resource, {
    method: body ? 'PUT' : 'GET',
    headers: { 'X-ERP-Console': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.status === 409) throw Error('Ese WC ya existe en otro piso del edificio.');
  if (!response.ok) throw Error('No se pudo completar la operación. Revisa los datos y vuelve a intentar.');
  return response.json();
}

function row(...values) {
  const tr = document.createElement('tr');
  for (const value of values) {
    const cell = tr.insertCell();
    cell.textContent = value;
  }
  return tr;
}
function setFloorLimit() {
  el('floor').max = state.buildings.find(b => b.code === el('building').value).floors;
}
async function refresh() {
  state = await request('state');
  const { received, order, outage, items, units, buildings } = state;
  el('received').value = received;
  el('outage').checked = outage;
  document.querySelector('progress').value = received;
  el('count').textContent = received + ' de ' + order.quantity + ' recibidos';
  el('balance').textContent = (order.quantity - received) + ' pendientes';
  el('items').replaceChildren(...items.map(item => {
    const unit = item.unit === 'unidad' && item.stock !== 1 ? 'unidades' : item.unit;
    const tr = row(item.name, item.stock.toLocaleString('es-CL') + ' ' + unit);
    const sku = document.createElement('span');
    sku.textContent = item.code;
    tr.cells[0].append(sku);
    return tr;
  }));
  if (!el('building').options.length) {
    el('building').replaceChildren(...buildings.map(b => new Option(b.name, b.code)));
    setFloorLimit();
  }
  el('unitList').replaceChildren(...units.map(u =>
    row(u.code, buildings.find(b => b.code === u.buildingCode).name, u.floor, u.sku)));
}
async function run(action) {
  el('error').hidden = true;
  el('supplyMessage').textContent = el('unitMessage').textContent = '';
  const buttons = document.querySelectorAll('button, #outage');
  buttons.forEach(b => b.disabled = true);
  try {
    await action();
    await refresh();
  } catch (error) {
    el('error').textContent = error.message;
    el('error').hidden = false;
    el('outage').checked = state?.outage ?? false;
    el('error').scrollIntoView({ block: 'nearest' });
  } finally {
    buttons.forEach(b => b.disabled = false);
  }
}
el('building').onchange = setFloorLimit;
el('unit').onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const unit = await request('units', {
      buildingCode: el('building').value, floor: el('floor').valueAsNumber, code: el('code').value,
    });
    el('unitMessage').textContent = unit.code + ' planificado en el piso ' + unit.floor + '.';
    el('code').value = '';
  });
};
el('supply').onsubmit = event => {
  event.preventDefault();
  run(async () => {
    await request('supply', { received: el('received').valueAsNumber, outage: state.outage });
    el('supplyMessage').textContent = 'Recepción guardada. El saldo ya está disponible para consulta.';
  });
};
el('outage').onchange = () => run(async () => {
  const { outage } = await request('supply', { received: state.received, outage: el('outage').checked });
  el('supplyMessage').textContent = outage ? 'Consulta de órdenes interrumpida.' : 'Consulta de órdenes restablecida.';
});
el('refresh').onclick = () => run(() => {});
el('refresh').click();
