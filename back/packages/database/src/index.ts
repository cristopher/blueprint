import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

export function createPrismaClient(): PrismaClient {
  return new PrismaClient();
}

export { initializeBudget } from './budgets';
export {
  createScopedPrismaClient,
  getProjectScope,
  runWithProjectScope,
  type ProjectScopeContext,
} from './scoped-client';
