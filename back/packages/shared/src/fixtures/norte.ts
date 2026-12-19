import type { PlanInput } from '../planning/contracts';
import type { PlanningConstraint, ScenarioInput } from '../finance/contracts';

// Synthetic inputs only. PLAN.md §2 uses local dates and exclusive ends.
export function norteFixture() {
  const baseline: PlanInput = {
    projectId: 'norte', version: 1, calendar: 'CALENDAR_DAYS', startDate: '2026-12-14',
    tasks: [
      { wbs: 'A', durationDays: 2, predecessors: [] },
      { wbs: 'B', durationDays: 4, predecessors: ['A'] },
      { wbs: 'C', durationDays: 2, predecessors: ['A'] },
      { wbs: 'D', durationDays: 1, predecessors: ['B', 'C'] },
    ],
  };
  const current = structuredClone(baseline);
  current.version = 2;
  current.tasks[0].progress = { actualStart: '2026-12-14', actualEndExclusive: '2026-12-16' };
  const input: ScenarioInput = {
    baseline, current, constraints: [], approvedCosts: [],
    siteFixedDailyClp: '1200000', costVersion: 1, valuationDate: '2026-12-16',
    ufRate: { date: '2026-12-16', clpPerUf: '40000', source: 'Ficticia' },
  };
  const steel: PlanningConstraint = {
    id: 'steel', version: 1, projectId: 'norte', wbs: 'B', planVersion: 2,
    state: 'ASSIGNED', earliestStart: '2026-12-19', isHardGate: false,
  };
  const paint = { ...steel, id: 'paint', wbs: 'C', earliestStart: '2026-12-18' };
  const express = { constraintId: 'steel', recoverDays: 2, costClp: '400000' };
  return { input, steel, paint, express };
}
