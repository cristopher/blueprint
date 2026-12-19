import { z } from 'zod';
import { LocalDateSchema } from './calendar';

export const IdSchema = z.string().min(1).refine(id => id === id.trim(), 'Identificador con espacios externos');
export const VersionSchema = z.number().int().positive().safe();
export const DaysSchema = z.number().int().nonnegative().safe();

const ProgressSchema = z.union([
  z.object({
    actualStart: LocalDateSchema,
    actualEndExclusive: LocalDateSchema,
  }).strict().refine(p => p.actualStart <= p.actualEndExclusive, 'Fin real anterior al inicio'),
  z.object({
    actualStart: LocalDateSchema,
    statusDate: LocalDateSchema,
    remainingDays: DaysSchema,
  }).strict().refine(p => p.actualStart <= p.statusDate, 'Corte anterior al inicio real'),
]);

export const TaskSchema = z.object({
  wbs: IdSchema,
  durationDays: DaysSchema,
  predecessors: z.array(IdSchema).transform(ids => ids.sort()),
  // These dependencies allow handoff on the predecessor's last work day.
  sameDayPredecessors: z.array(IdSchema).transform(ids => ids.sort()).optional(),
  earliestStart: LocalDateSchema.optional(),
  progress: ProgressSchema.optional(),
}).strict();

export const PlanInputSchema = z.object({
  projectId: IdSchema,
  version: VersionSchema,
  calendar: z.literal('CALENDAR_DAYS'),
  startDate: LocalDateSchema,
  // Canonicalize only parsed copies. Version comparisons and CPM tie breaking
  // must agree even when two callers serialize tasks in different orders.
  tasks: z.array(TaskSchema).min(1).transform(tasks =>
    tasks.sort((a, b) => a.wbs < b.wbs ? -1 : a.wbs > b.wbs ? 1 : 0)),
}).strict();

export type PlanInput = z.infer<typeof PlanInputSchema>;
export type PlanTask = z.infer<typeof TaskSchema>;
export type StartReason = 'PROJECT_START' | 'EARLIEST_START' | 'PREDECESSOR' | 'CONSTRAINT' | 'ACTUAL';

export interface ScheduledTask {
  wbs: string;
  earlyStart: string;
  earlyEndExclusive: string;
  lateStart: string;
  lateEndExclusive: string;
  floatDays: number;
  critical: boolean;
  startReasons: StartReason[];
  blockingPredecessors: string[];
  bindingConstraintIds: string[];
}

export interface Schedule {
  version: number;
  endExclusive: string;
  lastWorkDay: string | null;
  tasks: ScheduledTask[];
  criticalWbs: string[];
  floatDays: Record<string, number>;
}
