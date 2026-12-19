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

const BLOCKER_KEYWORDS = [
  'falta ',
  'faltan ',
  'atraso',
  'retraso',
  'detenido',
  'detenida',
  'bloqueado',
  'bloqueo',
  'sin stock',
  'no llego',
  'no llegó',
  'sin despacho',
  'quiebre',
  'parado',
  'parada',
  'traba',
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
  const norm = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return BLOCKER_KEYWORDS.some((kw) =>
    norm.includes(
      kw
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase(),
    ),
  );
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
