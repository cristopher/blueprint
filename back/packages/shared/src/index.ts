import { z } from 'zod';

export const TenantRoles = [
  'TENANT_ADMIN',
  'OPERATIONS_MANAGER',
  'MEMBER',
] as const;
export type TenantRole = (typeof TenantRoles)[number];

export const ProjectRoles = [
  'SITE_ADMIN',
  'SITE_CHIEF',
  'FIELD_CHIEF',
  'MACHINERY_CHIEF',
  'BIM_COORDINATOR',
  'HSE_OFFICER',
  'WAREHOUSE_KEEPER',
  'PROCUREMENT',
  'OPERATOR',
  'AUDITOR_ITO',
] as const;
export type ProjectRole = (typeof ProjectRoles)[number];

export const Categories4M = [
  'MANO_DE_OBRA',
  'MATERIALES',
  'MAQUINARIA',
  'METODO',
] as const;
export type Category4M = (typeof Categories4M)[number];

export const WorkingHoursSchema = z.object({
  timezone: z.string().default('America/Santiago'),
  days: z
    .array(z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']))
    .default(['MON', 'TUE', 'WED', 'THU', 'FRI']),
  start: z.string().regex(/^\d{2}:\d{2}$/).default('08:00'),
  end: z.string().regex(/^\d{2}:\d{2}$/).default('18:00'),
  holidays: z.array(z.string()).default([]),
});
export type WorkingHoursPolicy = z.infer<typeof WorkingHoursSchema>;

export const DEFAULT_WORKING_HOURS: WorkingHoursPolicy = {
  timezone: 'America/Santiago',
  days: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
  start: '08:00',
  end: '18:00',
  holidays: [],
};

export const WA_REDIS_KEYS = {
  STATUS: 'destraba:wa:status',
  QR: 'destraba:wa:qr',
  INFO: 'destraba:wa:info',
  UPDATED_AT: 'destraba:wa:updated_at',
} as const;

export const WA_QUEUES = {
  INBOUND: 'wa-in',
  OUTBOUND: 'wa-out',
} as const;

export interface WaInboundJob {
  externalId: string;
  from: string;
  chatName: string;
  isGroup: boolean;
  author?: string;
  body: string;
  timestampIso: string;
}

export interface WaOutboundJob {
  tenantId: string;
  projectId?: string;
  to: string;
  message: string;
  requestedByUserId: string;
}

export const TENANT_ROLE_LABELS: Record<TenantRole, string> = {
  TENANT_ADMIN: 'Administrador de Constructora',
  OPERATIONS_MANAGER: 'Gerente de Operaciones',
  MEMBER: 'Integrante de Obra',
};

export const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  SITE_ADMIN: 'Administrador de Obra',
  SITE_CHIEF: 'Jefe de Obra / Oficina Técnica',
  FIELD_CHIEF: 'Jefe de Terreno',
  MACHINERY_CHIEF: 'Jefe de Maquinaria',
  BIM_COORDINATOR: 'Coordinador BIM',
  HSE_OFFICER: 'Prevencionista de Riesgos',
  WAREHOUSE_KEEPER: 'Bodeguero',
  PROCUREMENT: 'Adquisiciones',
  OPERATOR: 'Operador de Máquina',
  AUDITOR_ITO: 'Auditor / ITO (Solo lectura)',
};
