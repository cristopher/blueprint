import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { sessionAllowed } from '../../auth/demo-session';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUserContext } from '../tenant-context';
import type { TenantRole } from '@destraba/shared';

interface JwtPayload {
  sub: string;
  tenantId: string;
  email: string;
  tenantRole: TenantRole;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader: string | undefined = req.headers['authorization'];

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Debes iniciar sesión para continuar.');
    }

    const token = authHeader.slice(7).trim();
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Tu sesión expiró o no es válida.');
    }

    if (!payload.sub || !payload.tenantId) throw new UnauthorizedException();
    const user = await this.prisma.user.findFirst({
      where: {
        id: payload.sub,
        tenantId: payload.tenantId,
        isActive: true,
      },
      include: {
        tenant: true,
        membership: true,
        projectRoles: {
          where: { project: { status: 'ACTIVE' } },
          select: { projectId: true, role: true },
        },
      },
    });

    if (!user?.membership || !sessionAllowed(user) || user.tenant.status !== 'ACTIVE') {
      throw new UnauthorizedException('Usuario o constructora inactivos.');
    }

    const userCtx: AuthUserContext = {
      userId: user.id,
      tenantId: user.tenantId,
      tenantSlug: user.tenant.slug,
      tenantName: user.tenant.name,
      email: user.email,
      fullName: user.fullName,
      tenantRole: user.membership.role,
      rolesVersion: user.membership.rolesVersion,
      projectRoles: user.projectRoles.map((r) => ({
        projectId: r.projectId,
        role: r.role,
      })),
    };

    req.user = userCtx;
    return true;
  }
}
