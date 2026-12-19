import { PROJECT_ROLE_LABELS, TENANT_ROLE_LABELS } from '@destraba/shared';
import { normalized } from '../common/normalized';

export const proposalInstructions = [
  'Cargos de obra: ' + JSON.stringify(PROJECT_ROLE_LABELS) + '. Niveles de constructora: ' + JSON.stringify(TENANT_ROLE_LABELS) + '.',
  'Jefe o jefa de terreno = FIELD_CHIEF. Jefe o jefa de obra = SITE_CHIEF. Administrador o administradora de obra = SITE_ADMIN, con alcance solo en esa obra. Agregar un cargo conserva los anteriores (operation add).',
  'Los campos con ? son opcionales. Omítelos si faltan, sin pedirlos ni rellenarlos con null. La aplicación valida permisos y resuelve nombres y cargos antes de mostrar la propuesta.',
  'create_project requiere solo nombre y código. create_contact requiere nombre y correo o teléfono. Empresa, canal y SLA son opcionales. Para editar un contacto identificado por nombre usa update_contact con contact y solo los cambios pedidos, por ejemplo specialty.',
  'Para hse_report bastan obra, frente, responsable y descripción del riesgo. Las vinculaciones a Gantt y checklist son opcionales.',
  'Para send_whatsapp y start_call usa en to el cargo sin artículo, nombre o teléfono. No preguntes el modo, omite mode salvo petición explícita. Una pregunta para el destinatario ya es un objetivo de llamada completo. Conserva la pregunta en objective sin pedir la respuesta.',
];

// The directory accepts a display title, while assignment tools expect the enum code.
const roles = Object.entries(PROJECT_ROLE_LABELS).map(([code, label]) => {
  const title = label.split(' (')[0];
  const aliases = [code, title, ...title.split(' / ')].map(normalized);
  return { code, title: title.split(' / ')[0], aliases };
});

function normalizeTitle(text: string) {
  return normalized(text).replace(/\bjefa\b/g, 'jefe')
    .replace(/\b(administrador|coordinador|operador|auditor)a\b/g, '$1')
    .replace(/\bbodeguera\b/g, 'bodeguero');
}

function projectRoles(text: string) {
  const words = ' ' + normalizeTitle(text).replace(/[^a-z0-9_]+/g, ' ') + ' ';
  return roles.filter(role => role.aliases.some(alias => words.includes(' ' + alias + ' ')));
}

const clearableContactFields: Record<string, RegExp> = {
  phone: /\b(?:telefono|celular|movil|fono)\b/, email: /\b(?:correo|email|e-mail)\b/,
  company: /\b(?:empresa|compania)\b/, specialty: /\bespecialidad\b/, roleLabel: /\b(?:cargo|rol)\b/,
  erpSupplierMatch: /\berp\b/, agentNotes: /\bnotas?\b/,
};

// Optional nulls from the planner are not permission to clear fields or move a contact.
export function refineProposal(tool: string, args: Record<string, unknown>, message: string) {
  if (!['assign_role', 'create_user', 'create_project', 'create_contact', 'update_contact',
    'hse_report', 'send_whatsapp', 'start_call'].includes(tool)) return;

  // A login like bodeguero@… or tenant_admin@… does not request that role.
  const text = normalized(message).replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/g, '');
  if (tool === 'assign_role' || tool === 'create_user') {
    const mentioned = projectRoles(text);
    if (mentioned.length > 1) return '¿Qué cargo de la obra quieres gestionar primero?';
    if (mentioned.length === 1) args.role = mentioned[0].code;
    if (tool === 'assign_role' && args.operation === 'replace' &&
        /\b(?:agrega|agregar|anade|anadir|tambien|adicional|sin (?:sacar|borrar|quitar|reemplazar|eliminar))\b/.test(text)) {
      args.operation = 'add';
    }
    if (tool === 'create_user' && args.tenantRole === 'TENANT_ADMIN' &&
        !/\b(?:tenant_admin|(?:administradora?|admin) (?:de (?:la )?)?(?:empresa|constructora|organizacion|tenant))\b/.test(text)) delete args.tenantRole;
    if (tool === 'create_user' && args.tenantRole === 'OPERATIONS_MANAGER' &&
        !/\b(?:operations_manager|(?:gerente|gerencia) de operaciones)\b/.test(text)) delete args.tenantRole;
  }

  const globalScope = /\b(?:global|toda la (?:constructora|empresa|organizacion)|todas (?:las |mis )?obras|sin obra)\b/.test(text);
  const clear = text.split(/\b(?:sin (?:cambiar|tocar|modificar)|conserva|manten|pero|excepto|no borres)\b/)[0]
    .match(/\b(?:elimina|quita|borra|limpia|vacia|retira|borrar|eliminar|quitar)\b[^,.]*/g) ?? [];
  for (const [key, value] of Object.entries(args)) {
    if (value !== null && !(typeof value === 'string' && !value.trim())) continue;
    if (value === null && globalScope &&
        ((key === 'project' && (tool === 'create_contact' || tool === 'start_call')) ||
         (key === 'moveTo' && tool === 'update_contact'))) continue;
    if (tool === 'update_contact' && Object.hasOwn(clearableContactFields, key) &&
        clear.some(part => clearableContactFields[key].test(part))) {
      args[key] = null;
    } else {
      delete args[key];
    }
  }

  if (tool === 'send_whatsapp' || tool === 'start_call') {
    if (typeof args.to === 'string') {
      const recipient = normalizeTitle(args.to).replace(/^(?:el|la|al) /, '');
      const role = roles.find(r => r.aliases.includes(recipient));
      if (role && normalized(args.to) !== normalized(role.title)) args.to = role.title;
    }
    if (/\b(?:simul\w*|de prueba|de ensayo|sin envi\w*|sin llamar|no envi\w*|sin contactar|sin comunicar\w*)\b/.test(text)) args.mode = 'sim';
    else if (args.mode === 'real' && !/\b(?:real|realmente|de verdad)\b/.test(text)) delete args.mode;
  }
}
