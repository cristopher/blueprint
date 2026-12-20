const http = require('node:http');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const company = 'ANDES';
const center = 'CORD-01';
const storage = 'BOD-CORD';
const defaultProviderName = 'Sanitarios del Pacífico S.A.';
const buildings = [
  { code: 'ED-N', name: 'Edificio Norte', floors: 7 },
  { code: 'ED-S', name: 'Edificio Sur', floors: 7 },
];

function normKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function roundQty(n) {
  return Math.round(Number(n) * 1000) / 1000;
}

function validQty(n, allowZero = true) {
  return typeof n === 'number' && Number.isFinite(n) && (allowZero ? n >= 0 : n > 0);
}

function computeOrderStatus(lines, explicitStatus) {
  if (explicitStatus === 'ANULADO' || explicitStatus === 'CERRADO') return explicitStatus;
  const totalReceived = lines.reduce((acc, l) => acc + l.receivedQuantity, 0);
  const allComplete = lines.length > 0 && lines.every(l => l.receivedQuantity >= l.quantity);
  if (allComplete) return 'COMPLETAMENTE RECEPCIONADO';
  if (totalReceived > 0) return 'PARCIALMENTE RECEPCIONADO';
  return 'APROBADO';
}

function createInitialState() {
  const now = '2026-12-19T12:00:00.000Z';
  return {
    outage: false,
    nextOrderNumber: 413,
    warehouses: [
      { businessCenterId: center, code: storage, name: `Bodega ${center}`, createdAt: now },
    ],
    suppliers: [
      {
        id: 'sup-sanitarios',
        name: defaultProviderName,
        rut: '76.412.890-3',
        specialty: 'Sanitarios y Grifería',
        phone: '+56982341100',
        email: 'despachos@sanitariospacifico.cl',
      },
      {
        id: 'sup-aceros',
        name: 'Aceros Cordillera SpA',
        rut: '76.890.112-K',
        specialty: 'Enfierradura y Estructuras',
        phone: '+56976542210',
        email: 'ventas@aceroscordillera.cl',
      },
      {
        id: 'sup-ferreteria',
        name: 'Ferretería Industrial Maipo Ltda.',
        rut: '77.210.450-1',
        specialty: 'Herramientas y Equipos',
        phone: '+56965120098',
        email: 'obras@ferreteriamaipo.cl',
      },
    ],
    products: [
      { code: 'SAN-WC-01', name: 'WC Cerámico Completo', unit: 'unidad', stock: 5, reservedStock: 0, updatedAt: now },
      { code: 'HER-TAL-01', name: 'Taladro Percutor Industrial', unit: 'unidad', stock: 1, reservedStock: 0, updatedAt: now },
      { code: 'MAT-FIERRO-A630', name: 'Acero A630-420H', unit: 'kg', stock: 12000, reservedStock: 0, updatedAt: now },
    ],
    orders: [
      {
        number: 412,
        series: 'OC',
        providerName: defaultProviderName,
        businessCenterId: center,
        closedStatus: null,
        notes: 'Abastecimiento artefactos sanitarios Edificio Norte y Sur',
        createdAt: now,
        lines: [
          { productId: 'SAN-WC-01', quantity: 20, receivedQuantity: 5, unitPriceClp: 89500 },
        ],
      },
    ],
    units: [
      { buildingCode: 'ED-N', floor: 4, code: 'WC-401', sku: 'SAN-WC-01' },
    ],
    movements: [
      {
        id: 'mov-seed-1',
        timestamp: now,
        type: 'RECEIPT',
        sku: 'SAN-WC-01',
        quantity: 5,
        resultingStock: 5,
        resultingReserved: 0,
        note: 'Recepción inicial OC-412 (5 de 20 unidades)',
      },
    ],
  };
}

