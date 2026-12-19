import { demoEnabled } from '../../auth/demo-session';
import type { AuthUserContext } from '../../common/tenant-context';

export const ERP_ROLES = ['TENANT_ADMIN', 'OPERATIONS_MANAGER'] as const;

// Both the project list and every backend operation check the same demo binding.
export function mockErpUrl(
  user: AuthUserContext, project: { code: string; status: string; demoKey: string | null },
  env: NodeJS.ProcessEnv = process.env,
) {
  const url = env.ERP_MOCK_URL?.trim();
  if (!url || !/^http:\/\/(erp-mock(\.railway\.internal)?|localhost|127\.0\.0\.1):\d{1,5}$/.test(url)) return;
  if (!demoEnabled(env) || !ERP_ROLES.some(role => role === user.tenantRole)) return;
  if (user.tenantSlug === 'andes' && project.status === 'ACTIVE' &&
      project.code === 'CORD-01' && project.demoKey === 'norte') return url;
}
