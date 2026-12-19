import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { projectContext } from '../../auth/project.guard';
import type { AuthUserContext } from '../tenant-context';

export type ProjectAction = 'read' | 'write';

// These callers already have the fresh principal loaded by JwtAuthGuard.
export function authorizeProjectAccess(principal: AuthUserContext, projectId: string, action: ProjectAction) {
  if (action !== 'read' && action !== 'write') throw new ForbiddenException();
  try {
    return projectContext(principal, projectId, action === 'write' ? 'project.write' : 'plan.read');
  } catch (error) {
    if (error instanceof NotFoundException) throw new ForbiddenException('No tienes acceso a esta obra.');
    throw error;
  }
}
