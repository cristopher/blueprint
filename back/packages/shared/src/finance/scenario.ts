import { dateOf, day } from '../planning/calendar';
import { PlanInput, Schedule } from '../planning/contracts';
import { schedulePlan, StartBound } from '../planning/cpm';
import { PlanningConstraint, ScenarioInput, ScenarioInputSchema } from './contracts';
import { clpToUf } from './money';

// Parsed records have a fixed schema and field order. Replays must agree on
// the entire projection, including its version, regardless of arrival order.
function uniqueById<T>(records: T[], key: (row: T) => string): T[] {
  const byId = new Map<string, T>();
  for (const row of records) {
    const id = key(row);
    if (byId.has(id) && JSON.stringify(byId.get(id)) !== JSON.stringify(row)) {
      throw new RangeError('Datos contradictorios para ' + id);
    }
    byId.set(id, row);
  }
  return [...byId.keys()].sort().map(id => byId.get(id)!);
}

function startBounds(baseline: PlanInput, current: PlanInput, constraints: PlanningConstraint[]) {
  const originalTasks = new Set(baseline.tasks.map(task => task.wbs));
  const tasks = new Set(current.tasks.map(task => task.wbs));
  const bounds = new Map<string, StartBound[]>();
  const blockedBy: string[] = [];
  const unmodeledConstraintIds: string[] = [];
  for (const constraint of constraints) {
    const { id, projectId, planVersion, wbs, earliestStart, state, isHardGate } = constraint;
    if (projectId !== current.projectId || planVersion > current.version) {
      throw new RangeError('Obra o versión incompatible en ' + id);
    }
    if (state === 'VERIFIED') continue;
    if (wbs !== null && !tasks.has(wbs)) throw new RangeError('WBS inexistente en ' + id);
    if (wbs !== null && planVersion === baseline.version && !originalTasks.has(wbs)) {
      throw new RangeError('La partida no existe en la versión citada por ' + id);
    }
    if (wbs === null || earliestStart === null) {
      if (isHardGate) blockedBy.push(id);
      else unmodeledConstraintIds.push(id);
      continue;
    }
    const list = bounds.get(wbs) ?? [];
    list.push({ id, earliestStart });
    bounds.set(wbs, list);
  }
  return { bounds, blockedBy, unmodeledConstraintIds };
}

function recover(
  option: NonNullable<ScenarioInput['intervention']>, constraints: PlanningConstraint[],
  plan: PlanInput, baseline: Schedule, current: Schedule,
) {
  const target = constraints.find(c => c.id === option.constraintId);
  if (!target || target.state === 'VERIFIED' || target.isHardGate || !target.wbs || !target.earliestStart) {
    throw new RangeError('La restricción no admite recuperación');
  }
  if (plan.tasks.find(t => t.wbs === target.wbs)?.progress) {
    throw new RangeError('No se puede adelantar una partida ya iniciada');
  }
  // Never measure the original slip from a forecast that already includes it.
  const cited = [current, baseline].find(s => s.version === target.planVersion);
  // Intermediate revisions are immutable and loaded by the project repository.
  const original = cited ? cited.tasks.find(t => t.wbs === target.wbs)?.earlyStart : target.referenceStart;
  if (!original) throw new RangeError('Falta la partida en la versión citada');
  const adjusted = day(target.earliestStart) - option.recoverDays;
  if (adjusted < day(original)) {
    throw new RangeError('La recuperación excede el atraso declarado');
  }
  return { wbs: target.wbs, id: target.id, earliestStart: dateOf(adjusted) };
}

function exposure(baseline: Schedule, forecast: Schedule, daily: bigint, intervention: bigint) {
  const delayDays = Math.max(0, day(forecast.endExclusive) - day(baseline.endExclusive));
  const risk = BigInt(delayDays) * daily;
  return {
    endExclusive: forecast.endExclusive, delayDays,
    riskClp: risk.toString(), interventionClp: intervention.toString(),
    totalClp: (risk + intervention).toString(),
  };
}

export function simulate(input: ScenarioInput) {
  const data = ScenarioInputSchema.parse(input);
  const { current: plan, intervention, valuationDate, siteFixedDailyClp, costVersion } = data;
  if (data.baseline.projectId !== plan.projectId || data.baseline.version > plan.version) {
    throw new RangeError('La línea base no corresponde al plan vigente');
  }
  if (data.baseline.version === plan.version && JSON.stringify(data.baseline) !== JSON.stringify(plan)) {
    throw new RangeError('Una misma versión contiene dos planes distintos');
  }
  const constraints = uniqueById(data.constraints, row => row.id);
  const approvedCosts = uniqueById(data.approvedCosts, row => row.decisionId);
  const baseline = schedulePlan(data.baseline, new Map());
  const current = schedulePlan(plan, new Map());
  const { bounds, blockedBy, unmodeledConstraintIds } = startBounds(data.baseline, plan, constraints);
  const adjustment = intervention && recover(intervention, constraints, plan, baseline, current);
  const ufRate = data.ufRate?.date === valuationDate ? data.ufRate : null;
  const common = {
    baseline, current, blockedBy, unmodeledConstraintIds,
    ufStatus: ufRate ? 'AVAILABLE' as const : 'PENDING' as const,
    assumptions: {
      projectId: plan.projectId, calendar: plan.calendar,
      baselineVersion: baseline.version, currentVersion: current.version,
      valuationDate, ufRate, siteFixedDailyClp, costVersion,
      constraints, approvedCosts, intervention: intervention ?? null,
    },
  };
  if (blockedBy.length) {
    return {
      ...common, status: 'BLOCKED' as const,
      forecast: null, withoutAction: null, endExclusive: null, delayDays: null, recoveredDays: null,
      riskClp: null, interventionClp: null, totalClp: null, projectedBenefitClp: null,
      riskUf: null, interventionUf: null, totalUf: null, projectedBenefitUf: null,
    };
  }

  const daily = BigInt(siteFixedDailyClp);
  const approved = approvedCosts.reduce((sum, cost) =>
    sum + BigInt(cost.actualCostClp ?? cost.costClp), 0n);
  const waiting = schedulePlan(plan, bounds);
  const withoutAction = exposure(baseline, waiting, daily, approved);
  let forecast = waiting;
  if (adjustment) {
    const affected = bounds.get(adjustment.wbs)!;
    bounds.set(adjustment.wbs, affected.map(bound => bound.id === adjustment.id ? adjustment : bound));
    forecast = schedulePlan(plan, bounds);
  }
  const amounts = exposure(baseline, forecast, daily, approved + BigInt(intervention?.costClp ?? '0'));
  const projectedBenefitClp = (BigInt(withoutAction.totalClp) - BigInt(amounts.totalClp)).toString();
  const toUf = (clp: string) => ufRate ? clpToUf(clp, ufRate.clpPerUf) : null;
  return {
    ...common, status: 'FORECAST' as const, forecast, withoutAction, ...amounts, projectedBenefitClp,
    recoveredDays: day(waiting.endExclusive) - day(forecast.endExclusive),
    riskUf: toUf(amounts.riskClp), interventionUf: toUf(amounts.interventionClp),
    totalUf: toUf(amounts.totalClp), projectedBenefitUf: toUf(projectedBenefitClp),
  };
}

export type Scenario = ReturnType<typeof simulate>;
