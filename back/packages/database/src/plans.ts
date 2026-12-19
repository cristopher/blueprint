import { Prisma } from '@prisma/client';
import type { Publication, SavedPlan } from '@destraba/shared/dist/planning/publication';

type PlanRow = Prisma.PlanVersionGetPayload<{ include: { tasks: true } }>;

export function snapshot(row: PlanRow): SavedPlan {
  // Older imports stored the first day on their tasks.
  const startDate = row.startDate ?? row.tasks.map(t => t.plannedStart).filter((d): d is string => !!d).sort()[0];
  if (!startDate) throw new Error('Plan sin fecha de inicio.');
  return {
    version: row.versionNumber, authorId: row.authorId, createdAt: row.createdAt.toISOString(),
    startDate, valuationDate: row.valuationDate ?? startDate,
    calendar: 'CALENDAR_DAYS', siteFixedDailyClp: row.siteFixedDailyClp.toString(),
    ufRate: row.ufRateJson as Publication['ufRate'],
    tasks: row.tasks.map(task => ({
      wbs: task.wbsCode, name: task.name, durationDays: task.durationDays,
      predecessors: task.predecessorsJson as string[],
      ...(task.plannedStart && { earliestStart: task.plannedStart }),
      ...(task.progressJson && { progress: task.progressJson as Publication['tasks'][number]['progress'] }),
    })).sort((a, b) => a.wbs < b.wbs ? -1 : 1),
  };
}
