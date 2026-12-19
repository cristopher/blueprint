import { weeklyShortages, type WeeklyPlanRow } from '../../planning/weekly-import';
import type { ErpBatch, ErpProjectRef, ErpProvider } from './provider';

export async function previewSupply(provider: ErpProvider, ref: ErpProjectRef, rows: WeeklyPlanRow[] | null) {
  const batch = await provider.pull(ref);
  return { items: batch.items, orders: batch.orders, units: batch.units, ...compareWeeklyPlan(rows, batch) };
}

export function compareWeeklyPlan(rows: WeeklyPlanRow[] | null, batch: ErpBatch) {
  if (!rows) return { shortages: null, unmatched: null };
  const resources = batch.items.map(item => ({
    ...item, id: item.sku, stocks: [{ availableQty: item.availableQty }],
    purchaseOrders: batch.orders.filter(order => order.sku === item.sku && order.remainingQty > 0),
  }));
  // Never guess an external SKU from a partial material name.
  const shortages = [];
  const unmatched = [];
  for (const entry of weeklyShortages(rows, resources, 'exact')) {
    const { row, materialName, requiredQty, availableQty, shortageQty, unit, openPo } = entry;
    const reference = { wbsCode: row.wbsCode, materialName };
    if (!entry.matchedSku) unmatched.push(reference);
    else shortages.push({ ...reference, requiredQty, availableQty, shortageQty, unit, poNumber: openPo?.poNumber ?? null });
  }
  return { shortages, unmatched };
}
