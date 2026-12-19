import { z } from 'zod';
import { LocalDateSchema } from '../planning/calendar';
import { DaysSchema, IdSchema, PlanInputSchema, VersionSchema } from '../planning/contracts';
import { CostClpSchema, UfPriceSchema } from './money';

// The calculation needs only this projection of a confirmed constraint.
const ConstraintSchema = z.object({
  id: IdSchema,
  projectId: IdSchema,
  version: VersionSchema,
  planVersion: VersionSchema,
  referenceStart: LocalDateSchema.optional(),
  wbs: IdSchema.nullable(),
  earliestStart: LocalDateSchema.nullable(),
  state: z.enum(['OPEN', 'ASSIGNED', 'RESOLVED', 'VERIFIED']),
  isHardGate: z.boolean(),
}).strict();

const ApprovedCostSchema = z.object({
  decisionId: IdSchema,
  version: VersionSchema,
  costClp: CostClpSchema,
  actualCostClp: CostClpSchema.optional(),
}).strict();

const InterventionSchema = z.object({
  constraintId: IdSchema,
  recoverDays: DaysSchema,
  costClp: CostClpSchema,
}).strict();

export const ScenarioInputSchema = z.object({
  baseline: PlanInputSchema,
  current: PlanInputSchema,
  constraints: z.array(ConstraintSchema),
  approvedCosts: z.array(ApprovedCostSchema),
  siteFixedDailyClp: CostClpSchema,
  costVersion: VersionSchema,
  valuationDate: LocalDateSchema,
  ufRate: z.object({
    date: LocalDateSchema,
    clpPerUf: UfPriceSchema,
    source: IdSchema,
  }).strict().nullish(),
  intervention: InterventionSchema.optional(),
}).strict();

export type ScenarioInput = z.infer<typeof ScenarioInputSchema>;
export type PlanningConstraint = z.infer<typeof ConstraintSchema>;