function hydrateState(raw) {
  const base = createInitialState();
  if (!raw || typeof raw !== 'object') return base;
  // Migrate legacy { received, outage, units } state seamlessly
  if (!Array.isArray(raw.products) || !Array.isArray(raw.orders)) {
    const received = Number.isInteger(raw.received) && raw.received >= 0 && raw.received <= 20 ? raw.received : 5;
    base.outage = Boolean(raw.outage);
    base.products[0].stock = received;
    base.orders[0].lines[0].receivedQuantity = received;
    if (Array.isArray(raw.units)) {
      base.units = raw.units.map(u => ({
        buildingCode: u.buildingCode,
        floor: u.floor,
        code: u.code,
        sku: u.sku || 'SAN-WC-01',
      }));
    }
    return base;
  }
  const products = raw.products.map(p => {
    const stock = validQty(p.stock) ? roundQty(p.stock) : 0;
    const reserved = validQty(p.reservedStock) ? Math.min(stock, roundQty(p.reservedStock)) : 0;
    return {
      code: String(p.code).trim(),
      name: String(p.name).trim(),
      unit: String(p.unit).trim(),
      stock,
      reservedStock: reserved,
      updatedAt: p.updatedAt || new Date().toISOString(),
    };
  });
  const orders = raw.orders.map(o => ({
    number: Number(o.number),
    series: String(o.series || 'OC').trim(),
    providerName: String(o.providerName || defaultProviderName).trim(),
    businessCenterId: String(o.businessCenterId || center).trim(),
    closedStatus: o.closedStatus === 'ANULADO' || o.closedStatus === 'CERRADO' ? o.closedStatus : null,
    notes: String(o.notes || '').trim(),
    createdAt: o.createdAt || new Date().toISOString(),
    lines: (Array.isArray(o.lines) ? o.lines : []).map(l => {
      const quantity = validQty(l.quantity, false) ? roundQty(l.quantity) : 1;
      const receivedQuantity = validQty(l.receivedQuantity) ? Math.min(quantity, roundQty(l.receivedQuantity)) : 0;
      return {
        productId: String(l.productId).trim(),
        quantity,
        receivedQuantity,
        unitPriceClp: validQty(l.unitPriceClp) ? Math.round(l.unitPriceClp) : 0,
      };
    }),
  }));
  const maxOrderNum = orders.reduce((max, o) => Math.max(max, o.number || 412), 412);
  const warehouses = Array.isArray(raw.warehouses) && raw.warehouses.length
    ? raw.warehouses.map((w) => ({
        businessCenterId: String(w.businessCenterId || '').trim().toUpperCase(),
        code: String(w.code || `BOD-${w.businessCenterId || ''}`).trim().toUpperCase(),
        name: String(w.name || `Bodega ${w.businessCenterId || ''}`).trim(),
        createdAt: w.createdAt || new Date().toISOString(),
      })).filter((w) => w.businessCenterId)
    : base.warehouses;
  return {
    outage: Boolean(raw.outage),
    nextOrderNumber: Math.max(Number(raw.nextOrderNumber) || 413, maxOrderNum + 1),
    warehouses,
    suppliers: Array.isArray(raw.suppliers) && raw.suppliers.length ? raw.suppliers : base.suppliers,
    products,
    orders,
    units: Array.isArray(raw.units) ? raw.units : base.units,
    movements: Array.isArray(raw.movements) ? raw.movements.slice(0, 100) : [],
  };
}

function presentState(state) {
  const productBySku = new Map(state.products.map(p => [p.code, p]));
  const products = state.products.map(p => ({
    ...p,
    availableStock: roundQty(p.stock - p.reservedStock),
  }));
  const orders = state.orders.map(o => {
    const status = computeOrderStatus(o.lines, o.closedStatus);
    const lines = o.lines.map(l => {
      const prod = productBySku.get(l.productId);
      return {
        ...l,
        productName: prod?.name || l.productId,
        unit: prod?.unit || 'unidad',
        remainingQuantity: roundQty(l.quantity - l.receivedQuantity),
      };
    });
    return {
      ...o,
      poNumber: `${o.series}-${o.number}`,
      status,
      lines,
    };
  });

  // Legacy summary fields for OC-412 compatibility
  const oc412 = orders.find(o => o.series === 'OC' && o.number === 412);
  const wcLine = oc412?.lines.find(l => l.productId === 'SAN-WC-01') || oc412?.lines[0];
  const received = wcLine ? wcLine.receivedQuantity : 0;
  const legacyOrder = {
    number: oc412?.number ?? 412,
    series: oc412?.series ?? 'OC',
    supplier: oc412?.providerName ?? defaultProviderName,
    sku: wcLine?.productId ?? 'SAN-WC-01',
    quantity: wcLine?.quantity ?? 20,
  };

  return {
    company,
    center,
    storage,
    outage: state.outage,
    nextOrderNumber: state.nextOrderNumber,
    buildings,
    received,
    order: legacyOrder,
    items: products,
    products,
    orders,
    suppliers: state.suppliers,
    units: state.units,
    movements: state.movements.slice(0, 50),
  };
}

function send(res, status, data = { success: false }) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function fail(res, status, message) {
  return send(res, status, { success: false, message });
}

async function readBody(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 32768) return null;
  }
  if (!text) return {};
  try { return JSON.parse(text); } catch { return null; }
}

function recordMovement(movements, entry) {
  return [
    {
      id: 'mov-' + randomUUID().slice(0, 8),
      timestamp: new Date().toISOString(),
      ...entry,
    },
    ...movements,
  ].slice(0, 100);
}

