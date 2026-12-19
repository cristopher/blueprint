import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { validationError, onDuplicate } from '../common/validation';
import { DEFAULT_WORKING_HOURS, WorkingHoursSchema } from '@destraba/shared';
import { initializeBudget, Prisma } from '@destraba/database';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUserContext } from '../common/tenant-context';

const CreateProjectSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  location: z.string().optional(),
  siteFixedDailyClp: z.number().int().min(0).max(2147483647).default(1200000),
  workingHours: WorkingHoursSchema.optional(),
});

const CreateBuildingSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(80),
  floors: z.number().int().min(1).max(120).default(5),
});

const MaterialReceiptSchema = z.object({
  quantity: z.number().finite().positive().max(1_000_000_000)
    .multipleOf(0.001, 'usa hasta tres decimales'),
  material: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('new'),
      sku: z.string().trim().toUpperCase().min(1).max(40),
      name: z.string().trim().min(2).max(120),
      unit: z.string().trim().min(1).max(24),
    }).strict(),
    z.object({ kind: z.literal('existing'), resourceId: z.string().trim().min(1) }).strict(),
  ]),
}).strict();

const DispatchRequestSchema = z.object({
  expectedRemainingQty: z.number().finite().positive(),
}).strict();

const UpdateProjectSchema = CreateProjectSchema.pick({ name: true, siteFixedDailyClp: true })
  .partial().strict().refine(data => Object.keys(data).length > 0, 'Indica qué modificar.');
const UpdateBuildingSchema = CreateBuildingSchema.partial().strict()
  .refine(data => Object.keys(data).length > 0, 'Indica qué modificar.');

function onMissing(message: string) {
  return (error: unknown): never => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new NotFoundException(message);
    }
    throw error;
  };
}

