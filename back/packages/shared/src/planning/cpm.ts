import { dateOf, day } from './calendar';
import { PlanInput, PlanInputSchema, PlanTask, Schedule, ScheduledTask, StartReason } from './contracts';

interface Node {
  task: PlanTask;
  successors: Node[];
  pending: number;
  start: number;
  end: number;
  lateStart: number;
  lateEnd: number;
}

export interface StartBound {
  id: string;
  earliestStart: string;
}

function graph(tasks: PlanTask[]): Map<string, Node> {
  const nodes = new Map<string, Node>();
  for (const task of tasks) {
    if (nodes.has(task.wbs)) throw new RangeError('WBS duplicada: ' + task.wbs);
    nodes.set(task.wbs, {
      task, successors: [], pending: task.predecessors.length,
      start: 0, end: 0, lateStart: 0, lateEnd: 0,
    });
  }
  for (const node of nodes.values()) {
    const { predecessors, sameDayPredecessors = [], wbs } = node.task;
    if (new Set(predecessors).size !== predecessors.length) {
      throw new RangeError('Predecesora repetida en ' + wbs);
    }
    if (new Set(sameDayPredecessors).size !== sameDayPredecessors.length ||
        sameDayPredecessors.some(id => !predecessors.includes(id))) {
      throw new RangeError('Predecesora del mismo día no válida en ' + wbs);
    }
    for (const id of predecessors) {
      const parent = nodes.get(id);
      if (!parent) throw new RangeError('Predecesora inexistente en ' + wbs + ': ' + id);
      parent.successors.push(node);
    }
  }
  return nodes;
}

// Dates are end-exclusive. Zero-day milestones cannot overlap another task.
function leadDays(parent: Node, successor: PlanTask) {
  return parent.end > parent.start && successor.sameDayPredecessors?.includes(parent.task.wbs) ? 1 : 0;
}

export function schedule(input: PlanInput): Schedule {
  return schedulePlan(PlanInputSchema.parse(input), new Map());
}

// Internal entry point for scenarios with already validated, absolute start bounds.
export function schedulePlan(plan: PlanInput, bounds: ReadonlyMap<string, StartBound[]>): Schedule {
  const projectStart = day(plan.startDate);
  const nodes = graph(plan.tasks);
  // Kahn's queue doubles as the topological order for the reverse pass.
  const queue = [...nodes.values()].filter(node => !node.pending);
  let finish = -Infinity;
  for (const node of queue) {
    const { wbs, predecessors, earliestStart, durationDays, progress } = node.task;
    let ready = -Infinity;
    for (const id of predecessors) {
      const parent = nodes.get(id)!;
      ready = Math.max(ready, parent.end - leadDays(parent, node.task));
    }
    if (progress) {
      // Observed dates supersede estimates and cannot be shifted by a new report.
      node.start = day(progress.actualStart);
      if (node.start < ready) throw new RangeError('Inicio real incompatible con predecesoras en ' + wbs);
      node.end = 'actualEndExclusive' in progress
        ? day(progress.actualEndExclusive)
        : day(progress.statusDate) + progress.remainingDays;
    } else {
      node.start = Math.max(projectStart, ready, earliestStart ? day(earliestStart) : -Infinity);
      for (const bound of bounds.get(wbs) ?? []) {
        node.start = Math.max(node.start, day(bound.earliestStart));
      }
      node.end = node.start + durationDays;
    }
    finish = Math.max(finish, node.end);
    for (const next of node.successors) {
      if (--next.pending === 0) queue.push(next);
    }
  }
  if (queue.length !== nodes.size) throw new RangeError('Ciclo en las dependencias del plan');

  for (let i = queue.length - 1; i >= 0; i--) {
    const node = queue[i];
    node.lateEnd = finish;
    for (const next of node.successors) node.lateEnd = Math.min(node.lateEnd, next.lateStart + leadDays(node, next.task));
    node.lateStart = node.lateEnd - (node.end - node.start);
  }

  const tasks = queue.map(({ task, start, end, lateStart, lateEnd }): ScheduledTask => {
    const { wbs, earliestStart, progress } = task;
    const blockingPredecessors = task.predecessors.filter(id => {
      const parent = nodes.get(id)!;
      return parent.end - leadDays(parent, task) === start;
    });
    const bindingConstraintIds = progress ? [] : (bounds.get(wbs) ?? [])
      .filter(bound => day(bound.earliestStart) === start).map(bound => bound.id).sort();
    const startReasons: StartReason[] = [];
    if (progress) {
      startReasons.push('ACTUAL');
    } else {
      if (start === projectStart) startReasons.push('PROJECT_START');
      if (earliestStart && start === day(earliestStart)) startReasons.push('EARLIEST_START');
      if (blockingPredecessors.length) startReasons.push('PREDECESSOR');
      if (bindingConstraintIds.length) startReasons.push('CONSTRAINT');
    }
    return {
      wbs, earlyStart: dateOf(start), earlyEndExclusive: dateOf(end),
      lateStart: dateOf(lateStart), lateEndExclusive: dateOf(lateEnd),
      floatDays: lateStart - start, critical: lateStart === start,
      startReasons, blockingPredecessors, bindingConstraintIds,
    };
  });
  return {
    version: plan.version,
    endExclusive: dateOf(finish),
    lastWorkDay: queue.some(node => node.end > node.start) ? dateOf(finish - 1) : null,
    tasks,
    criticalWbs: tasks.filter(t => t.critical).map(t => t.wbs),
    floatDays: Object.fromEntries(tasks.map(t => [t.wbs, t.floatDays])),
  };
}
