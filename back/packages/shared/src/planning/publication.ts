import type { PlanInput, PlanTask } from './contracts';

export type NamedTask = PlanTask & { name: string };
export interface Publication {
  startDate: string;
  valuationDate: string;
  siteFixedDailyClp: string;
  calendar: PlanInput['calendar'];
  tasks: NamedTask[];
  ufRate: { clpPerUf: string; source: string } | null;
}
export interface SavedPlan extends Publication {
  version: number;
  authorId: string | null;
  createdAt: string;
}
