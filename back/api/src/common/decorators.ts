import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { TenantRole } from '@destraba/shared';
import type { AuthUserContext } from './tenant-context';

export const TENANT_ROLES_KEY = 'tenant_roles';
export const RequireTenantRoles = (...roles: TenantRole[]) =>
  SetMetadata(TENANT_ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUserContext => {
    const req = ctx.switchToHttp().getRequest();
    return req.user as AuthUserContext;
  },
);
