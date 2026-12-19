import { AsyncLocalStorage } from 'async_hooks';
import { PrismaClient } from '@prisma/client';

export interface ProjectScopeContext {
  tenantId: string;
  projectId?: string;
  userId?: string;
  action?: 'read' | 'write';
}

const scopeStorage = new AsyncLocalStorage<ProjectScopeContext>();

const TENANT_SCOPED_MODELS = new Set([
  'Project',
  'ProjectBuilding',
  'UserProjectRole',
  'BudgetAccount',
  'ResourceItem',
  'InventoryStock',
  'PurchaseOrder',
  'SiteEvent',
  'AuditLog',
  'ExternalContact',
  'QrPoint',
  'PlanVersion',
  'GanttTask',
  'PlanningConstraint',
  'PlanningDecision',
  'ActionItem',
  'AutomationRule',
  'AutomationRun',
  'AgentMission',
  'MissionAttempt',
]);

const PROJECT_SCOPED_MODELS = new Set([
  'ProjectBuilding',
  'UserProjectRole',
  'BudgetAccount',
  'ResourceItem',
  'InventoryStock',
  'PurchaseOrder',
  'ExternalContact',
  'QrPoint',
  'PlanVersion',
  'GanttTask',
]);

export function runWithProjectScope<T>(
  ctx: ProjectScopeContext,
  fn: () => T,
): T {
  return scopeStorage.run(Object.freeze({ ...ctx }), fn);
}

export function getProjectScope(): ProjectScopeContext | undefined {
  return scopeStorage.getStore();
}

export function createScopedPrismaClient(base: PrismaClient) {
  return base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!model || !TENANT_SCOPED_MODELS.has(model)) {
            return query(args);
          }

          const ctx = scopeStorage.getStore();
          if (!ctx) {
            return query(args);
          }

          const scopedWhere: Record<string, unknown> = { tenantId: ctx.tenantId };
          if (ctx.projectId && PROJECT_SCOPED_MODELS.has(model)) {
            scopedWhere.projectId = ctx.projectId;
          } else if (ctx.projectId && model === 'Project') {
            scopedWhere.id = ctx.projectId;
          }

          const nextArgs = (args ? { ...args } : {}) as Record<string, any>;

          if (
            operation === 'findMany' ||
            operation === 'findFirst' ||
            operation === 'count' ||
            operation === 'aggregate' ||
            operation === 'groupBy' ||
            operation === 'updateMany' ||
            operation === 'deleteMany'
          ) {
            nextArgs.where = nextArgs.where
              ? { AND: [nextArgs.where, scopedWhere] }
              : scopedWhere;
          } else if (operation === 'create' && nextArgs.data) {
            nextArgs.data = {
              ...nextArgs.data,
              tenantId: ctx.tenantId,
              ...(ctx.projectId && PROJECT_SCOPED_MODELS.has(model)
                ? { projectId: ctx.projectId }
                : {}),
            };
          }

          return query(nextArgs);
        },
      },
    },
  });
}
