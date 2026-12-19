import { ConflictException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '@destraba/database';
import { WaSendSchema } from '@destraba/shared';
import { z } from 'zod';

export const DispatchRequestSchema = z.object({
  expectedRemainingQty: z.number().finite().positive(),
  whatsapp: z.object({
    previewVersion: z.string().regex(/^[a-f0-9]{64}$/),
    contactId: z.string(),
    phone: z.string(),
    message: z.string(),
    transportMode: z.enum(['real', 'sim']),
  }).strict().optional(),
}).strict();

function companyKey(name: string | null) {
  const normalized = (name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\s+/g, ' ').trim();
  const suffix = /(?:^| )(spa|ltda|s\.?a)\.?$/.exec(normalized);
  return {
    name: normalized.slice(0, suffix?.index),
    form: suffix?.[1].replace('.', ''),
  };
}

export async function openOrder(db: Prisma.TransactionClient, tenantId: string, projectId: string, orderId: string) {
  const order = await db.purchaseOrder.findFirst({
    where: { tenantId, projectId, id: orderId, project: { status: 'ACTIVE' } },
    include: { resource: true, project: { select: { name: true } } },
  });
  if (!order) throw new NotFoundException('Orden de compra no encontrada en esta obra.');
  if (order.status !== 'OPEN' || order.dispatchRequested ||
      (order.dispatchWaStatus && order.dispatchWaStatus !== 'FAILED') ||
      !Number.isFinite(order.remainingQty) || order.remainingQty <= 0) {
    throw new ConflictException('La orden ya no tiene un despacho pendiente. Actualiza la vista.');
  }
  return order;
}

// An order must match one active supplier. Never guess by product or use a partial name.
export async function supplierMessage(db: Prisma.TransactionClient, order: Awaited<ReturnType<typeof openOrder>>) {
  const { tenantId, projectId, supplierName, remainingQty, resource } = order;
  const key = companyKey(supplierName);
  const contacts = await db.externalContact.findMany({
    where: { tenantId, isActive: true, contactType: 'SUPPLIER', OR: [{ projectId }, { projectId: null }] },
    select: { id: true, projectId: true, name: true, phone: true, company: true, erpSupplierMatch: true },
  });
  const matches = contacts.filter(c => {
    const candidate = companyKey(c.erpSupplierMatch?.trim() || c.company);
    // ERP names may omit the legal form. Two different explicit forms must never match.
    return key.name && key.name === candidate.name && (!key.form || !candidate.form || key.form === candidate.form);
  });
  const local = matches.filter(c => c.projectId === projectId);
  const candidates = local.length ? local : matches;
  if (candidates.length !== 1) {
    return { reason: candidates.length
      ? 'Hay varios contactos para este proveedor. Revisa la asociación de la orden en Contactos.'
      : 'Vincula un proveedor activo en Contactos usando la empresa o el nombre del proveedor en el ERP.' };
  }
  const contact = candidates[0];
  const unit = resource.unit === 'unidad' && remainingQty !== 1 ? 'unidades' : resource.unit;
  const qty = remainingQty.toLocaleString('es-CL', { maximumFractionDigits: 12 });
  const message = `Hola, ${contact.name}. Solicitamos el despacho de ${qty} ${unit} de ${resource.name} correspondientes a la ${order.poNumber} para la obra ${order.project.name}. ¿Nos puedes confirmar la cantidad y la fecha y hora estimadas de entrega? Gracias.`;
  const parsed = WaSendSchema.safeParse({ to: contact.phone, message, projectId });
  if (!parsed.success) return { reason: 'Revisa el número con código de país del proveedor en Contactos.' };
  return { recipient: { contactId: contact.id, name: contact.name, phone: parsed.data.to, message } };
}

// Optimistic version for the exact preview, not an authorization token. Heartbeats
// change updatedAt, but only a new worker session should invalidate a confirmation.
export function previewVersion(
  order: Awaited<ReturnType<typeof openOrder>>,
  recipient: NonNullable<Awaited<ReturnType<typeof supplierMessage>>['recipient']>,
  channel: { transportMode: 'real' | 'sim'; sessionId?: string },
) {
  return createHash('sha256').update(JSON.stringify([
    order.tenantId, order.projectId, order.id, order.supplierName, order.resourceId,
    order.poNumber, order.remainingQty, order.dispatchWaJobId,
    recipient.contactId, recipient.phone, recipient.message, channel.transportMode, channel.sessionId,
  ])).digest('hex');
}
