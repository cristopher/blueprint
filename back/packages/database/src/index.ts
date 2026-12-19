import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

export function createPrismaClient(): PrismaClient {
  return new PrismaClient();
}

export { initializeBudget } from './budgets';
export { demoEnabled } from './demo';
export * from './scoped-client';
export * from './plans';
export { scopedClient as createScopedPrismaClient, inProject as runWithProjectScope,
  currentProject as getProjectScope, type ProjectContext as ProjectScopeContext } from './scoped-client';
