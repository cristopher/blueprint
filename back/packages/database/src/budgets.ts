import type { BudgetAccountType, Prisma, Project } from '@prisma/client';

const accounts: Record<string, BudgetAccountType> = {
  '01': 'MATERIALES',
  '02': 'SUBCONTRATOS',
  '03': 'PERSONAL',
  '04': 'MAQUINARIA_PROPIA',
  '05': 'OTROS_EXPLOTACION',
  '06': 'GASTOS_GENERALES',
  '07': 'OTROS_ADMIN',
};

export function initializeBudget(
  db: Pick<Prisma.TransactionClient, 'budgetAccount'>,
  project: Pick<Project, 'id' | 'tenantId'>,
) {
  return db.budgetAccount.createMany({
    data: Object.entries(accounts).map(([code, accountType]) => ({
      tenantId: project.tenantId, projectId: project.id, code, accountType,
    })),
    skipDuplicates: true,
  });
}
