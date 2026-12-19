import { ForbiddenException } from '@nestjs/common';
import type { ProjectScopeContext } from '@destraba/database';
import type { AuthUserContext } from '../tenant-context';

export type ProjectAction = 'read' | 'write';

const READ_ONLY_PROJECT_ROLES = new Set(['AUDITOR_ITO']);

export function authorizeProjectAccess(
  principal: AuthUserContext,
  projectId: string,
  action: ProjectAction,
): ProjectScopeContext {
  const isTenantElevated =
    principal.tenantRole === 'TENANT_ADMIN' ||
    principal.tenantRole === 'OPERATIONS_MANAGER';

  if (isTenantElevated) {
    return {
      tenantId: principal.tenantId,
      projectId,
      userId: principal.userId,
      action,
    };
  }

  const assignedRoles = principal.projectRoles
    .filter((r) => r.projectId === projectId)
    .map((r) => r.role);

  if (assignedRoles.length === 0) {
    throw new ForbiddenException('No tienes acceso a esta obra.');
  }

  if (action === 'write') {
    const canWrite = assignedRoles.some((role) => !READ_ONLY_PROJECT_ROLES.has(role));
    if (!canWrite) {
      throw new ForbiddenException(
        'Tu rol en esta obra es de solo lectura y no permite realizar cambios.',
      );
    }
  }

  return {
    tenantId: principal.tenantId,
    projectId,
    userId: principal.userId,
    action,
  };
}
