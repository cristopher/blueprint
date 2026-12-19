import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { initializeBudget, PrismaClient } from '@destraba/database';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
    // Older registration and seed paths created projects without any accounts.
    const missing = await this.project.findMany({
      where: { budgetAccounts: { none: {} } },
      select: { id: true, tenantId: true },
    });
    for (const project of missing) await initializeBudget(this, project);
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
