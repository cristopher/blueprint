import { Injectable } from '@nestjs/common';
import { Observable, Subject, filter, map } from 'rxjs';

export interface DomainStreamEvent {
  id: string;
  tenantId: string;
  projectId?: string | null;
  type:
    | 'hse_alert'
    | 'constraint_created'
    | 'decision_resolved'
    | 'notifications_dispatched'
    | 'mission_updated';
  folio?: string;
  title: string;
  detail: string;
  projectName?: string;
  createdAt: string;
}

const HSE_KEYWORDS = [
  'peligro',
  'accidente',
  'caida',
  'caída',
  'derrumbe',
  'fuga',
  'incendio',
  'grua',
  'grúa',
  'arnes',
  'arnés',
  'baranda',
  'electrocucion',
  'electrocución',
  'herido',
  'lesion',
  'lesión',
  'emergencia',
  'riesgo vital',
  'hse',
  'inseguro',
];

export function detectHseCritical(text: string): boolean {
  const norm = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return HSE_KEYWORDS.some((kw) =>
    norm.includes(
      kw
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase(),
    ),
  );
}

export function detectBlockerSignal(text: string): boolean {
  const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // Whole words avoid turning “trabajo” or “preparado” into schedule changes.
  const signal = /\b(?:faltan?|atrasos?|retrasos?|detenid[oa]s?|bloquead[oa]s?|bloqueos?|sin stock|no llego|sin despacho|quiebre|parad[oa]s?|trabas?)\b/g;
  for (const match of normalized.matchAll(signal)) {
    const before = normalized.slice(0, match.index);
    if (!/\b(?:sin|ningun[oa]?|no(?: hay| esta| estamos| hubo| tenemos| se reportan?)?)\s+$/.test(before)) return true;
  }
  return false;
}

// A report can affect CPM only if there is one explicit task and one credible delay.
// Bare single letters and numbers appear too often in ordinary messages.
export function reportedDelay<T extends { wbsCode: string }>(text: string, tasks: T[]) {
  if (!detectBlockerSignal(text) || /[?¿]/.test(text)) return null;
  const days = Array.from(text.matchAll(/(?<![.,\d-])(\d+)\s*d[ií]as?\b/gi), m => Number(m[1]));
  if (days.length !== 1 || days[0] < 1 || days[0] > 365) return null;
  const tokens = text.toUpperCase().match(/[A-Z0-9]+(?:[._-][A-Z0-9]+)*/g) ?? [];
  const matches = tasks.filter(({ wbsCode }) => {
    const code = wbsCode.toUpperCase();
    return tokens.some((token, i) => token === code &&
      ((code.length > 1 && /[A-Z]/.test(code)) || ['WBS', 'PARTIDA', 'TAREA', 'TASK'].includes(tokens[i-1])));
  });
  return matches.length === 1 ? { task: matches[0], slipDays: days[0] } : null;
}

@Injectable()
export class RealtimeEventsService {
  private readonly subject = new Subject<DomainStreamEvent>();
  private readonly recentHseByTenant = new Map<string, DomainStreamEvent[]>();

  emit(event: Omit<DomainStreamEvent, 'id' | 'createdAt'>): DomainStreamEvent {
    const full: DomainStreamEvent = {
      ...event,
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
    };

    if (full.type === 'hse_alert') {
      const list = this.recentHseByTenant.get(full.tenantId) || [];
      list.unshift(full);
      this.recentHseByTenant.set(full.tenantId, list.slice(0, 10));
    }

    this.subject.next(full);
    return full;
  }

  getRecentHse(tenantId: string): DomainStreamEvent[] {
    return this.recentHseByTenant.get(tenantId) || [];
  }

  dismissHse(tenantId: string, eventId: string) {
    const list = this.recentHseByTenant.get(tenantId) || [];
    this.recentHseByTenant.set(
      tenantId,
      list.filter((e) => e.id !== eventId),
    );
    return { ok: true };
  }

  streamForTenant(tenantId: string): Observable<{ data: DomainStreamEvent }> {
    return this.subject.asObservable().pipe(
      filter((evt) => evt.tenantId === tenantId),
      map((evt) => ({ data: evt })),
    );
  }
}
