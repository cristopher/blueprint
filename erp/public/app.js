const el = id => document.getElementById(id);
const fmtNum = n => Number(n).toLocaleString('es-CL', { maximumFractionDigits: 3 });

let state = null;
let editingProductSku = null;
let draftOrderLines = [{ productId: 'SAN-WC-01', quantity: 10, unitPriceClp: '' }];

async function apiCall(resource, method = 'GET', body) {
  const response = await fetch('/console/' + resource, {
    method,
    headers: {
      'X-ERP-Console': '1',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => null);
  if (response.status === 409 && resource === 'units') {
    throw Error('Ese WC ya existe en otro piso del edificio.');
  }
  if (!response.ok) {
    throw Error(payload?.message || 'No se pudo completar la operación. Revisa los datos y vuelve a intentar.');
  }
  return payload;
}

function make(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
  }
  return node;
}

function showNotice(text) {
  const box = el('globalNotice');
  if (!text) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  box.textContent = text;
  box.hidden = false;
}

function statusBadge(status) {
  const map = {
    APROBADO: ['badge badge-approved', 'APROBADO'],
    'PARCIALMENTE RECEPCIONADO': ['badge badge-partial', 'RECEP. PARCIAL'],
    'COMPLETAMENTE RECEPCIONADO': ['badge badge-complete', 'RECEPCIONADO'],
    CERRADO: ['badge badge-closed', 'CERRADO'],
    ANULADO: ['badge badge-cancelled', 'ANULADO'],
  };
  const [cls, text] = map[status] || ['badge badge-closed', status];
  return make('span', { className: cls, title: status }, text);
}

function movementTypeLabel(type) {
  const labels = {
    RECEIPT: 'Recepción OC',
    IN: 'Ingreso (+)',
    OUT: 'Salida (−)',
    ADJUST: 'Ajuste (=)',
    RESERVE: 'Reserva',
    UNRESERVE: 'Libera reserva',
    CREATE: 'Alta SKU',
  };
  return labels[type] || type;
}

function setFloorLimit() {
  const b = state?.buildings.find(item => item.code === el('building').value);
  if (b) el('floor').max = b.floors;
}

function renderOrderDraftLines() {
  const container = el('orderLines');
  const products = state?.products || [];
  if (!draftOrderLines.length) {
    draftOrderLines = [{ productId: products[0]?.code || 'SAN-WC-01', quantity: 1, unitPriceClp: '' }];
  }
  container.replaceChildren(
    ...draftOrderLines.map((line, idx) => {
      if (!products.some(p => p.code === line.productId) && products[0]) {
        line.productId = products[0].code;
      }
      const skuSelect = make(
        'select',
        {
          'aria-label': `Producto línea ${idx + 1}`,
          onChange: e => {
            draftOrderLines[idx].productId = e.target.value;
          },
        },
        ...products.map(p => {
          const opt = new Option(`${p.code} · ${p.name} (${p.unit})`, p.code);
          opt.selected = p.code === line.productId;
          return opt;
        }),
      );
      const qtyInput = make('input', {
        type: 'number',
        min: '0.001',
        step: 'any',
        required: 'required',
        placeholder: 'Cantidad',
        'aria-label': `Cantidad línea ${idx + 1}`,
        value: line.quantity,
        onInput: e => {
          draftOrderLines[idx].quantity = e.target.value;
        },
      });
      const priceInput = make('input', {
        type: 'number',
        min: '0',
        step: '1',
        placeholder: 'Precio CLP (opc.)',
        'aria-label': `Precio unitario línea ${idx + 1}`,
        value: line.unitPriceClp,
        onInput: e => {
          draftOrderLines[idx].unitPriceClp = e.target.value;
        },
      });
      const removeBtn = make(
        'button',
        {
          type: 'button',
          className: 'danger-btn small-btn',
          disabled: draftOrderLines.length <= 1 ? 'disabled' : null,
          title: 'Quitar línea',
          onClick: () => {
            draftOrderLines.splice(idx, 1);
            renderOrderDraftLines();
          },
        },
        'Quitar',
      );
      return make('div', { className: 'line-row' }, skuSelect, qtyInput, priceInput, removeBtn);
    }),
  );
}

function renderOrdersTable() {
  const tbody = el('ordersList');
  const orders = state.orders || [];
  tbody.replaceChildren(
    ...orders.map(order => {
      const isClosed = order.status === 'ANULADO' || order.status === 'CERRADO';
      const hasPending = !isClosed && order.lines.some(l => l.remainingQuantity > 0);

      const linesNode = make(
        'div',
        { className: 'oc-line-list' },
        ...order.lines.map(line =>
          make(
            'div',
            { className: 'oc-line-item' },
            make(
              'span',
              {},
              make('strong', {}, line.productId),
              ` · ${line.productName}`,
            ),
            make(
              'span',
              {},
              `Ped: ${fmtNum(line.quantity)} · Rec: ${fmtNum(line.receivedQuantity)} · `,
              make(
                'strong',
                { className: line.remainingQuantity > 0 ? 'avail-zero' : 'avail-strong' },
                `Saldo: ${fmtNum(line.remainingQuantity)} ${line.unit}`,
              ),
            ),
          ),
        ),
      );

      const actionsCell = make('div', {});
      if (hasPending) {
        for (const line of order.lines.filter(l => l.remainingQuantity > 0)) {
          const qtyInput = make('input', {
            type: 'number',
            min: '0.001',
            max: String(line.remainingQuantity),
            step: 'any',
            value: String(line.remainingQuantity),
            'aria-label': `Recibir ${line.productId} en ${order.poNumber}`,
          });
          const refInput = make('input', {
            type: 'text',
            placeholder: 'N° Guía (opc.)',
            'aria-label': `Guía de recepción ${order.poNumber}`,
          });
          const btnReceive = make(
            'button',
            {
              type: 'button',
              className: 'small-btn',
              onClick: () =>
                run(async () => {
                  const qty = Number(qtyInput.value);
                  await apiCall(`orders/${encodeURIComponent(order.series)}/${order.number}/receive`, 'POST', {
                    mode: 'delta',
                    reference: refInput.value,
                    lines: [{ productId: line.productId, quantity: qty }],
                  });
                  showNotice(
                    `Recepcionadas +${fmtNum(qty)} ${line.unit} de ${line.productId} en ${order.poNumber}. Stock actualizado.`,
                  );
                }),
            },
            `+ Ingresar ${line.productId}`,
          );
          actionsCell.append(make('div', { className: 'receive-inline' }, qtyInput, refInput, btnReceive));
        }
      }

      const statusBtns = make('div', { className: 'oc-actions' });
      if (!isClosed) {
        if (order.lines.length > 1 && hasPending) {
          statusBtns.append(
            make(
              'button',
              {
                type: 'button',
                className: 'secondary small-btn',
                onClick: () =>
                  run(async () => {
                    await apiCall(`orders/${encodeURIComponent(order.series)}/${order.number}/receive`, 'POST', {
                      mode: 'set',
                      reference: 'Recepción completa',
                      lines: order.lines.map(l => ({ productId: l.productId, quantity: l.quantity })),
                    });
                    showNotice(`Orden ${order.poNumber} recepcionada al 100%.`);
                  }),
              },
              'Recibir todo',
            ),
          );
        }
        statusBtns.append(
          make(
            'button',
            {
              type: 'button',
              className: 'secondary small-btn',
              onClick: () =>
                run(async () => {
                  await apiCall(`orders/${encodeURIComponent(order.series)}/${order.number}`, 'PATCH', {
                    status: 'CERRADO',
                  });
                  showNotice(`Orden ${order.poNumber} marcada como CERRADA.`);
                }),
            },
            'Cerrar',
          ),
          make(
            'button',
            {
              type: 'button',
              className: 'danger-btn small-btn',
              onClick: () =>
                run(async () => {
                  await apiCall(`orders/${encodeURIComponent(order.series)}/${order.number}`, 'PATCH', {
                    status: 'ANULADO',
                  });
                  showNotice(`Orden ${order.poNumber} ANULADA (excluida de órdenes activas en Destraba).`);
                }),
            },
            'Anular',
          ),
        );
      } else {
        statusBtns.append(
          make(
            'button',
            {
              type: 'button',
              className: 'secondary small-btn',
              onClick: () =>
                run(async () => {
                  await apiCall(`orders/${encodeURIComponent(order.series)}/${order.number}`, 'PATCH', {
                    status: 'OPEN',
                  });
                  showNotice(`Orden ${order.poNumber} reabierta.`);
                }),
            },
            'Reabrir OC',
          ),
        );
      }
      actionsCell.append(statusBtns);

      return make(
        'tr',
        {},
        make(
          'td',
          {},
          make('strong', {}, order.poNumber),
          order.notes ? make('span', { className: 'sku-sub' }, order.notes) : null,
        ),
        make(
          'td',
          {},
          order.providerName,
          make('span', { className: 'sku-sub' }, `Centro: ${order.businessCenterId}`),
        ),
        make('td', {}, statusBadge(order.status)),
        make('td', {}, linesNode),
        make('td', {}, actionsCell),
      );
    }),
  );
}

function startEditProduct(item) {
  editingProductSku = item.code;
  el('productFormTitle').textContent = `Editar producto ${item.code}`;
  el('prodCode').value = item.code;
  el('prodCode').disabled = true;
  el('prodName').value = item.name;
  if (!Array.from(el('prodUnit').options).some(o => o.value === item.unit)) {
    el('prodUnit').append(new Option(item.unit, item.unit));
  }
  el('prodUnit').value = item.unit;
  el('prodStock').value = item.stock;
  el('prodReserved').value = item.reservedStock;
  el('prodSubmitBtn').textContent = 'Guardar cambios';
  el('prodCancelEdit').hidden = false;
  el('prodName').focus();
}

function cancelEditProduct() {
  editingProductSku = null;
  el('productFormTitle').textContent = 'Crear nuevo producto en catálogo';
  el('prodCode').disabled = false;
  el('prodCode').value = '';
  el('prodName').value = '';
  el('prodStock').value = '0';
  el('prodReserved').value = '0';
  el('prodSubmitBtn').textContent = 'Crear producto';
  el('prodCancelEdit').hidden = true;
}

function renderWarehouseTable() {
  const tbody = el('items');
  tbody.replaceChildren(
    ...state.products.map(item => {
      const unitLabel = item.unit === 'unidad' && item.availableStock !== 1 ? 'unidades' : item.unit;
      const actions = make(
        'div',
        { className: 'row-actions' },
        make(
          'button',
          {
            type: 'button',
            className: 'secondary small-btn',
            onClick: () => {
              el('movSku').value = item.code;
              el('movQty').focus();
              el('movQty').select();
            },
          },
          'Mover stock',
        ),
        make(
          'button',
          {
            type: 'button',
            className: 'secondary small-btn',
            onClick: () => startEditProduct(item),
          },
          'Editar',
        ),
        make(
          'button',
          {
            type: 'button',
            className: 'danger-btn small-btn',
            onClick: () =>
              run(async () => {
                await apiCall('products/' + encodeURIComponent(item.code), 'DELETE');
                if (editingProductSku === item.code) cancelEditProduct();
                showNotice(`Producto ${item.code} eliminado del catálogo.`);
              }),
          },
          'Eliminar',
        ),
      );

      return make(
        'tr',
        {},
        make('td', {}, item.name, make('span', { className: 'sku-sub' }, item.code)),
        make('td', {}, item.unit),
        make('td', { className: 'num' }, fmtNum(item.stock)),
        make('td', { className: 'num' }, fmtNum(item.reservedStock)),
        make(
          'td',
          { className: 'num ' + (item.availableStock > 0 ? 'avail-strong' : 'avail-zero') },
          `${fmtNum(item.availableStock)} ${unitLabel}`,
        ),
        make('td', {}, actions),
      );
    }),
  );
}

function renderMovements() {
  const tbody = el('movementsList');
  const rows = state.movements || [];
  if (!rows.length) {
    tbody.replaceChildren(
      make('tr', {}, make('td', { colspan: '6' }, 'Sin movimientos registrados todavía.')),
    );
    return;
  }
  tbody.replaceChildren(
    ...rows.slice(0, 15).map(m => {
      const sign = m.quantity > 0 ? '+' : '';
      return make(
        'tr',
        {},
        make('td', {}, new Date(m.timestamp).toLocaleString('es-CL')),
        make('td', {}, movementTypeLabel(m.type)),
        make('td', {}, make('strong', {}, m.sku)),
        make('td', { className: 'num' }, `${sign}${fmtNum(m.quantity)}`),
        make(
          'td',
          { className: 'num' },
          `${fmtNum(m.resultingStock)} (res: ${fmtNum(m.resultingReserved || 0)})`,
        ),
        make('td', {}, m.note || '—'),
      );
    }),
  );
}

function renderUnitsAndSuppliers() {
  const { units, buildings, suppliers } = state;
  el('unitList').replaceChildren(
    ...units.map(u =>
      make(
        'tr',
        {},
        make('td', {}, make('strong', {}, u.code)),
        make('td', {}, buildings.find(b => b.code === u.buildingCode)?.name || u.buildingCode),
        make('td', {}, u.floor),
        make('td', {}, u.sku),
        make(
          'td',
          { className: 'num' },
          make(
            'button',
            {
              type: 'button',
              className: 'danger-btn small-btn',
              onClick: () =>
                run(async () => {
                  await apiCall(
                    `units/${encodeURIComponent(u.buildingCode)}/${encodeURIComponent(u.code)}`,
                    'DELETE',
                  );
                  showNotice(`Unidad ${u.code} eliminada.`);
                }),
            },
            'Quitar',
          ),
        ),
      ),
    ),
  );

  el('suppliersList').replaceChildren(
    ...(suppliers || []).map(s =>
      make(
        'tr',
        {},
        make('td', {}, make('strong', {}, s.name)),
        make(
          'td',
          {},
          s.rut || 'Sin RUT',
          s.specialty ? make('span', { className: 'sku-sub' }, s.specialty) : null,
        ),
        make('td', {}, s.phone || s.email || '—'),
        make(
          'td',
          { className: 'num' },
          make(
            'button',
            {
              type: 'button',
              className: 'danger-btn small-btn',
              onClick: () =>
                run(async () => {
                  await apiCall('suppliers/' + encodeURIComponent(s.id), 'DELETE');
                  showNotice(`Proveedor ${s.name} eliminado.`);
                }),
            },
            'Eliminar',
          ),
        ),
      ),
    ),
  );
}

async function refresh() {
  state = await apiCall('state');
  const { received, order, outage, products, orders, buildings, suppliers, movements } = state;

  // Header status & KPIs
  const badge = el('apiStatusBadge');
  badge.textContent = outage ? 'API Interrumpida (HTTP 503)' : 'API Defontana Operativa';
  badge.className = 'status-pill ' + (outage ? 'down' : 'ok');

  const openOrders = orders.filter(o => o.status !== 'ANULADO' && o.status !== 'CERRADO');
  const pendingUnits = openOrders.reduce(
    (sum, o) => sum + o.lines.reduce((acc, l) => acc + l.remainingQuantity, 0),
    0,
  );
  el('kpiSkus').textContent = products.length;
  el('kpiOpenOrders').textContent = openOrders.length;
  el('kpiPendingUnits').textContent = fmtNum(pendingUnits);
  el('kpiMovements').textContent = movements.length;

  // Quick OC-412 controls
  el('received').max = order.quantity;
  el('received').value = received;
  el('outage').checked = outage;
  const prog = document.querySelector('progress');
  prog.max = order.quantity;
  prog.value = received;
  el('count').textContent = received + ' de ' + order.quantity + ' recibidos';
  el('balance').textContent = (order.quantity - received) + ' pendientes';

  // Populate selects preserving current selections
  const prevMovSku = el('movSku').value;
  el('movSku').replaceChildren(
    ...products.map(p => new Option(`${p.code} · ${p.name} (disp: ${fmtNum(p.availableStock)} ${p.unit})`, p.code)),
  );
  if (products.some(p => p.code === prevMovSku)) el('movSku').value = prevMovSku;

  const prevSup = el('orderSupplierSelect').value;
  const supOptions = (suppliers || []).map(s => new Option(s.name, s.name));
  supOptions.push(new Option('+ Otro proveedor nuevo…', '__custom__'));
  el('orderSupplierSelect').replaceChildren(...supOptions);
  if (prevSup && Array.from(el('orderSupplierSelect').options).some(o => o.value === prevSup)) {
    el('orderSupplierSelect').value = prevSup;
  }
  el('customSupplierWrap').hidden = el('orderSupplierSelect').value !== '__custom__';
  el('orderNumber').value = state.nextOrderNumber;

  if (!el('building').options.length) {
    el('building').replaceChildren(...buildings.map(b => new Option(b.name, b.code)));
    setFloorLimit();
  }

  renderOrderDraftLines();
  renderOrdersTable();
  renderWarehouseTable();
  renderMovements();
  renderUnitsAndSuppliers();
}

async function run(action) {
  el('error').hidden = true;
  el('supplyMessage').textContent = '';
  el('unitMessage').textContent = '';
  const controls = document.querySelectorAll('button, #outage');
  controls.forEach(b => (b.disabled = true));
  try {
    await action();
    await refresh();
  } catch (error) {
    showNotice('');
    el('error').textContent = error.message;
    el('error').hidden = false;
    el('outage').checked = state?.outage ?? false;
    el('error').scrollIntoView({ block: 'nearest' });
  } finally {
    controls.forEach(b => (b.disabled = false));
    if (draftOrderLines.length <= 1) {
      const firstRemove = el('orderLines').querySelector('.danger-btn');
      if (firstRemove) firstRemove.disabled = true;
    }
  }
}

// Event bindings
el('building').addEventListener('change', setFloorLimit);

el('orderSupplierSelect').addEventListener('change', () => {
  const isCustom = el('orderSupplierSelect').value === '__custom__';
  el('customSupplierWrap').hidden = !isCustom;
  if (isCustom) el('orderSupplierCustom').focus();
});

el('addOrderLine').addEventListener('click', () => {
  const defaultSku = state?.products[0]?.code || 'SAN-WC-01';
  draftOrderLines.push({ productId: defaultSku, quantity: 1, unitPriceClp: '' });
  renderOrderDraftLines();
});

el('orderForm').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    const providerName =
      el('orderSupplierSelect').value === '__custom__'
        ? el('orderSupplierCustom').value.trim()
        : el('orderSupplierSelect').value;
    const created = await apiCall('orders', 'POST', {
      series: 'OC',
      number: Number(el('orderNumber').value),
      providerName,
      businessCenterId: el('orderCenter').value.trim(),
      notes: el('orderNotes').value.trim(),
      lines: draftOrderLines.map(l => ({
        productId: l.productId,
        quantity: Number(l.quantity),
        unitPriceClp: l.unitPriceClp === '' ? 0 : Number(l.unitPriceClp),
      })),
    });
    draftOrderLines = [{ productId: state?.products[0]?.code || 'SAN-WC-01', quantity: 10, unitPriceClp: '' }];
    el('orderNotes').value = '';
    el('orderSupplierCustom').value = '';
    showNotice(`Orden de compra ${created.poNumber} emitida para ${created.providerName}.`);
  });
});

