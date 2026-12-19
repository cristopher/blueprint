const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

export interface TenantInfo {
  id: string;
  slug: string;
  name: string;
  defaultCurrency: string;
  corporateFixedHrMonthlyClp?: number;
}

export interface ProjectRoleItem {
  projectId: string;
  projectName?: string;
  projectCode?: string;
  role: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  tenantRole: 'TENANT_ADMIN' | 'OPERATIONS_MANAGER' | 'MEMBER';
  tenant: TenantInfo;
  projectRoles: ProjectRoleItem[];
}

export interface WorkingHours {
  timezone: string;
  days: string[];
  start: string;
  end: string;
  holidays: string[];
}

export interface ProjectItem {
  id: string;
  code: string;
  name: string;
  location?: string | null;
  siteFixedDailyClp: number;
  workingHoursJson: WorkingHours;
  buildings: Array<{ id: string; code: string; name: string; floors: number }>;
  budgetAccounts: Array<{
    id: string;
    code: string;
    accountType: string;
    budgetClp: number | null;
    committedClp: number | null;
    spentClp: number | null;
  }>;
  stocks: Array<{
    id: string;
    onHandQty: number;
    reservedQty: number;
    availableQty: number;
    resource: { id: string; sku: string; name: string; resourceType: string; unit: string };
  }>;
  purchaseOrders: Array<{
    id: string;
    poNumber: string;
    supplierName: string;
    orderedQty: number;
    dispatchedQty: number;
    remainingQty: number;
    dispatchRequested: boolean;
    status: string;
    resource: { id: string; name: string; unit: string };
  }>;
}

export interface TenantUserItem {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  tenantRole: 'TENANT_ADMIN' | 'OPERATIONS_MANAGER' | 'MEMBER';
  isActive: boolean;
  projectRoles: ProjectRoleItem[];
}

export interface WaStatusResponse {
  status: string;
  canLink: boolean;
  canSend: boolean;
  qrDataUrl: string | null;
  info: { pushname?: string; number?: string; reason?: string } | null;
  updatedAt: string | null;
}

export interface WaMessageItem {
  id: string;
  channel: string;
  senderRef: string;
  extractedJson?: { chatName?: string } | null;
  senderName: string | null;
  rawText: string;
  capturedAt: string;
}

const ACCESS_KEY = 'destraba_access_token';
const REFRESH_KEY = 'destraba_refresh_token';

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY);
}

let renewal: { token: string; result: Promise<string | null> } | undefined;