function audit(ctx: AuthUserContext, projectId: string, action: string, payloadJson: Prisma.InputJsonObject) {
  return {
    tenantId: ctx.tenantId, projectId, actorUserId: ctx.userId, actorEmail: ctx.email,
    action, payloadJson,
  };
}

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(ctx: AuthUserContext) {
    const isPortfolioRole =
      ctx.tenantRole === 'TENANT_ADMIN' || ctx.tenantRole === 'OPERATIONS_MANAGER';

    const allowedProjectIds = ctx.projectRoles.map((r) => r.projectId);

    const projects = await this.prisma.project.findMany({
      where: {
        tenantId: ctx.tenantId, status: 'ACTIVE',
        ...(!isPortfolioRole ? { id: { in: allowedProjectIds } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      include: {
        buildings: { orderBy: { code: 'asc' } },
        budgetAccounts: { orderBy: { code: 'asc' } },
        resources: isPortfolioRole && {
          where: { resourceType: 'MATERIAL' },
          select: { id: true, sku: true, name: true, unit: true },
          orderBy: { name: 'asc' },
        },
        stocks: {
          orderBy: { resource: { name: 'asc' } },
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
      throw validationError(parsed.error);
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
      }).catch(onDuplicate('Ya existe una obra con ese código en tu constructora.'));

      await initializeBudget(tx, p);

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

  async updateProject(ctx: AuthUserContext, projectId: string, input: unknown) {
    const parsed = UpdateProjectSchema.safeParse(input);
    if (!parsed.success) throw validationError(parsed.error);

    return this.prisma.$transaction(async tx => {
      const project = await tx.project.update({
        where: { id: projectId, tenantId: ctx.tenantId, status: 'ACTIVE' },
        data: parsed.data,
      }).catch(onMissing('Obra no encontrada en tu constructora.'));
      await tx.auditLog.create({ data: audit(ctx, projectId, 'PROJECT_UPDATED', parsed.data) });
      return project;
    });
  }

  async addBuilding(ctx: AuthUserContext, projectId: string, input: unknown) {
    const parsed = CreateBuildingSchema.safeParse(input);
    if (!parsed.success) {
      throw validationError(parsed.error);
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
    }).catch(onDuplicate('Ya existe un edificio con ese código en esta obra.'));
  }

  private buildingWhere(ctx: AuthUserContext, projectId: string, buildingId: string) {
    return { id: buildingId, tenantId: ctx.tenantId, projectId, project: { status: 'ACTIVE' } };
  }

  async updateBuilding(ctx: AuthUserContext, projectId: string, buildingId: string, input: unknown) {
    const parsed = UpdateBuildingSchema.safeParse(input);
    if (!parsed.success) throw validationError(parsed.error);
    const data = parsed.data;
    if (data.code) data.code = data.code.toUpperCase();

    return this.prisma.$transaction(async tx => {
      const building = await tx.projectBuilding.update({
        where: this.buildingWhere(ctx, projectId, buildingId),
        data,
      }).catch(onMissing('Edificio no encontrado en esta obra.'))
        .catch(onDuplicate('Ya existe un edificio con ese código en esta obra.'));
      await tx.auditLog.create({ data: audit(ctx, projectId, 'BUILDING_UPDATED', { buildingId, ...data }) });
      return building;
    });
  }

  async deleteBuilding(ctx: AuthUserContext, projectId: string, buildingId: string) {
    return this.prisma.$transaction(async tx => {
      const { code, name, floors } = await tx.projectBuilding.delete({
        where: this.buildingWhere(ctx, projectId, buildingId),
      }).catch(onMissing('Edificio no encontrado en esta obra.'));
      await tx.auditLog.create({
        data: audit(ctx, projectId, 'BUILDING_DELETED', { buildingId, code, name, floors }),
      });
      return { ok: true };
    });
  }

  async receiveMaterial(ctx: AuthUserContext, projectId: string, input: unknown) {
    const parsed = MaterialReceiptSchema.safeParse(input);
    if (!parsed.success) throw validationError(parsed.error);
    const { quantity, material } = parsed.data;
    const scope = { tenantId: ctx.tenantId, projectId };

    return this.prisma.$transaction(async tx => {
      const project = await tx.project.findFirst({
        where: { tenantId: ctx.tenantId, id: projectId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!project) throw new NotFoundException('Obra no encontrada en tu constructora.');

      const resource = material.kind === 'new'
        ? await tx.resourceItem.create({
            data: { ...scope, resourceType: 'MATERIAL', sku: material.sku, name: material.name, unit: material.unit },
          }).catch(onDuplicate('Ese código ya existe en la obra. Selecciona el material o usa otro código.'))
        : await tx.resourceItem.findFirst({
            where: { ...scope, id: material.resourceId, resourceType: 'MATERIAL' },
          });
      if (!resource) throw new NotFoundException('Material no encontrado en esta obra.');

      const resourceId = resource.id;
      const stock = await tx.inventoryStock.upsert({
        where: { projectId_resourceId: { projectId, resourceId } },
        create: { ...scope, resourceId, onHandQty: quantity, availableQty: quantity },
        update: { onHandQty: { increment: quantity }, availableQty: { increment: quantity }, syncedAt: new Date() },
      });
      await tx.auditLog.create({
        data: audit(ctx, projectId, 'MATERIAL_RECEIVED', { resourceId, sku: resource.sku, quantity, unit: resource.unit }),
      });
      return stock;
    });
  }

  async requestDispatch(ctx: AuthUserContext, projectId: string, orderId: string, input: unknown) {
    const parsed = DispatchRequestSchema.safeParse(input);
    if (!parsed.success) throw validationError(parsed.error);
    const scope = { id: orderId, tenantId: ctx.tenantId, projectId, project: { status: 'ACTIVE' } };

    return this.prisma.$transaction(async tx => {
      const order = await tx.purchaseOrder.findFirst({ where: scope });
      if (!order) throw new NotFoundException('Orden de compra no encontrada en esta obra.');

      // Only one request may claim the exact open balance confirmed in the UI.
      const { count } = await tx.purchaseOrder.updateMany({
        where: { ...scope, status: 'OPEN', dispatchRequested: false, remainingQty: parsed.data.expectedRemainingQty },
        data: { dispatchRequested: true },
      });
      if (!count) throw new ConflictException('La orden cambió o el despacho ya se solicitó. Actualiza la vista.');
      await tx.auditLog.create({
        data: audit(ctx, projectId, 'DISPATCH_REQUESTED', {
          orderId, poNumber: order.poNumber, quantity: parsed.data.expectedRemainingQty,
        }),
      });
      return { ok: true };
    });
  }

  async updateWorkingHours(ctx: AuthUserContext, projectId: string, input: unknown) {
    const parsed = WorkingHoursSchema.safeParse(input);
    if (!parsed.success) {
      throw validationError(parsed.error);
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
