import type { AuthUserContext } from '../../common/tenant-context';

export const ERP_ROLES = ['TENANT_ADMIN', 'OPERATIONS_MANAGER'] as const;

export interface ErpConnection {
  baseUrl: string;
  client: string;
  user: string;
  password: string;
  includeUnits: boolean;
}

// The server owns both ends of the binding. In production, bind to immutable IDs.
export function erpBinding(
  user: AuthUserContext, project: { id: string; code: string; status: string },
  env: NodeJS.ProcessEnv = process.env,
) {
  if (env.ERP_PROVIDER !== 'defontana' || project.status !== 'ACTIVE' ||
      !ERP_ROLES.some(role => role === user.tenantRole)) return;
  if (env.ERP_TENANT_ID || env.ERP_PROJECT_ID || env.NODE_ENV === 'production') {
    if (!env.ERP_TENANT_ID || !env.ERP_PROJECT_ID ||
        user.tenantId !== env.ERP_TENANT_ID || project.id !== env.ERP_PROJECT_ID) return;
  } else if (user.tenantSlug !== env.ERP_TENANT_SLUG || project.code !== env.ERP_PROJECT_CODE) return;

  const { ERP_BASE_URL: baseUrl, ERP_CLIENT: client, ERP_USER: login, ERP_PASSWORD: password,
    ERP_COMPANY_ID: companyId, ERP_BUSINESS_CENTER_ID: businessCenterId, ERP_STORAGE_ID: storageId } = env;
  if (!baseUrl || !client || !login || !password || !companyId || !businessCenterId || !storageId) return;
  let url: URL;
  try { url = new URL(baseUrl); } catch { return; }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && env.ERP_ALLOW_HTTP === 'true' &&
      env.NODE_ENV !== 'production')) return;
  return {
    connection: { baseUrl: url.origin, client, user: login, password, includeUnits: env.ERP_INCLUDE_UNITS === 'true' },
    ref: { companyId, businessCenterId, storageId },
    name: env.ERP_DISPLAY_NAME?.trim() || 'Defontana',
  };
}