export function setTokens(accessToken: string, refreshToken: string) {
  renewal = undefined;
  localStorage.setItem(ACCESS_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearTokens() {
  renewal = undefined;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

// Status and inbox requests can receive a 401 for the same access token.
async function renewAccess(refreshToken: string) {
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) {
    if (res.status === 401 && localStorage.getItem(REFRESH_KEY) === refreshToken) clearTokens();
    return null;
  }
  const renewed = (await res.json()) as { accessToken: string; refreshToken: string };
  if (localStorage.getItem(REFRESH_KEY) !== refreshToken) return null;
  localStorage.setItem(ACCESS_KEY, renewed.accessToken);
  localStorage.setItem(REFRESH_KEY, renewed.refreshToken);
  return renewed.accessToken;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getAccessToken();
  const refresh = localStorage.getItem(REFRESH_KEY);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && token && refresh && (!path.startsWith('/auth/') || path === '/auth/me')) {
    if (renewal?.token !== refresh && localStorage.getItem(REFRESH_KEY) === refresh) {
      const result = renewAccess(refresh).finally(() => {
        if (renewal?.token === refresh && localStorage.getItem(REFRESH_KEY) === refresh) renewal = undefined;
      });
      renewal = { token: refresh, result };
    }
    const access = renewal?.token === refresh ? await renewal.result : null;
    if (access && access === getAccessToken()) {
      headers.Authorization = `Bearer ${access}`;
      res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg = Array.isArray(errBody.message)
      ? errBody.message.join(', ')
      : errBody.message || 'No se pudo completar la solicitud.';
    throw new Error(msg);
  }

  return res.json() as Promise<T>;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ accessToken: string; refreshToken: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  registerTenant: (payload: {
    companyName: string;
    companySlug: string;
    fullName: string;
    email: string;
    password: string;
    initialProjectName?: string;
  }) =>
    request<{ accessToken: string; refreshToken: string; user: AuthUser }>('/auth/register-tenant', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () =>
    request<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: localStorage.getItem(REFRESH_KEY) }),
    }),
  me: () => request<AuthUser>('/auth/me'),
  listProjects: () => request<ProjectItem[]>('/projects'),
  createProject: (payload: { code: string; name: string; location?: string; siteFixedDailyClp: number }) =>
    request<ProjectItem>('/projects', { method: 'POST', body: JSON.stringify(payload) }),
  addBuilding: (projectId: string, payload: { code: string; name: string; floors: number }) =>
    request('/projects/' + projectId + '/buildings', { method: 'POST', body: JSON.stringify(payload) }),
  updateWorkingHours: (projectId: string, payload: WorkingHours) =>
    request('/projects/' + projectId + '/working-hours', { method: 'PATCH', body: JSON.stringify(payload) }),
  listUsers: () => request<TenantUserItem[]>('/users'),
  createUser: (payload: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
    tenantRole: 'TENANT_ADMIN' | 'OPERATIONS_MANAGER' | 'MEMBER';
    projectAssignments: Array<{ projectId: string; role: string }>;
  }) => request('/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUserRoles: (
    userId: string,
    payload: {
      tenantRole?: 'TENANT_ADMIN' | 'OPERATIONS_MANAGER' | 'MEMBER';
      isActive?: boolean;
      projectAssignments?: Array<{ projectId: string; role: string }>;
    },
  ) => request(`/users/${userId}/roles`, { method: 'PATCH', body: JSON.stringify(payload) }),
  waStatus: (signal?: AbortSignal) => request<WaStatusResponse>('/whatsapp/status', { signal }),
  waMessages: (signal?: AbortSignal) => request<WaMessageItem[]>('/whatsapp/messages', { signal }),
  waSendStatus: (jobId: string, signal?: AbortSignal) =>
    request<{ status: 'SENT' | 'FAILED' | 'PENDING' }>(`/whatsapp/send/${jobId}`, { signal }),
  waSend: (to: string, message: string, projectId?: string) =>
    request<{ queued: boolean; jobId: string }>('/whatsapp/send', {
      method: 'POST',
      body: JSON.stringify({ to, message, projectId }),
    }),
  aiStatus: () => request<{ configured: boolean; provider: string; model: string }>('/ai/status'),
  aiAsk: (question: string, projectId?: string) =>
    request<{ answer: string; model: string; contextProjectCount: number }>('/ai/ask', {
      method: 'POST',
      body: JSON.stringify({ question, projectId }),
    }),
  aiClassify: (text: string) =>
    request<{
      model: string;
      classification: {
        category4m: string;
        isHseCritical: boolean;
        summary: string;
        suggestedAction: string;
      };
    }>('/ai/classify', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
};

export const TENANT_ROLE_TEXT: Record<string, string> = {
  TENANT_ADMIN: 'Administrador de Constructora',
  OPERATIONS_MANAGER: 'Gerente de Operaciones',
  MEMBER: 'Integrante de Obra',
};

export const PROJECT_ROLE_TEXT: Record<string, string> = {
  SITE_ADMIN: 'Administrador de Obra',
  SITE_CHIEF: 'Jefe de Obra',
  FIELD_CHIEF: 'Jefe de Terreno',
  MACHINERY_CHIEF: 'Jefe de Maquinaria',
  BIM_COORDINATOR: 'Coordinador BIM',
  HSE_OFFICER: 'Prevencionista de Riesgos',
  WAREHOUSE_KEEPER: 'Bodeguero',
  PROCUREMENT: 'Adquisiciones',
  OPERATOR: 'Operador de Máquina',
  AUDITOR_ITO: 'Auditor / ITO',
};

export function formatClp(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return 'Sin datos';
  return `$${amount.toLocaleString('es-CL')}`;
}
