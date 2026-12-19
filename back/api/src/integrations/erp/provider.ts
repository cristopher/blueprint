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
  dispatchRequested?: boolean;
}

export interface ErpBatch {
  items: ErpItem[];
  orders: ErpOrder[];
  units?: Array<{ buildingCode: string; floor: number; code: string; sku: string }>;
  nextCursor: string | null;
}

export interface ErpProvider {
  pull(projectRef: ErpProjectRef, cursor?: string): Promise<ErpBatch>;
}