function createErp({ file, env = process.env } = {}) {
  const credentials = {
    Client: env.ERP_CLIENT || 'destraba-demo',
    Company: company,
    User: env.ERP_USER || 'simulator',
    Password: env.ERP_PASSWORD || 'fixture-only',
  };
  let state = hydrateState(
    file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null,
  );

  function save(next) {
    const normalizedState = hydrateState(next);
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(normalizedState, null, 2));
      fs.renameSync(tmp, file);
    }
    state = normalizedState;
  }

  // All reads on one short-lived integration token see a coherent snapshot.
  const sessions = new Map();
  const assets = new Map([
    ['/', 'index.html'],
    ['/app.js', 'app.js'],
    ['/app.css', 'app.css'],
  ]);

  async function handleConsole(req, res, pathname) {
    const origin = req.headers.origin;
    const host = req.headers.host;
    const sameOrigin = !origin || origin === 'http://' + host || origin === 'https://' + host;
    if (req.headers['x-erp-console'] !== '1' || !sameOrigin) {
      return fail(res, 403, 'Acceso permitido solo desde la consola del ERP.');
    }

    const method = req.method;
    if (method === 'GET' && pathname === '/console/state') {
      return send(res, 200, presentState(state));
    }

    if (method === 'POST' && pathname === '/console/reset') {
      const fresh = createInitialState();
      save(fresh);
      return send(res, 200, presentState(state));
    }

    const input = method === 'DELETE' ? {} : await readBody(req);
    if (input === null) return fail(res, 400, 'Cuerpo JSON inválido.');

    // Create a warehouse for a business center (used when a project/obra is created).
    if (method === 'POST' && pathname === '/console/warehouses') {
      const businessCenterId = String(input.businessCenterId || '').trim().toUpperCase();
      if (!businessCenterId) return fail(res, 400, 'Indica el centro de negocio.');
      const name = String(input.name || `Bodega ${businessCenterId}`).trim();
      const code = String(input.code || `BOD-${businessCenterId}`).trim().toUpperCase();
      const existing = (state.warehouses || []).find((w) => w.businessCenterId === businessCenterId);
      if (existing) return send(res, 200, { ok: true, warehouse: existing, existed: true });
      const warehouse = { businessCenterId, code, name, createdAt: new Date().toISOString() };
      save({ ...state, warehouses: [...(state.warehouses || []), warehouse] });
      return send(res, 201, { ok: true, warehouse: state.warehouses.find((w) => w.businessCenterId === businessCenterId), existed: false });
    }

    // Toggle or update outage independently
    if (method === 'PATCH' && pathname === '/console/outage') {
      if (typeof input.outage !== 'boolean') {
        return fail(res, 400, 'Indica el estado booleano de disponibilidad.');
      }
      save({ ...state, outage: input.outage });
      return send(res, 200, { outage: state.outage });
    }

    // Legacy / quick OC-412 receipt + outage control (used by QA & quick card)
    if (pathname === '/console/supply') {
      if (method !== 'PUT') return fail(res, 405, 'Método no permitido.');
      const { received, outage } = input;
      const oc412 = state.orders.find(o => o.series === 'OC' && o.number === 412);
      const line = oc412?.lines.find(l => l.productId === 'SAN-WC-01') || oc412?.lines[0];
      const maxQty = line ? line.quantity : 20;
      if (
        !Number.isInteger(received) ||
        received < 0 ||
        received > maxQty ||
        typeof outage !== 'boolean'
      ) {
        return fail(res, 400, `Ingresa un entero entre 0 y ${maxQty}.`);
      }
      const prevReceived = line ? line.receivedQuantity : 0;
      const delta = roundQty(received - prevReceived);
      const sku = line ? line.productId : 'SAN-WC-01';

      const products = state.products.map(p => {
        if (p.code !== sku) return p;
        const nextStock = Math.max(0, roundQty(p.stock + delta));
        return {
          ...p,
          stock: nextStock,
          reservedStock: Math.min(p.reservedStock, nextStock),
          updatedAt: new Date().toISOString(),
        };
      });
      const orders = state.orders.map(o => {
        if (!(o.series === 'OC' && o.number === 412)) return o;
        return {
          ...o,
          closedStatus: null,
          lines: o.lines.map((l, idx) =>
            (l.productId === sku || idx === 0) ? { ...l, receivedQuantity: received } : l,
          ),
        };
      });
      const updatedProd = products.find(p => p.code === sku);
      const movements = delta !== 0 && updatedProd
        ? recordMovement(state.movements, {
            type: 'RECEIPT',
            sku,
            quantity: delta,
            resultingStock: updatedProd.stock,
            resultingReserved: updatedProd.reservedStock,
            note: `Actualización recepción OC-412 (${received} de ${maxQty} recibidos)`,
          })
        : state.movements;

      save({ ...state, outage, products, orders, movements });
      return send(res, 200, { received, outage });
    }

    // Create / delete construction units by building
    if (pathname === '/console/units') {
      if (method !== 'PUT' && method !== 'POST') return fail(res, 405, 'Método no permitido.');
      const { buildingCode, floor, code } = input;
      const sku = input.sku === undefined ? 'SAN-WC-01' : String(input.sku).trim();
      const building = buildings.find(b => b.code === buildingCode);
      if (
        !building ||
        !Number.isInteger(floor) ||
        floor < 1 ||
        floor > building.floors ||
        typeof code !== 'string' ||
        !/^WC-[0-9]{1,6}$/.test(code) ||
        !state.products.some(p => p.code === sku)
      ) {
        return fail(res, 400, 'Verifica edificio, piso válido, código WC- y SKU existente.');
      }
      const previous = state.units.find(u => u.buildingCode === buildingCode && u.code === code);
      if (previous) {
        return previous.floor === floor && previous.sku === sku
          ? send(res, 200, previous)
          : fail(res, 409, 'Ese código ya está asignado a otro piso o SKU en este edificio.');
      }
      const unit = { buildingCode, floor, code, sku };
      save({ ...state, units: [...state.units, unit] });
      return send(res, 201, unit);
    }

    const deleteUnitMatch = pathname.match(/^\/console\/units\/([^/]+)\/([^/]+)$/);
    if (deleteUnitMatch) {
      if (method !== 'DELETE') return fail(res, 405, 'Método no permitido.');
      const bCode = decodeURIComponent(deleteUnitMatch[1]);
      const uCode = decodeURIComponent(deleteUnitMatch[2]);
      const nextUnits = state.units.filter(u => !(u.buildingCode === bCode && u.code === uCode));
      if (nextUnits.length === state.units.length) return fail(res, 404, 'Unidad no encontrada.');
      save({ ...state, units: nextUnits });
      return send(res, 200, { ok: true });
    }

    // Products CRUD & Stock management
    if (pathname === '/console/products') {
      if (method !== 'POST') return fail(res, 405, 'Método no permitido.');
      const code = String(input.code || '').trim().toUpperCase();
      const name = String(input.name || '').trim();
      const unit = String(input.unit || '').trim();
      const stock = input.stock === undefined ? 0 : Number(input.stock);
      const reservedStock = input.reservedStock === undefined ? 0 : Number(input.reservedStock);

      if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(code)) {
        return fail(res, 400, 'El SKU debe tener entre 2 y 40 caracteres (letras, números, guiones o puntos).');
      }
      if (!name || name.length > 120) {
        return fail(res, 400, 'Ingresa un nombre de producto válido (máx. 120 caracteres).');
      }
      if (!unit || unit.length > 24) {
        return fail(res, 400, 'Ingresa una unidad de medida válida (ej. unidad, kg, m2, saco).');
      }
      if (!validQty(stock) || !validQty(reservedStock) || reservedStock > stock) {
        return fail(res, 400, 'El stock debe ser >= 0 y la reserva no puede superar el stock físico.');
      }
      if (state.products.some(p => normKey(p.code) === normKey(code))) {
        return fail(res, 409, `Ya existe un producto con el código ${code} en el catálogo.`);
      }

      const now = new Date().toISOString();
      const product = {
        code,
        name,
        unit,
        stock: roundQty(stock),
        reservedStock: roundQty(reservedStock),
        updatedAt: now,
      };
      const movements = product.stock > 0
        ? recordMovement(state.movements, {
            type: 'CREATE',
            sku: code,
            quantity: product.stock,
            resultingStock: product.stock,
            resultingReserved: product.reservedStock,
            note: `Alta de producto en bodega ${storage}`,
          })
        : state.movements;

      save({ ...state, products: [...state.products, product], movements });
      return send(res, 201, { ...product, availableStock: roundQty(product.stock - product.reservedStock) });
    }

    const productMatch = pathname.match(/^\/console\/products\/([^/]+)$/);
    if (productMatch) {
      const targetSku = decodeURIComponent(productMatch[1]);
      const existing = state.products.find(p => p.code === targetSku);
      if (!existing) return fail(res, 404, `Producto ${targetSku} no encontrado.`);

      if (method === 'PATCH') {
        const name = input.name !== undefined ? String(input.name).trim() : existing.name;
        const unit = input.unit !== undefined ? String(input.unit).trim() : existing.unit;
        const stock = input.stock !== undefined ? Number(input.stock) : existing.stock;
        const reservedStock = input.reservedStock !== undefined ? Number(input.reservedStock) : existing.reservedStock;
        const note = String(input.note || 'Ajuste directo de maestro / existencias').trim();

        if (!name || name.length > 120 || !unit || unit.length > 24) {
          return fail(res, 400, 'Nombre o unidad inválidos.');
        }
        if (!validQty(stock) || !validQty(reservedStock) || reservedStock > stock) {
          return fail(res, 400, 'Stock inválido: el stock reservado no puede superar el stock físico.');
        }

        const updated = {
          ...existing,
          name,
          unit,
          stock: roundQty(stock),
          reservedStock: roundQty(reservedStock),
          updatedAt: new Date().toISOString(),
        };
        const changedQty = updated.stock !== existing.stock || updated.reservedStock !== existing.reservedStock;
        const movements = changedQty
          ? recordMovement(state.movements, {
              type: 'ADJUST',
              sku: existing.code,
              quantity: roundQty(updated.stock - existing.stock),
              resultingStock: updated.stock,
              resultingReserved: updated.reservedStock,
              note,
            })
          : state.movements;

        save({
          ...state,
          products: state.products.map(p => (p.code === targetSku ? updated : p)),
          movements,
        });
        return send(res, 200, { ...updated, availableStock: roundQty(updated.stock - updated.reservedStock) });
      }

      if (method === 'DELETE') {
        if (state.products.length <= 1) {
          return fail(res, 409, 'La bodega debe conservar al menos un artículo en catálogo.');
        }
        const usedInOrder = state.orders.find(o => o.lines.some(l => l.productId === targetSku));
        if (usedInOrder) {
          return fail(
            res,
            409,
            `No se puede eliminar ${targetSku}: está asociado a la orden ${usedInOrder.series}-${usedInOrder.number}.`,
          );
        }
        const usedInUnit = state.units.find(u => u.sku === targetSku);
        if (usedInUnit) {
          return fail(
            res,
            409,
            `No se puede eliminar ${targetSku}: está asignado a la unidad ${usedInUnit.code}.`,
          );
        }
        save({
          ...state,
          products: state.products.filter(p => p.code !== targetSku),
        });
        return send(res, 200, { ok: true });
      }

      return fail(res, 405, 'Método no permitido.');
    }

    // Inventory Kardex Movements (IN, OUT, ADJUST, RESERVE, UNRESERVE)
    if (pathname === '/console/inventory/movements') {
      if (method !== 'POST') return fail(res, 405, 'Método no permitido.');
      const sku = String(input.sku || '').trim();
      const type = String(input.type || '').trim().toUpperCase();
      const qty = Number(input.quantity);
      const note = String(input.note || '').trim();

      const prod = state.products.find(p => p.code === sku);
      if (!prod) return fail(res, 404, `Producto ${sku} no existe en bodega.`);
      if (!['IN', 'OUT', 'ADJUST', 'RESERVE', 'UNRESERVE'].includes(type)) {
        return fail(res, 400, 'Tipo de movimiento inválido.');
      }
      if (!validQty(qty, type === 'ADJUST')) {
        return fail(res, 400, 'Ingresa una cantidad numérica válida.');
      }

      let nextStock = prod.stock;
      let nextReserved = prod.reservedStock;
      let signedQty = roundQty(qty);

      if (type === 'IN') {
        nextStock = roundQty(prod.stock + qty);
      } else if (type === 'OUT') {
        if (roundQty(prod.stock - qty) < prod.reservedStock) {
          return fail(
            res,
            409,
            `Stock disponible insuficiente (${roundQty(prod.stock - prod.reservedStock)} ${prod.unit} libres, ${prod.reservedStock} reservados).`,
          );
        }
        nextStock = roundQty(prod.stock - qty);
        signedQty = -roundQty(qty);
      } else if (type === 'ADJUST') {
        if (roundQty(qty) < prod.reservedStock) {
          return fail(
            res,
            409,
            `El nuevo stock físico (${qty}) no puede ser menor al stock reservado actual (${prod.reservedStock}).`,
          );
        }
        signedQty = roundQty(qty - prod.stock);
        nextStock = roundQty(qty);
      } else if (type === 'RESERVE') {
        if (roundQty(prod.reservedStock + qty) > prod.stock) {
          return fail(
            res,
            409,
            `No puedes reservar más que el stock libre (${roundQty(prod.stock - prod.reservedStock)} ${prod.unit}).`,
          );
        }
        nextReserved = roundQty(prod.reservedStock + qty);
      } else if (type === 'UNRESERVE') {
        if (roundQty(prod.reservedStock - qty) < 0) {
          return fail(res, 409, `Solo hay ${prod.reservedStock} ${prod.unit} reservados actualmente.`);
        }
        nextReserved = roundQty(prod.reservedStock - qty);
        signedQty = -roundQty(qty);
      }

      const defaultNotes = {
        IN: 'Ingreso manual a bodega',
        OUT: 'Salida de material a terreno',
        ADJUST: 'Ajuste por conteo físico',
        RESERVE: 'Reserva de stock para partida',
        UNRESERVE: 'Liberación de reserva en bodega',
      };
      const updated = {
        ...prod,
        stock: nextStock,
        reservedStock: nextReserved,
        updatedAt: new Date().toISOString(),
      };
      const movements = recordMovement(state.movements, {
        type,
        sku,
        quantity: signedQty,
        resultingStock: nextStock,
        resultingReserved: nextReserved,
        note: note || defaultNotes[type],
      });

      save({
        ...state,
        products: state.products.map(p => (p.code === sku ? updated : p)),
        movements,
      });
      return send(res, 201, {
        product: { ...updated, availableStock: roundQty(updated.stock - updated.reservedStock) },
        movement: movements[0],
      });
    }

    // Purchase Orders: Create new OC
    if (pathname === '/console/orders') {
      if (method !== 'POST') return fail(res, 405, 'Método no permitido.');
      const series = String(input.series || 'OC').trim().toUpperCase();
      const number = input.number !== undefined && input.number !== ''
        ? Number(input.number)
        : state.nextOrderNumber;
      const providerName = String(input.providerName || '').trim();
      const businessCenterId = String(input.businessCenterId || center).trim().toUpperCase();
      const notes = String(input.notes || '').trim();
      const rawLines = Array.isArray(input.lines) ? input.lines : [];

      if (!/^[A-Z]{1,6}$/.test(series) || !Number.isInteger(number) || number <= 0) {
        return fail(res, 400, 'Serie o número de Orden de Compra inválido.');
      }
      if (!providerName || providerName.length > 140) {
        return fail(res, 400, 'Indica el nombre o razón social del proveedor.');
      }
      if (!businessCenterId) {
        return fail(res, 400, 'Indica el centro de negocio (ej. CORD-01).');
      }
      if (state.orders.some(o => o.series === series && o.number === number)) {
        return fail(res, 409, `La orden ${series}-${number} ya existe.`);
      }
      if (!rawLines.length) {
        return fail(res, 400, 'Agrega al menos una línea de producto a la Orden de Compra.');
      }

      const mergedLines = new Map();
      for (const line of rawLines) {
        const productId = String(line?.productId || '').trim();
        const quantity = Number(line?.quantity);
        const unitPriceClp = line?.unitPriceClp !== undefined ? Number(line.unitPriceClp) : 0;
        if (!state.products.some(p => p.code === productId)) {
          return fail(res, 400, `El SKU "${productId}" no existe en el catálogo de bodega.`);
        }
        if (!validQty(quantity, false)) {
          return fail(res, 400, `La cantidad para ${productId} debe ser mayor a 0.`);
        }
        if (!validQty(unitPriceClp, true)) {
          return fail(res, 400, `Precio unitario inválido para ${productId}.`);
        }
        const prev = mergedLines.get(productId);
        if (prev) {
          prev.quantity = roundQty(prev.quantity + quantity);
          if (unitPriceClp > 0) prev.unitPriceClp = Math.round(unitPriceClp);
        } else {
          mergedLines.set(productId, {
            productId,
            quantity: roundQty(quantity),
            receivedQuantity: 0,
            unitPriceClp: Math.round(unitPriceClp),
          });
        }
      }

      // Auto-register supplier in directory if new
      const hasSupplier = state.suppliers.some(s => normKey(s.name) === normKey(providerName));
      const suppliers = hasSupplier
        ? state.suppliers
        : [
            ...state.suppliers,
            {
              id: 'sup-' + randomUUID().slice(0, 8),
              name: providerName,
              rut: '',
              specialty: 'Proveedor de obra',
              phone: '',
              email: '',
            },
          ];

      const created = {
        number,
        series,
        providerName,
        businessCenterId,
        closedStatus: null,
        notes,
        createdAt: new Date().toISOString(),
        lines: Array.from(mergedLines.values()),
      };
      save({
        ...state,
        nextOrderNumber: Math.max(state.nextOrderNumber, number + 1),
        suppliers,
        orders: [created, ...state.orders],
      });
      const view = presentState(state).orders.find(o => o.series === series && o.number === number);
      return send(res, 201, view);
    }

    // Receive items on an existing Purchase Order
    const receiveMatch = pathname.match(/^\/console\/orders\/([^/]+)\/(\d+)\/receive$/);
    if (receiveMatch) {
      if (method !== 'POST') return fail(res, 405, 'Método no permitido.');
      const series = decodeURIComponent(receiveMatch[1]).toUpperCase();
      const number = Number(receiveMatch[2]);
      const target = state.orders.find(o => o.series === series && o.number === number);
      if (!target) return fail(res, 404, `Orden ${series}-${number} no encontrada.`);
      if (target.closedStatus) {
        return fail(res, 409, `No se puede recepcionar ${series}-${number} porque está en estado ${target.closedStatus}.`);
      }

      const mode = input.mode === 'set' ? 'set' : 'delta';
      const reference = String(input.reference || '').trim();
      const updates = Array.isArray(input.lines) ? input.lines : [];
      if (!updates.length) return fail(res, 400, 'Indica las líneas a recepcionar.');

      const deltasBySku = new Map();
      const nextLines = target.lines.map(line => ({ ...line }));

      for (const upd of updates) {
        const productId = String(upd?.productId || '').trim();
        const qty = Number(upd?.quantity);
        const line = nextLines.find(l => l.productId === productId);
        if (!line) return fail(res, 400, `El SKU ${productId} no pertenece a ${series}-${number}.`);
        if (!validQty(qty, true)) return fail(res, 400, `Cantidad inválida para ${productId}.`);

        const nextReceived = mode === 'set' ? roundQty(qty) : roundQty(line.receivedQuantity + qty);
        if (nextReceived < 0 || nextReceived > line.quantity) {
          return fail(
            res,
            400,
            `La recepción acumulada de ${productId} (${nextReceived}) debe estar entre 0 y ${line.quantity}.`,
          );
        }
        const delta = roundQty(nextReceived - line.receivedQuantity);
        line.receivedQuantity = nextReceived;
        if (delta !== 0) {
          deltasBySku.set(productId, roundQty((deltasBySku.get(productId) || 0) + delta));
        }
      }

      if (deltasBySku.size === 0) {
        const unchanged = presentState(state).orders.find(o => o.series === series && o.number === number);
        return send(res, 200, unchanged);
      }

      // Check stock never goes negative if reducing a receipt via 'set'
      for (const [sku, delta] of deltasBySku) {
        const prod = state.products.find(p => p.code === sku);
        if (!prod || roundQty(prod.stock + delta) < prod.reservedStock) {
          return fail(
            res,
            409,
            `No se puede revertir recepción de ${sku}: el stock en bodega ya fue consumido o reservado.`,
          );
        }
      }

      let movements = state.movements;
      const products = state.products.map(p => {
        const delta = deltasBySku.get(p.code);
        if (!delta) return p;
        const nextStock = roundQty(p.stock + delta);
        const nextReserved = Math.min(p.reservedStock, nextStock);
        movements = recordMovement(movements, {
          type: 'RECEIPT',
          sku: p.code,
          quantity: delta,
          resultingStock: nextStock,
          resultingReserved: nextReserved,
          note: `Recepción ${series}-${number}${reference ? ` · Guía ${reference}` : ''}`,
        });
        return { ...p, stock: nextStock, reservedStock: nextReserved, updatedAt: new Date().toISOString() };
      });

      const orders = state.orders.map(o =>
        o.series === series && o.number === number ? { ...o, lines: nextLines } : o,
      );
      save({ ...state, products, orders, movements });
      const view = presentState(state).orders.find(o => o.series === series && o.number === number);
      return send(res, 200, view);
    }

    // Update order status (CERRADO, ANULADO, OPEN) or notes
    const orderMatch = pathname.match(/^\/console\/orders\/([^/]+)\/(\d+)$/);
    if (orderMatch) {
      const series = decodeURIComponent(orderMatch[1]).toUpperCase();
      const number = Number(orderMatch[2]);
      const target = state.orders.find(o => o.series === series && o.number === number);
      if (!target) return fail(res, 404, `Orden ${series}-${number} no encontrada.`);

      if (method === 'PATCH') {
        let closedStatus = target.closedStatus;
        if (input.status !== undefined) {
          if (input.status === 'CERRADO' || input.status === 'ANULADO') {
            closedStatus = input.status;
          } else if (input.status === 'OPEN' || input.status === null) {
            closedStatus = null;
          } else {
            return fail(res, 400, 'Estado inválido. Usa OPEN, CERRADO o ANULADO.');
          }
        }
        const notes = input.notes !== undefined ? String(input.notes).trim() : target.notes;
        const orders = state.orders.map(o =>
          o.series === series && o.number === number ? { ...o, closedStatus, notes } : o,
        );
        save({ ...state, orders });
        const view = presentState(state).orders.find(o => o.series === series && o.number === number);
        return send(res, 200, view);
      }

      return fail(res, 405, 'Método no permitido.');
    }

    // Suppliers CRUD
    if (pathname === '/console/suppliers') {
      if (method !== 'POST') return fail(res, 405, 'Método no permitido.');
      const name = String(input.name || '').trim();
      const rut = String(input.rut || '').trim();
      const specialty = String(input.specialty || '').trim();
      const phone = String(input.phone || '').trim();
      const email = String(input.email || '').trim();

      if (!name || name.length > 140) {
        return fail(res, 400, 'Ingresa la razón social del proveedor.');
      }
      if (state.suppliers.some(s => normKey(s.name) === normKey(name))) {
        return fail(res, 409, 'Ya existe un proveedor con esa razón social.');
      }
      const supplier = {
        id: 'sup-' + randomUUID().slice(0, 8),
        name,
        rut,
        specialty: specialty || 'Abastecimiento general',
        phone,
        email,
      };
      save({ ...state, suppliers: [...state.suppliers, supplier] });
      return send(res, 201, supplier);
    }

    const supplierMatch = pathname.match(/^\/console\/suppliers\/([^/]+)$/);
    if (supplierMatch) {
      if (method !== 'DELETE') return fail(res, 405, 'Método no permitido.');
      const id = decodeURIComponent(supplierMatch[1]);
      const sup = state.suppliers.find(s => s.id === id);
      if (!sup) return fail(res, 404, 'Proveedor no encontrado.');
      const activeOrder = state.orders.find(
        o => normKey(o.providerName) === normKey(sup.name) && !o.closedStatus,
      );
      if (activeOrder) {
        return fail(
          res,
          409,
          `No se puede eliminar: tiene la orden activa ${activeOrder.series}-${activeOrder.number}.`,
        );
      }
      save({ ...state, suppliers: state.suppliers.filter(s => s.id !== id) });
      return send(res, 200, { ok: true });
    }

    return fail(res, 404, 'Ruta de consola no encontrada.');
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    const url = URL.parse(req.url, 'http://localhost');
    if (!url) return send(res, 400);
    const { pathname, searchParams } = url;
    const get = req.method === 'GET';

    if (get && pathname === '/health') return send(res, 200, { status: 'ok' });
    if (get && assets.has(pathname)) {
      const fileName = assets.get(pathname);
      const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
      res.setHeader('Content-Type', mime[path.extname(fileName)] + '; charset=utf-8');
      return res.end(fs.readFileSync(path.join(__dirname, 'public', fileName)));
    }

    if (pathname.startsWith('/console/')) {
      return handleConsole(req, res, pathname);
    }

    // Defontana-compatible external integration API (read-only Bearer token with snapshot isolation)
    if (get && pathname === '/api/auth') {
      if (!Object.entries(credentials).every(([key, value]) => searchParams.get(key) === value)) {
        return send(res, 401);
      }
      for (const [key, session] of sessions) {
        if (session.until <= Date.now()) sessions.delete(key);
      }
      if (sessions.size >= 512) sessions.delete(sessions.keys().next().value);
      const token = randomUUID();
      sessions.set(token, { state: structuredClone(state), until: Date.now() + 60000 });
      return send(res, 200, { success: true, access_token: token, token_type: 'Bearer', expires_in: 60 });
    }

    const session = sessions.get(/^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1]);
    if (!session || session.until <= Date.now()) return send(res, 401);
    if (!get) return send(res, 405);

    const snap = session.state;
    switch (pathname) {
      case '/api/sale/GetProducts': {
        const itemsPerPage = Math.max(1, Math.min(100, Number(searchParams.get('itemsPerPage')) || 100));
        const pageNumber = Math.max(1, Number(searchParams.get('pageNumber')) || 1);
        const allProducts = snap.products.map(item => ({
          code: item.code,
          name: item.name,
          unit: item.unit,
          stock: item.stock,
          companyID: company,
          stockDetail: [
            {
              companyID: company,
              productID: item.code,
              storageID: storage,
              stock: item.stock,
              totalReservedStock: item.reservedStock,
            },
          ],
        }));
        const start = (pageNumber - 1) * itemsPerPage;
        const productList = allProducts.slice(start, start + itemsPerPage);
        return send(res, 200, {
          success: true,
          totalItems: allProducts.length,
          pageNumber,
          itemsPerPage,
          productList,
        });
      }
      case '/api/PurchaseOrder/List': {
        const itemsPerPage = Math.max(1, Math.min(100, Number(searchParams.get('ItemsPerPage')) || 100));
        const page = Math.max(0, Number(searchParams.get('Page')) || 0);
        const allOrders = snap.orders.map(o => ({
          number: o.number,
          documentSerie: o.series,
          providerName: o.providerName,
          status: computeOrderStatus(o.lines, o.closedStatus),
        }));
        const start = page * itemsPerPage;
        const data = allOrders.slice(start, start + itemsPerPage);
        return send(res, 200, {
          success: true,
          totalItems: allOrders.length,
          page,
          itemsPerPage,
          data,
        });
      }
      case '/api/PurchaseOrder/Get': {
        const num = Number(searchParams.get('Number'));
        const ser = searchParams.get('Series') ?? 'OC';
        const found = snap.orders.find(o => o.number === num && o.series === ser);
        if (!found) return send(res, 404);
        if (snap.outage) return send(res, 503);
        return send(res, 200, {
          success: true,
          purchaseOrderData: {
            number: found.number,
            series: found.series,
            providerInfo: { name: found.providerName },
            businessCenterData: { businessCenterId: found.businessCenterId },
            purchaseOrderDetail: found.lines.map(l => ({
              productId: l.productId,
              quantity: l.quantity,
              receivedQuantity: l.receivedQuantity,
            })),
          },
        });
      }
      case '/api/Construction/Units': {
        const requested = String(searchParams.get('businessCenterId') || '').trim().toUpperCase();
        const known = (snap.warehouses || []).some((w) => w.businessCenterId === requested) || requested === center;
        if (!known) return send(res, 404);
        const units = requested === center ? snap.units : [];
        return send(res, 200, { success: true, businessCenterId: requested, units });
      }
      default:
        return send(res, 404);
    }
  }

  return http.createServer((req, res) => handle(req, res).catch(() => send(res, 500)));
}

module.exports = { createErp };
if (require.main === module) {
  const port = Number(process.env.PORT || 3910);
  createErp({ file: path.join(__dirname, 'data', 'state.json') })
    .listen(port, process.env.HOST || '127.0.0.1', () => console.log('ERP Cordillera · puerto', port));
}
