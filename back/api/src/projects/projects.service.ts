import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { DEFAULT_WORKING_HOURS, WorkingHoursSchema } from '@destraba/shared';
import { BudgetAccountType } from '@destraba/database';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUserContext } from '../common/tenant-context';

const CreateProjectSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(120),
  location: z.string().optional(),
  siteFixedDailyClp: z.number().int().min(0).default(1200000),
  workingHours: WorkingHoursSchema.optional(),
});

const CreateBuildingSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(80),
  floors: z.number().int().min(1).max(120).default(5),
});

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(ctx: AuthUserContext) {
    const isPortfolioRole =
      ctx.tenantRole === 'TENANT_ADMIN' || ctx.tenantRole === 'OPERATIONS_MANAGER';

    const allowedProjectIds = ctx.projectRoles.map((r) => r.projectId);

    const projects = await this.prisma.project.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(!isPortfolioRole ? { id: { in: allowedProjectIds } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      include: {
        buildings: { orderBy: { code: 'asc' } },
        budgetAccounts: { orderBy: { code: 'asc' } },
        stocks: {
          include: { resource: true },
        },
        purchaseOrders: {
          include: { resource: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    return projects;
  }

  async create(ctx: AuthUserContext, input: unknown) {
    const parsed = CreateProjectSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten().fieldErrors);
    }

    const project = await this.prisma.$transaction(async (tx) => {
      const p = await tx.project.create({
        data: {
          tenantId: ctx.tenantId,
          code: parsed.data.code.toUpperCase(),
          name: parsed.data.name,
          location: parsed.data.location,
          siteFixedDailyClp: parsed.data.siteFixedDailyClp,
          workingHoursJson: parsed.data.workingHours ?? DEFAULT_WORKING_HOURS,
        },
      });

      const types: Array<{ code: string; type: BudgetAccountType }> = [
        { code: '01', type: BudgetAccountType.MATERIALES },
        { code: '02', type: BudgetAccountType.SUBCONTRATOS },
        { code: '03', type: BudgetAccountType.PERSONAL },
        { code: '04', type: BudgetAccountType.MAQUINARIA_PROPIA },
        { code: '05', type: BudgetAccountType.OTROS_EXPLOTACION },
        { code: '06', type: BudgetAccountType.GASTOS_GENERALES },
        { code: '07', type: BudgetAccountType.OTROS_ADMIN },
      ];

      for (const acc of types) {
        await tx.budgetAccount.create({
          data: {
            tenantId: ctx.tenantId,
            projectId: p.id,
            code: acc.code,
            accountType: acc.type,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId: ctx.tenantId,
          projectId: p.id,
          actorUserId: ctx.userId,
          actorEmail: ctx.email,
          action: 'PROJECT_CREATED',
          payloadJson: { code: p.code, name: p.name },
        },
      });

      return p;
    });

    return project;
  }

  async addBuilding(ctx: AuthUserContext, projectId: string, input: unknown) {
    const parsed = CreateBuildingSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten().fieldErrors);
    }

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, tenantId: ctx.tenantId },
    });
    if (!project) {
      throw new NotFoundException('Obra no encontrada en tu constructora.');
    }

    return this.prisma.projectBuilding.create({
      data: {
        tenantId: ctx.tenantId,
        projectId: project.id,
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        floors: parsed.data.floors,
      },
    });
  }

  async updateWorkingHours(ctx: AuthUserContext, projectId: string, input: unknown) {
    const parsed = WorkingHoursSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten().fieldErrors);
    }

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, tenantId: ctx.tenantId },
    });
    if (!project) {
      throw new NotFoundException('Obra no encontrada en tu constructora.');
    }

    return this.prisma.project.update({
      where: { id: project.id },
      data: { workingHoursJson: parsed.data },
    });
  }
}
