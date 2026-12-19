export type ErpScenario = 'partial' | 'complete' | 'outage';

export interface ErpProjectRef {
  companyId: string;
  businessCenterId: string;
  storageId: string;
}

export interface ErpItem {
  sku: string;
  name: string;
  unit: string;
  availableQty: number;
}

export interface ErpOrder {
  poNumber: string;
  supplierName: string;
  sku: string;
  orderedQty: number;
  receivedQty: number;
  remainingQty: number;
}

export interface ErpBatch {
  items: ErpItem[];
  orders: ErpOrder[];
  nextCursor: null;
}

export interface ErpProvider {
  pull(projectRef: ErpProjectRef, cursor?: string): Promise<ErpBatch>;
}

// Only the simulator supports registering a unit inside a building.
export interface ErpWc {
  buildingId: string;
  floor: number;
  code: string;
  sku: 'SAN-WC-01';
}
