const http = require('node:http');
const { randomUUID } = require('node:crypto');

const credentials = { Client: 'destraba-demo', Company: 'ANDES', User: 'simulator', Password: 'fixture-only' };
const providerName = 'Sanitarios del Pacífico S.A.';

function product(code, name, unit, stock) {
  return {
    code, name, unit, companyID: 'ANDES', stock,
    stockDetail: [{ companyID: 'ANDES', productID: code, storageID: 'BOD-CORD', stock, totalReservedStock: 0 }],
  };
}

function respond(res, status, data = { success: false }) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

// Only the simulator stores WC locations. They never affect products or orders.
async function putWc(req, res, projects, projectId, buildingId, code) {
  if (!/^WC-[0-9]{1,6}$/.test(code)) return respond(res, 400);
  let body = '';
  try {
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1024) return respond(res, 413);
    }
    body = JSON.parse(body);
  } catch {
    return respond(res, 400);
  }
  const floor = body?.floor;
  if (!Number.isInteger(floor) || floor < 1 || floor > 120 || Object.keys(body).length !== 1) {
    return respond(res, 400);
  }
  const wcs = projects.get(projectId) ?? new Map();
  const key = buildingId + '/' + code;
  const existing = wcs.get(key);
  if (existing) return existing.floor === floor ? respond(res, 200, existing) : respond(res, 409);
  const wc = { buildingId, floor, code, sku: 'SAN-WC-01' };
  wcs.set(key, wc);
  projects.set(projectId, wcs);
  return respond(res, 201, wc);
}

function createErpMock() {
  const token = randomUUID();
  const projects = new Map();
  return http.createServer((req, res) => {
    const url = URL.parse(req.url, 'http://erp-mock');
    if (!url) return respond(res, 400);
    const { pathname, searchParams } = url;
    if (pathname === '/api/auth' && req.method === 'GET') {
      if (!Object.entries(credentials).every(([key, value]) => searchParams.get(key) === value)) {
        return respond(res, 401);
      }
      return respond(res, 200, { success: true, access_token: token, token_type: 'Bearer', expires_in: 3600 });
    }
    if (req.headers.authorization !== 'Bearer ' + token) return respond(res, 401);
    const scenario = req.headers['x-mock-scenario'] ?? 'partial';
    if (!['partial', 'complete', 'outage'].includes(scenario)) return respond(res, 400);

    const route = pathname.match(/^\/mock\/projects\/([\w-]+)\/wcs(?:\/([\w-]+)\/([^/]+))?$/);
    if (route) {
      const [, projectId, buildingId, code] = route;
      if (req.method === 'PUT' && buildingId) return putWc(req, res, projects, projectId, buildingId, code);
      if (req.method === 'GET' && !buildingId) {
        return respond(res, 200, { wcs: Array.from(projects.get(projectId)?.values() ?? []) });
      }
      return respond(res, 405);
    }
    if (req.method !== 'GET') return respond(res, 405);
    const receivedQuantity = scenario === 'complete' ? 20 : 5;
    switch (pathname) {
      case '/api/sale/GetProducts':
        return respond(res, 200, {
          totalItems: 3, pageNumber: 1, itemsPerPage: 100,
          productList: [
            product('SAN-WC-01', 'WC Cerámico Completo', 'unidad', receivedQuantity),
            product('HER-TAL-01', 'Taladro Percutor Industrial', 'unidad', 1),
            product('MAT-FIERRO-A630', 'Acero A630-420H', 'kg', 12000),
          ],
        });
      case '/api/PurchaseOrder/List':
        return respond(res, 200, {
          success: true, totalItems: 1, page: 0, itemsPerPage: 100,
          data: [{
            number: 412, documentSerie: 'OC', providerName,
            status: scenario === 'complete' ? 'COMPLETAMENTE RECEPCIONADO' : 'PARCIALMENTE RECEPCIONADO',
          }],
        });
      case '/api/PurchaseOrder/Get':
        if (searchParams.get('Number') !== '412' || (searchParams.get('Series') ?? 'OC') !== 'OC') {
          return respond(res, 404);
        }
        if (scenario === 'outage') return respond(res, 503);
        return respond(res, 200, {
          success: true,
          purchaseOrderData: {
            number: 412, series: 'OC', providerInfo: { name: providerName },
            businessCenterData: { businessCenterId: 'CORD-01' },
            purchaseOrderDetail: [{ productId: 'SAN-WC-01', quantity: 20, receivedQuantity }],
          },
        });
      default:
        return respond(res, 404);
    }
  });
}

module.exports = { createErpMock };
if (require.main === module) createErpMock().listen(Number(process.env.PORT || '3910'));