el('movementForm').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    const res = await apiCall('inventory/movements', 'POST', {
      sku: el('movSku').value,
      type: el('movType').value,
      quantity: Number(el('movQty').value),
      note: el('movNote').value.trim(),
    });
    el('movNote').value = '';
    showNotice(
      `Stock de ${res.product.code} actualizado: físico ${fmtNum(res.product.stock)}, reservado ${fmtNum(res.product.reservedStock)}, disponible ${fmtNum(res.product.availableStock)} ${res.product.unit}.`,
    );
  });
});

el('prodCancelEdit').addEventListener('click', cancelEditProduct);

el('productForm').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    if (editingProductSku) {
      const updated = await apiCall('products/' + encodeURIComponent(editingProductSku), 'PATCH', {
        name: el('prodName').value.trim(),
        unit: el('prodUnit').value,
        stock: Number(el('prodStock').value),
        reservedStock: Number(el('prodReserved').value),
        note: 'Edición desde maestro de catálogo',
      });
      cancelEditProduct();
      showNotice(`Producto ${updated.code} actualizado (${fmtNum(updated.availableStock)} ${updated.unit} disponibles).`);
    } else {
      const created = await apiCall('products', 'POST', {
        code: el('prodCode').value.trim().toUpperCase(),
        name: el('prodName').value.trim(),
        unit: el('prodUnit').value,
        stock: Number(el('prodStock').value),
        reservedStock: Number(el('prodReserved').value),
      });
      cancelEditProduct();
      showNotice(`Producto ${created.code} (${created.name}) creado en bodega BOD-CORD.`);
    }
  });
});

