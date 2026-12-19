import { AsyncLocalStorage } from 'node:async_hooks';
import type { TenantRole } from '@destraba/shared';

export interface AuthUserContext {
  userId: string;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  email: string;
  fullName: string;
  tenantRole: TenantRole;
  rolesVersion: number;
  projectRoles: Array<{ projectId: string; role: string }>;
}

export const tenantStorage = new AsyncLocalStorage<AuthUserContext>();

export function getTenantContext(): AuthUserContext | undefined {
  return tenantStorage.getStore();
}
