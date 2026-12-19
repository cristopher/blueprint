import { schedule, simulate, type PlanInput } from '@destraba/shared';
import type { SavedPlan } from '@destraba/shared/dist/planning/publication';
import type { PlanningConstraint, PlanningDecision } from '@destraba/database';

export const toPlan = (projectId: string, version: SavedPlan): PlanInput => ({
  projectId, version: version.version, startDate: version.startDate, calendar: version.calendar,
  tasks: version.tasks.map(({ name, ...task }) => task),
});

export function addDays(isoDate: string, delta: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`) + delta * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function projectScenario(
  projectId: string, baseline: SavedPlan, current: SavedPlan,
  constraints: Pick<PlanningConstraint, 'id' | 'status' | 'wbsCode' | 'slipDays'>[],
  decisions: Pick<PlanningDecision, 'id' | 'status' | 'costClp'>[],
  intervention?: { constraintId: string; costClp: string; recoverDays: number },
) {
  const ufRate = current.ufRate && { ...current.ufRate, date: current.valuationDate };
  const basePlan = toPlan(projectId, baseline);
  const currentPlan = toPlan(projectId, current);
  const currentSchedule = schedule(currentPlan);
  const startByWbs = new Map(currentSchedule.tasks.map(t => [t.wbs, t.earlyStart]));

  const activeConstraints = constraints
    .filter((c) => c.status === 'OPEN' || c.status === 'CONFIRMED')
    .map((c) => {
      const targetWbs = startByWbs.has(c.wbsCode)
        ? c.wbsCode
        : null;
      const baseStart = targetWbs && startByWbs.get(targetWbs);
      const slip = Math.max(0, c.slipDays);
      return {
        id: c.id,
        projectId,
        version: 1,
        planVersion: currentPlan.version,
        wbs: targetWbs,
        earliestStart: !baseStart ? null : slip > 0 ? addDays(baseStart, slip) : baseStart,
        state: 'OPEN' as const,
        isHardGate: false,
      };
    });

  const approvedCosts = decisions
    .filter((d) => d.status === 'APPROVED')
    .map((d) => ({
      decisionId: d.id,
      version: 1,
      costClp: d.costClp,
    }));

  return simulate({
    baseline: basePlan,
    current: currentPlan,
    constraints: activeConstraints,
    approvedCosts,
    siteFixedDailyClp: current.siteFixedDailyClp,
    costVersion: current.version,
    valuationDate: current.valuationDate,
    ufRate,
    ...(intervention ? { intervention } : {}),
  });
}
