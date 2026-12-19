import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import type { ErpConnection } from './config';
import { z } from 'zod';
import { normalized } from '../../common/normalized';
import type { ErpBatch, ErpProjectRef, ErpProvider } from './provider';

const text = z.string().trim().min(1);
const quantity = z.number().finite().nonnegative();
const result = { success: z.literal(true), exceptionMessage: z.literal('').nullish() };
const auth = z.object({ ...result, token_type: z.string().regex(/^bearer$/i), access_token: text });

const products = z.object({
  ...result, success: result.success.optional(),
  pageNumber: z.number().int(), totalItems: z.number().int().nonnegative(), itemsPerPage: z.number().int().positive(),
  productList: z.array(z.object({
    companyID: text, code: text, name: text, unit: text,
    stockDetail: z.array(z.object({
      companyID: text, productID: text, storageID: text, stock: quantity, totalReservedStock: quantity.default(0),
    })),
  })),
});
const orders = z.object({
  ...result, page: z.number().int(), totalItems: z.number().int().nonnegative(), itemsPerPage: z.number().int().positive(),
  data: z.array(z.object({
    number: z.number().int().positive(), documentSerie: text, providerName: text, status: text,
  })),
});
const orderDetail = z.object({
  ...result,
  purchaseOrderData: z.object({
    number: z.number().int().positive(), series: text, providerInfo: z.object({ name: text }),
    businessCenterData: z.object({ businessCenterId: text }),
    purchaseOrderDetail: z.array(z.object({
      productId: text, quantity: quantity.positive(), receivedQuantity: quantity,
    })).nonempty(),
  }),
});
const units = z.object({
  ...result, businessCenterId: text,
  units: z.array(z.object({ buildingCode: text, floor: z.number().int().positive(), code: text, sku: text })),
});

function invalid() {
  return new BadGatewayException('El ERP devolvió datos incompletos o inconsistentes.');
}

export class DefontanaProvider implements ErpProvider {
  constructor(private readonly config: ErpConnection) {}

  private async request<T>(path: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, token?: string): Promise<T> {
    let response: Response;
    let payload: unknown;
    try {
      response = await fetch(new URL(path, this.config.baseUrl), {
        headers: {
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) payload = await response.json();
      else await response.body?.cancel();
    } catch (error) {
      if (error instanceof SyntaxError) throw invalid();
      throw new ServiceUnavailableException('No se pudo contactar al ERP.');
    }
    if (response.status === 408 || response.status >= 500) {
      throw new ServiceUnavailableException('El ERP no está disponible.');
    }
    if (!response.ok) throw invalid();
    const parsed = schema.safeParse(payload);
    if (!parsed.success) throw invalid();
    return parsed.data;
  }

  private async pages<T>(first: number, read: (page: number) => Promise<{ page: number; total: number; rows: T[] }>) {
    const rows: T[] = [];
    let total: number | undefined;
    for (let page = first; page < first + 100; page++) {
      const result = await read(page);
      total ??= result.total;
      if (result.page !== page || total !== result.total || result.rows.length > 100) throw invalid();
      rows.push(...result.rows);
      if (rows.length === total) return rows;
      if (!result.rows.length || rows.length > total) throw invalid();
    }
    throw invalid();
  }

  async pull(ref: ErpProjectRef, cursor?: string): Promise<ErpBatch> {
    if (cursor !== undefined) throw invalid();
    const { client, user, password, includeUnits } = this.config;
    const query = new URLSearchParams({ Client: client, Company: ref.companyId, User: user, Password: password });
    const { access_token: token } = await this.request('/api/auth?' + query, auth);
    const catalog = await this.pages(1, async page => {
      const result = await this.request('/api/sale/GetProducts?status=1&itemsPerPage=100&pageNumber=' + page, products, token);
      return { page: result.pageNumber, total: result.totalItems, rows: result.productList };
    });
    const skus = new Set(catalog.map(product => normalized(product.code)));
    if (skus.size !== catalog.length || skus.has('')) throw invalid();
    const items = catalog.map(({ code, name, unit, companyID, stockDetail }) => {
      const selected = stockDetail.filter(row => row.storageID === ref.storageId);
      const stock = selected[0];
      if (companyID !== ref.companyId || selected.length !== 1 || stock.companyID !== companyID ||
          stock.productID !== code || stock.totalReservedStock > stock.stock) throw invalid();
      return { sku: code, name, unit, availableQty: stock.stock - stock.totalReservedStock };
    });

    const end = new Date();
    const date = (d: Date) => d.toISOString().slice(0, 10);
    const summaries = await this.pages(0, async page => {
      const params = new URLSearchParams({
        FromDate: date(new Date(+end - 365 * 86400000)), ToDate: date(end), ItemsPerPage: '100', Page: String(page),
      });
      const result = await this.request('/api/PurchaseOrder/List?' + params, orders, token);
      return { page: result.page, total: result.totalItems, rows: result.data };
    });
    const batch: ErpBatch = { items, orders: [], nextCursor: null };
    const seen = new Set<string>();
    for (const summary of summaries) {
      const params = new URLSearchParams({ Number: String(summary.number), Series: summary.documentSerie });
      const { purchaseOrderData: order } = await this.request('/api/PurchaseOrder/Get?' + params, orderDetail, token);
      const poNumber = order.series + '-' + order.number;
      if (order.number !== summary.number || order.series !== summary.documentSerie ||
          order.providerInfo.name !== summary.providerName || seen.has(poNumber)) throw invalid();
      seen.add(poNumber);
      if (order.businessCenterData.businessCenterId !== ref.businessCenterId) continue;
      if (['ANULADO', 'CERRADO', '6', '5'].includes(summary.status.toUpperCase())) continue;
      for (const { productId, quantity: orderedQty, receivedQuantity: receivedQty } of order.purchaseOrderDetail) {
        if (!items.some(item => item.sku === productId) || receivedQty > orderedQty) throw invalid();
        batch.orders.push({ poNumber, supplierName: summary.providerName, sku: productId,
          orderedQty, receivedQty, remainingQty: orderedQty - receivedQty });
      }
    }
    if (includeUnits) {
      const params = new URLSearchParams({ businessCenterId: ref.businessCenterId });
      const result = await this.request('/api/Construction/Units?' + params, units, token);
      if (result.businessCenterId !== ref.businessCenterId) throw invalid();
      batch.units = result.units;
    }
    return batch;
  }
}
