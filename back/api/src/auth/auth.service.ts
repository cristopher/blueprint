import { sessionAllowed } from './demo-session';
import { initializeBudget } from '@destraba/database';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { validationError, onDuplicate } from '../common/validation';
import { DEFAULT_WORKING_HOURS, getWaConfig } from '@destraba/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUserContext } from '../common/tenant-context';

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const RegisterTenantSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  companySlug: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9-]+$/, 'Solo minúsculas, números y guiones'),
  rut: z.string().optional(),
  fullName: z.string().trim().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().optional(),
  initialProjectName: z.string().trim().min(2).max(120).optional(),
});

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  private hashToken(raw: string): string {
    return crypto.createHash('sha256').update(raw).digest('hex');
  }

  private async issueTokens(user: {
    id: string;
    tenantId: string;
    email: string;
    membership: { role: string } | null;
    isDemo: boolean;
  }) {
    if (!user.membership || !sessionAllowed(user)) throw new UnauthorizedException();
    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        tenantId: user.tenantId,
        email: user.email,
        tenantRole: user.membership.role,
      },
      {
        expiresIn: (process.env.JWT_ACCESS_EXPIRES_IN || '15m') as '15m',
      },
    );

    const rawRefresh = crypto.randomBytes(40).toString('hex');
    const days = Number(process.env.JWT_REFRESH_EXPIRES_DAYS || '7');
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hashToken(rawRefresh),
        expiresAt,
      },
    });

    return { accessToken, refreshToken: rawRefresh };
  }

  async login(input: unknown) {
    const parsed = LoginSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException('Correo o contraseña con formato inválido.');
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        membership: true,
        tenant: true,
        projectRoles: { where: { project: { status: 'ACTIVE' } }, select: { projectId: true, role: true } },
      },
    });

    if (!user?.membership || !sessionAllowed(user) || !user.isActive || user.tenant.status !== 'ACTIVE') {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    const tokens = await this.issueTokens(user);

    await this.prisma.auditLog.create({
      data: {
        tenantId: user.tenantId,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'AUTH_LOGIN',
      },
    });

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        tenantRole: user.membership.role,
        tenant: {
          id: user.tenant.id,
          slug: user.tenant.slug,
          name: user.tenant.name,
          defaultCurrency: user.tenant.defaultCurrency,
        },
        projectRoles: user.projectRoles,
      },
    };
  }

  async registerTenant(input: unknown) {
    const parsed = RegisterTenantSchema.safeParse(input);
    if (!parsed.success) {
      throw validationError(parsed.error);
    }

    const data = parsed.data;
    const email = data.email.trim().toLowerCase();

    const [existingSlug, existingEmail] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { slug: data.companySlug } }),
      this.prisma.user.findUnique({ where: { email } }),
    ]);

    const reservedSlugs = [getWaConfig().tenantSlug, process.env.VOICE_DEFAULT_TENANT_SLUG?.trim()];
    if (existingSlug || reservedSlugs.includes(data.companySlug)) {
      throw new ConflictException('Ya existe una constructora con ese identificador.');
    }
    if (existingEmail) {
      throw new ConflictException('Ya existe una cuenta registrada con ese correo.');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);

    const created = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          slug: data.companySlug,
          name: data.companyName,
          rut: data.rut,
        },
      });

      const user = await tx.user.create({
        include: { membership: true },
        data: {
          tenantId: tenant.id,
          email,
          passwordHash,
          fullName: data.fullName,
          phone: data.phone,
          membership: { create: { role: 'TENANT_ADMIN' } },
        },
      });

      const project = await tx.project.create({
        data: {
          tenantId: tenant.id,
          code: 'OBRA-01',
          name: data.initialProjectName || 'Obra Principal',
          workingHoursJson: DEFAULT_WORKING_HOURS,
        },
      });

      await initializeBudget(tx, project);

      await tx.projectBuilding.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          code: 'ED-01',
          name: 'Edificio 1',
          floors: 5,
        },
      });

      await tx.userProjectRole.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          projectId: project.id,
          role: 'SITE_ADMIN',
        },
      });

      return { tenant, user, project };
    }).catch(onDuplicate('El identificador o correo ya está en uso.'));

    const tokens = await this.issueTokens(created.user);

    return {
      ...tokens,
      user: {
        id: created.user.id,
        email: created.user.email,
        fullName: created.user.fullName,
        tenantRole: 'TENANT_ADMIN',
        tenant: {
          id: created.tenant.id,
          slug: created.tenant.slug,
          name: created.tenant.name,
          defaultCurrency: created.tenant.defaultCurrency,
        },
        projectRoles: [{ projectId: created.project.id, role: 'SITE_ADMIN' }],
      },
    };
  }

  async refresh(refreshToken: string) {
    if (typeof refreshToken !== 'string' || !refreshToken) {
      throw new UnauthorizedException('Token de renovación ausente.');
    }

    const tokenHash = this.hashToken(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { tenant: true, membership: true } } },
    });

    if (
      !stored ||
      stored.revokedAt ||
      stored.expiresAt < new Date() ||
      !stored.user.isActive || !sessionAllowed(stored.user) || !stored.user.membership ||
      stored.user.tenant.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Token de renovación inválido o vencido.');
    }

    const consumed = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });

    if (consumed.count !== 1) {
      throw new UnauthorizedException('Token de renovación inválido o vencido.');
    }
    return this.issueTokens(stored.user);
  }

  async logout(refreshToken?: string) {
    if (typeof refreshToken !== 'string' || !refreshToken) return { ok: true };
    const tokenHash = this.hashToken(refreshToken);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }

  async me(ctx: AuthUserContext) {
    const user = await this.prisma.user.findFirst({
      where: { id: ctx.userId, tenantId: ctx.tenantId },
      include: {
        membership: true,
        tenant: true,
        projectRoles: {
          where: { project: { status: 'ACTIVE' } },
          include: { project: { select: { id: true, name: true, code: true } } },
        },
      },
    });
    if (!user?.membership || !sessionAllowed(user)) throw new UnauthorizedException();

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      tenantRole: user.membership.role,
      tenant: {
        id: user.tenant.id,
        slug: user.tenant.slug,
        name: user.tenant.name,
        defaultCurrency: user.tenant.defaultCurrency,
        corporateFixedHrMonthlyClp: user.tenant.corporateFixedHrMonthlyClp,
      },
      projectRoles: user.projectRoles.map((r) => ({
        projectId: r.projectId,
        projectName: r.project.name,
        projectCode: r.project.code,
        role: r.role,
      })),
    };
  }
}
