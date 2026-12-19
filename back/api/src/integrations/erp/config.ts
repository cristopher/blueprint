import type { AuthUserContext } from '../../common/tenant-context';

export const ERP_ROLES = ['TENANT_ADMIN', 'OPERATIONS_MANAGER'] as const;

export interface ErpConnection {
  baseUrl: string;
  client: string;
  user: string;
  password: string;
  includeUnits: boolean;
}

type Site = { id: string; code: string; status: string };

// The project binding is independent of who uploads the weekly plan. Only
// portfolio roles may browse the raw catalog through the preview endpoint.
export function erpBinding(user: AuthUserContext, project: Site, env: NodeJS.ProcessEnv = process.env) {
  if (!ERP_ROLES.some(role => role === user.tenantRole)) return;
  const result = projectErpBinding(user, project, env);
  return result.kind === 'connected' ? result.binding : undefined;
}

// A configured site must never silently switch to local stock on misconfiguration.
export function projectErpBinding(
  user: AuthUserContext, project: Site, env: NodeJS.ProcessEnv = process.env,
) {
  const local = { kind: 'local' } as const;
  const invalid = { kind: 'invalid' } as const;
  if (!env.ERP_PROVIDER || project.status !== 'ACTIVE') return local;
  if (env.ERP_TENANT_ID || env.ERP_PROJECT_ID) {
    if (env.ERP_TENANT_ID && user.tenantId !== env.ERP_TENANT_ID) return local;
    if (env.ERP_PROJECT_ID && project.id !== env.ERP_PROJECT_ID) return local;
    if (!env.ERP_TENANT_ID || !env.ERP_PROJECT_ID) return invalid;
  } else {
    if (env.ERP_TENANT_SLUG && user.tenantSlug !== env.ERP_TENANT_SLUG) return local;
    if (env.ERP_PROJECT_CODE && project.code !== env.ERP_PROJECT_CODE) return local;
    if (!env.ERP_TENANT_SLUG || !env.ERP_PROJECT_CODE) return invalid;
    if (env.NODE_ENV === 'production') return invalid;
  }
  if (env.ERP_PROVIDER !== 'defontana') return invalid;

  const { ERP_BASE_URL: baseUrl, ERP_CLIENT: client, ERP_USER: login, ERP_PASSWORD: password,
    ERP_COMPANY_ID: companyId, ERP_BUSINESS_CENTER_ID: businessCenterId, ERP_STORAGE_ID: storageId } = env;
  if (!baseUrl || !client || !login || !password || !companyId || !businessCenterId || !storageId) return invalid;
  let url: URL;
  try { url = new URL(baseUrl); } catch { return invalid; }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return invalid;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && env.ERP_ALLOW_HTTP === 'true' &&
      env.NODE_ENV !== 'production')) return invalid;
  const binding = {
    connection: { baseUrl: url.origin, client, user: login, password, includeUnits: env.ERP_INCLUDE_UNITS === 'true' },
    ref: { companyId, businessCenterId, storageId },
    name: env.ERP_DISPLAY_NAME?.trim() || 'Defontana',
  };
  return { kind: 'connected', binding } as const;
}
