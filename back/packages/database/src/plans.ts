import { Prisma } from '@prisma/client';
import { day } from '@destraba/shared/dist/planning/calendar';
import type { Publication, SavedPlan } from '@destraba/shared/dist/planning/publication';

type PlanRow = Prisma.PlanVersionGetPayload<{ include: { tasks: true } }>;

export function snapshot(row: PlanRow): SavedPlan | null {
  // Older imports stored the first day on their tasks.
  const startDate = row.startDate ?? row.tasks.map(t => t.plannedStart).filter((d): d is string => !!d).sort()[0];
  if (!startDate || !row.tasks.length) return null;
  const ends = new Map(row.tasks.map(t => [t.wbsCode, t.plannedEnd]));
  const calendar = row.calendarJson as { sameDayHandoffs?: Array<{ wbs: string; predecessors: string[] }> } | null;
  const handoffs = new Map(calendar?.sameDayHandoffs?.map(t => [t.wbs, t.predecessors]));
  return {
    version: row.versionNumber, authorId: row.authorId, createdAt: row.createdAt.toISOString(),
    startDate, valuationDate: row.valuationDate ?? startDate,
    calendar: 'CALENDAR_DAYS', siteFixedDailyClp: row.siteFixedDailyClp.toString(),
    ufRate: row.ufRateJson as Publication['ufRate'],
    tasks: row.tasks.map(task => {
      const predecessors = task.predecessorsJson as string[];
      // Legacy imports carry inclusive dates. The Chile sample has partial-day
      // activities spanning two calendar dates and same-day handoffs.
      const dated = !row.startDate && task.plannedStart && task.plannedEnd;
      const durationDays = dated && task.durationDays > 0
        ? day(task.plannedEnd!) - day(task.plannedStart!) + 1
        : task.durationDays;
      const sameDayPredecessors = dated && Array.isArray(predecessors)
        ? predecessors.filter(id => ends.get(id) === task.plannedStart)
        : handoffs.get(task.wbsCode);
      return {
        wbs: task.wbsCode, name: task.name, durationDays, predecessors,
        ...(sameDayPredecessors?.length && { sameDayPredecessors }),
        ...(task.plannedStart && { earliestStart: task.plannedStart }),
        ...(task.progressJson && { progress: task.progressJson as Publication['tasks'][number]['progress'] }),
      };
    }).sort((a, b) => a.wbs < b.wbs ? -1 : 1),
  };
}
