import { BadGatewayException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import { normalized } from '../../common/normalized';
import type { ErpBatch, ErpProjectRef, ErpProvider, ErpScenario, ErpWc } from './provider';

const text = z.string().trim().min(1);
const quantity = z.number().finite().nonnegative();
const result = { success: z.literal(true), exceptionMessage: z.literal('').nullish() };
const auth = z.object({ ...result, token_type: z.literal('Bearer'), access_token: text });

// This fixture always has three products and a single one-line order, each on its first page.
const products = z.object({
  ...result, success: result.success.optional(),
  pageNumber: z.literal(1), totalItems: z.literal(3), itemsPerPage: z.number().int().min(3),
  productList: z.array(z.object({
    companyID: text, code: text, name: text, unit: text,
    stockDetail: z.array(z.object({
      companyID: text, productID: text, storageID: text, stock: quantity, totalReservedStock: z.literal(0),
    })),
  })).length(3),
});
const orders = z.object({
  ...result, page: z.literal(0), totalItems: z.literal(1), itemsPerPage: z.number().int().positive(),
  data: z.array(z.object({
    number: z.number().int().positive(), documentSerie: text, providerName: text, status: text,
  })).length(1),
});
const orderDetail = z.object({
  ...result,
  purchaseOrderData: z.object({
    number: z.number().int().positive(), series: text, providerInfo: z.object({ name: text }),
    businessCenterData: z.object({ businessCenterId: text }),
    purchaseOrderDetail: z.array(z.object({
      productId: text, quantity: quantity.positive(), receivedQuantity: quantity,
    })).length(1),
  }),
});
const wcSchema = z.object({
  buildingId: text, floor: z.number().int().min(1).max(120), code: z.string().regex(/^WC-[0-9]{1,6}$/),
  sku: z.literal('SAN-WC-01'),
});

function invalid() {
  return new BadGatewayException('El ERP simulado devolvió datos incompletos o inconsistentes.');
}

export class DefontanaMockProvider implements ErpProvider {
  constructor(private readonly baseUrl: string, private readonly scenario: ErpScenario) {}

  private async request<T>(path: string, schema: z.ZodType<T>, token?: string, body?: { floor: number }): Promise<T> {
    let response: Response;
    let payload: unknown;
    try {
      response = await fetch(new URL(path, this.baseUrl), {
        method: body ? 'PUT' : 'GET',
        headers: {
          'X-Mock-Scenario': this.scenario, 'Content-Type': 'application/json',
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) payload = await response.json();
      else await response.body?.cancel();
    } catch (error) {
      if (error instanceof SyntaxError) throw invalid();
      throw new ServiceUnavailableException('No se pudo contactar al ERP simulado.');
    }
    if (response.status === 408 || response.status >= 500) {
      throw new ServiceUnavailableException('El ERP simulado no está disponible.');
    }
    if (response.status === 409 && body) throw new ConflictException('Este WC ya figura en otro piso del edificio.');
    if (!response.ok) throw invalid();
    const parsed = schema.safeParse(payload);
    if (!parsed.success) throw invalid();
    return parsed.data;
  }

  private async token(companyId = 'ANDES') {
    const query = new URLSearchParams({
      Client: 'destraba-demo', Company: companyId, User: 'simulator', Password: 'fixture-only',
    });
    return (await this.request('/api/auth?' + query, auth)).access_token;
  }

  async pull(ref: ErpProjectRef, cursor?: string): Promise<ErpBatch> {
    if (cursor !== undefined) throw invalid();
    const token = await this.token(ref.companyId);
    const catalog = await this.request('/api/sale/GetProducts?status=1&itemsPerPage=100&pageNumber=1', products, token);
    const planSkus = new Set(catalog.productList.map(product => normalized(product.code)));
    if (planSkus.size !== catalog.productList.length || planSkus.has('')) throw invalid();
    const items = catalog.productList.map(({ code, name, unit, companyID, stockDetail }) => {
      const selected = stockDetail.filter(row => row.storageID === ref.storageId);
      if (companyID !== ref.companyId || selected.length !== 1 ||
          selected[0].companyID !== companyID || selected[0].productID !== code) throw invalid();
      return { sku: code, name, unit, availableQty: selected[0].stock };
    });

    const page = await this.request(
      '/api/PurchaseOrder/List?FromDate=2026-01-01&ToDate=2026-12-31&ItemsPerPage=100&Page=0', orders, token,
    );
    const summary = page.data[0];
    const query = new URLSearchParams({ Number: String(summary.number), Series: summary.documentSerie });
    const { purchaseOrderData: order } = await this.request('/api/PurchaseOrder/Get?' + query, orderDetail, token);
    const { productId, quantity: orderedQty, receivedQuantity: receivedQty } = order.purchaseOrderDetail[0];
    if (order.businessCenterData.businessCenterId !== ref.businessCenterId || order.number !== summary.number ||
        order.series !== summary.documentSerie || order.providerInfo.name !== summary.providerName ||
        !items.some(item => item.sku === productId) || receivedQty > orderedQty) throw invalid();
    return {
      items, nextCursor: null,
      orders: [{
        poNumber: order.series + '-' + order.number, supplierName: summary.providerName, sku: productId,
        orderedQty, receivedQty, remainingQty: orderedQty - receivedQty,
      }],
    };
  }

  async getWcs(projectId: string): Promise<ErpWc[]> {
    const path = '/mock/projects/' + encodeURIComponent(projectId) + '/wcs';
    const { wcs } = await this.request(path, z.object({ wcs: z.array(wcSchema) }), await this.token());
    return wcs;
  }

  async putWc(projectId: string, wc: ErpWc): Promise<ErpWc> {
    const path = '/mock/projects/' + encodeURIComponent(projectId) + '/wcs/' +
      encodeURIComponent(wc.buildingId) + '/' + encodeURIComponent(wc.code);
    const saved = await this.request(path, wcSchema, await this.token(), { floor: wc.floor });
    if (saved.buildingId !== wc.buildingId || saved.code !== wc.code || saved.floor !== wc.floor) throw invalid();
    return saved;
  }
}
