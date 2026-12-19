import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { TenantRole } from '@destraba/shared';
import { TENANT_ROLES_KEY } from '../decorators';
import type { AuthUserContext } from '../tenant-context';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<TenantRole[]>(
      TENANT_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthUserContext | undefined;

    if (!user || !requiredRoles.includes(user.tenantRole)) {
      throw new ForbiddenException(
        'No tienes permisos suficientes para realizar esta acción.',
      );
    }

    return true;
  }
}
