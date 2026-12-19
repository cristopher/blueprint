const http = require('node:http');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const company = 'ANDES';
const center = 'CORD-01';
const storage = 'BOD-CORD';
const providerName = 'Sanitarios del Pacífico S.A.';
const buildings = [
  { code: 'ED-N', name: 'Edificio Norte', floors: 7 },
  { code: 'ED-S', name: 'Edificio Sur', floors: 7 },
];
const order = { number: 412, series: 'OC', supplier: providerName, sku: 'SAN-WC-01', quantity: 20 };
const initial = { received: 5, outage: false, units: [
  { buildingCode: 'ED-N', floor: 4, code: 'WC-401', sku: order.sku },
] };

function inventory(received) {
  return [
    { code: order.sku, name: 'WC Cerámico Completo', unit: 'unidad', stock: received },
    { code: 'HER-TAL-01', name: 'Taladro Percutor Industrial', unit: 'unidad', stock: 1 },
    { code: 'MAT-FIERRO-A630', name: 'Acero A630-420H', unit: 'kg', stock: 12000 },
  ];
}

function send(res, status, data = { success: false }) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 2048) return null;
  }
  try { return JSON.parse(text); } catch { return null; }
}

function createErp({ file, env = process.env } = {}) {
  const credentials = {
    Client: env.ERP_CLIENT || 'destraba-demo', Company: company,
    User: env.ERP_USER || 'simulator', Password: env.ERP_PASSWORD || 'fixture-only',
  };
  let state = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : initial;
  function save(next) {
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(next));
      fs.renameSync(file + '.tmp', file);
    }
    state = next;
  }
  // All reads on one short-lived integration token see the same version.
  const sessions = new Map();
  const assets = new Map([['/', 'index.html'], ['/app.js', 'app.js'], ['/app.css', 'app.css']]);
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

    // Local console only. The integration credentials permit reads, never mutations.
    if (pathname.startsWith('/console/')) {
      if (req.headers['x-erp-console'] !== '1' ||
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) return send(res, 403);
      if (get && pathname === '/console/state') {
        return send(res, 200, { ...state, center, storage, buildings, order, items: inventory(state.received) });
      }
      if (req.method !== 'PUT') return send(res, 405);
      const input = await readBody(req);
      if (!input) return send(res, 400);
      if (pathname === '/console/supply') {
        const { received, outage } = input;
        if (!Number.isInteger(received) || received < 0 || received > order.quantity ||
            typeof outage !== 'boolean') return send(res, 400);
        save({ ...state, received, outage });
        return send(res, 200, { received, outage });
      }
      if (pathname === '/console/units') {
        const { buildingCode, floor, code } = input;
        const building = buildings.find(b => b.code === buildingCode);
        if (!building || !Number.isInteger(floor) || floor < 1 || floor > building.floors ||
            typeof code !== 'string' || !/^WC-[0-9]{1,6}$/.test(code)) return send(res, 400);
        const previous = state.units.find(u => u.buildingCode === buildingCode && u.code === code);
        if (previous) return previous.floor === floor ? send(res, 200, previous) : send(res, 409);
        const unit = { buildingCode, floor, code, sku: order.sku };
        save({ ...state, units: [...state.units, unit] });
        return send(res, 201, unit);
      }
      return send(res, 404);
    }

    if (get && pathname === '/api/auth') {
      if (!Object.entries(credentials).every(([key, value]) => searchParams.get(key) === value)) {
        return send(res, 401);
      }
      for (const [key, session] of sessions) if (session.until <= Date.now()) sessions.delete(key);
      if (sessions.size >= 512) sessions.delete(sessions.keys().next().value);
      const token = randomUUID();
      sessions.set(token, { state, until: Date.now() + 60000 });
      return send(res, 200, { success: true, access_token: token, token_type: 'Bearer', expires_in: 60 });
    }
    const session = sessions.get(/^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1]);
    if (!session || session.until <= Date.now()) return send(res, 401);
    if (!get) return send(res, 405);
    const { received, outage, units } = session.state;
    switch (pathname) {
      case '/api/sale/GetProducts': {
        const productList = inventory(received).map(item => ({
          ...item, companyID: company, stockDetail: [{ companyID: company, productID: item.code,
            storageID: storage, stock: item.stock, totalReservedStock: 0 }],
        }));
        return send(res, 200, { totalItems: productList.length, pageNumber: 1, itemsPerPage: 100, productList });
      }
      case '/api/PurchaseOrder/List':
        return send(res, 200, {
          success: true, totalItems: 1, page: 0, itemsPerPage: 100,
          data: [{ number: order.number, documentSerie: order.series, providerName,
            status: received === order.quantity ? 'COMPLETAMENTE RECEPCIONADO' :
              received ? 'PARCIALMENTE RECEPCIONADO' : 'APROBADO' }],
        });
      case '/api/PurchaseOrder/Get':
        if (searchParams.get('Number') !== String(order.number) ||
            (searchParams.get('Series') ?? order.series) !== order.series) return send(res, 404);
        if (outage) return send(res, 503);
        return send(res, 200, {
          success: true,
          purchaseOrderData: {
            number: order.number, series: order.series, providerInfo: { name: providerName },
            businessCenterData: { businessCenterId: center },
            purchaseOrderDetail: [{ productId: order.sku, quantity: order.quantity, receivedQuantity: received }],
          },
        });
      case '/api/Construction/Units':
        if (searchParams.get('businessCenterId') !== center) return send(res, 404);
        return send(res, 200, { success: true, businessCenterId: center, units });
      default: return send(res, 404);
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
