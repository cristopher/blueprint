import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { type ProjectAction, type ProjectContext } from '@destraba/database';
import type { AuthUserContext } from '../common/tenant-context';
import { PrismaService } from '../prisma/prisma.service';
import { sessionAllowed } from './demo-session';

export function projectContext(user: AuthUserContext, projectId: string, action: ProjectAction): ProjectContext {
  const roles = user.projectRoles.filter(r => r.projectId === projectId);
  if (!projectId || (!roles.length && !['TENANT_ADMIN', 'OPERATIONS_MANAGER'].includes(user.tenantRole))) {
    throw new NotFoundException('Obra no disponible.');
  }
  const permissions: ProjectAction[] = ['plan.read'];
  if (user.tenantRole !== 'MEMBER' || roles.some(r => r.role !== 'AUDITOR_ITO')) permissions.push('project.write');
  if (roles.some(r => r.role === 'SITE_ADMIN')) permissions.push('plan.publish');
  if (!permissions.includes(action)) throw new ForbiddenException('No tienes permiso para publicar en esta obra.');
  return Object.freeze({
    actorId: user.userId, actorType: 'USER', tenantId: user.tenantId, projectId,
    rolesVersion: user.rolesVersion, correlationId: randomUUID(), permissions: Object.freeze(permissions),
  });
}

@Injectable()
export class ProjectGuard {
  constructor(private readonly prisma: PrismaService) {}

  async authorize(principal: AuthUserContext, projectId: string, action: ProjectAction): Promise<ProjectContext> {
    const { userId, tenantId } = principal;
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, isActive: true, tenant: { status: 'ACTIVE' } },
      include: { membership: true, projectRoles: { where: { tenantId, projectId } } },
    });
    if (!user?.membership || !sessionAllowed(user)) throw new UnauthorizedException();
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, tenantId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Obra no disponible.');
    const ctx = projectContext({
      ...principal, tenantRole: user.membership.role, rolesVersion: user.membership.rolesVersion,
      projectRoles: user.projectRoles,
    }, projectId, action);
    return ctx;
  }
}