el('supplierForm').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    const sup = await apiCall('suppliers', 'POST', {
      name: el('supName').value.trim(),
      rut: el('supRut').value.trim(),
      specialty: el('supSpecialty').value.trim(),
      phone: el('supPhone').value.trim(),
    });
    el('supName').value = '';
    el('supRut').value = '';
    el('supSpecialty').value = '';
    el('supPhone').value = '';
    showNotice(`Proveedor "${sup.name}" registrado.`);
  });
});

el('unit').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    showNotice('');
    const unit = await apiCall('units', 'PUT', {
      buildingCode: el('building').value,
      floor: el('floor').valueAsNumber,
      code: el('code').value,
    });
    el('unitMessage').textContent = unit.code + ' planificado en el piso ' + unit.floor + '.';
    el('code').value = '';
  });
});

el('supply').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    showNotice('');
    await apiCall('supply', 'PUT', {
      received: el('received').valueAsNumber,
      outage: state.outage,
    });
    el('supplyMessage').textContent = 'Recepción guardada. El saldo ya está disponible para consulta.';
  });
});

el('outage').addEventListener('change', () =>
  run(async () => {
    showNotice('');
    const { outage } = await apiCall('outage', 'PATCH', { outage: el('outage').checked });
    el('supplyMessage').textContent = outage
      ? 'Consulta de órdenes interrumpida.'
      : 'Consulta de órdenes restablecida.';
  }),
);

el('refresh').addEventListener('click', () =>
  run(async () => {
    showNotice('');
  }),
);

el('resetDemo').addEventListener('click', () =>
  run(async () => {
    await apiCall('reset', 'POST');
    cancelEditProduct();
    showNotice('Catálogo, existencias y OC-412 restaurados al estado inicial de Cordillera.');
  }),
);

el('refresh').click();
