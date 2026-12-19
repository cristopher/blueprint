import { useEffect, useRef, useState } from 'react';
import { Building2, Clock, Package, Plus, AlertTriangle, Pencil, Trash2, ChevronDown } from 'lucide-react';
import { DAY_LABELS, formatQuantity, ProjectEditor, workingShift, type Editor } from './ProjectEditor';
import { InternalDispatches } from './InternalDispatches';
import { formatClp, type AuthUser, type ProjectItem } from '../lib/api';

interface ProjectsPanelProps {
  user: AuthUser;
  projects: ProjectItem[];
  onRefresh: () => Promise<void>;
}

type Order = ProjectItem['purchaseOrders'][number];

function needsDispatch(order: Order) {
  return order.status === 'OPEN' && order.remainingQty > 0 && !order.dispatchRequested &&
    (!order.dispatchWaStatus || order.dispatchWaStatus === 'FAILED');
}

function editorKey(editor: Editor) {
  const key = [editor.kind, editor.project?.id];
  if (editor.kind === 'dispatch') {
    const { id, supplierName, remainingQty, resource } = editor.order;
    key.push(id, supplierName, String(remainingQty), resource.name, resource.unit, editor.project.name);
  } else if (editor.kind === 'building' || editor.kind === 'delete') {
    key.push(editor.building?.id, editor.building?.updatedAt);
  } else if (editor.kind === 'project' || editor.kind === 'hours') {
    key.push(editor.project?.updatedAt);
  }
  return JSON.stringify(key);
}

function currentEditor(editor: Editor, projects: ProjectItem[]): Editor | undefined {
  if (!editor.project) return editor;
  const project = projects.find(p => p.id === editor.project?.id);
  if (!project) return;
  if (editor.kind === 'dispatch') {
    const order = project.purchaseOrders.find(po => po.id === editor.order.id);
    return order && needsDispatch(order) ? { ...editor, project, order } : undefined;
  }
  if ((editor.kind === 'building' || editor.kind === 'delete') && editor.building) {
    const building = project.buildings.find(b => b.id === editor.building?.id);
    return building && { ...editor, project, building };
  }
  return { ...editor, project };
}

type Feedback = { message: string; trackOrderId?: string };

function deliveryFeedback(feedback: Feedback, projects: ProjectItem[]) {
  if (!feedback.trackOrderId) return feedback.message;
  const order = projects.flatMap(p => p.purchaseOrders).find(po => po.id === feedback.trackOrderId);
  if (order?.dispatchWaStatus === 'FAILED') return 'Falló el envío de WhatsApp para ' + order.poNumber + '.';
  if (order?.dispatchWaStatus === 'SENT') return 'WhatsApp enviado para ' + order.poNumber + '.';
  if (order?.dispatchWaStatus === 'UNKNOWN') return 'Envío sin confirmar para ' + order.poNumber + '. Revisa WhatsApp.';
  return feedback.message;
}

const buildingDate = new Intl.DateTimeFormat('es-CL', { dateStyle: 'medium', timeZone: 'America/Santiago' });

export function ProjectsPanel({ user, projects, onRefresh }: ProjectsPanelProps) {
  const canManage =
    user.tenantRole === 'TENANT_ADMIN' || user.tenantRole === 'OPERATIONS_MANAGER';
  const keeper = !canManage && projects.some(project => project.warehouse?.receive);

  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState<ProjectItem[]>();
  const busy = saving || needsRefresh === projects;
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const dirty = useRef(false);

  const sending = projects.some(p => p.purchaseOrders.some(po => po.dispatchWaStatus === 'PENDING'));
  useEffect(() => {
    if (!sending || saving) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(attempt: number) {
      if (!active) return;
      try {
        await onRefresh();
      } catch {
        // Keep checking a pending send across a temporary workspace outage.
      } finally {
        if (active) timer = setTimeout(() => refresh(attempt + 1), attempt < 5 ? 2000 : 15000);
      }
    }
    timer = setTimeout(() => refresh(1), 1500);
    return () => { active = false; clearTimeout(timer); };
  }, [sending, saving, onRefresh]);

  function open(next: Editor | null) {
    if (next && editor && editorKey(next) === editorKey(editor)) return;
    if (next && dirty.current && !window.confirm('¿Descartar los cambios sin guardar y abrir el otro formulario?')) return;
    dirty.current = false;
    setFeedback(null);
    setEditor(next);
  }

  async function onSaved(message: string, trackOrderId?: string) {
    dirty.current = false;
    setEditor(null);
    setFeedback({ message, trackOrderId });
    try {
      await onRefresh();
    } catch {
      // A successful write followed by a failed refresh is still committed.
      // Do not allow a second stock entry or dispatch against stale data.
      setNeedsRefresh(projects);
    }
  }

  const creating = editor?.kind === 'project' && !editor.project;
  const current = editor && currentEditor(editor, projects);
  const form = editor && (canManage || (editor.kind === 'receipt' && current?.project?.warehouse?.receive)) && (
    <ProjectEditor
      key={editorKey(editor)}
      editor={editor}
      busy={busy}
      setBusy={setBusy}
      onDirty={() => { dirty.current = true; }}
      onCancel={() => open(null)}
      onSaved={onSaved}
      stale={!current || editorKey(current) !== editorKey(editor)}
      onReload={current ? () => open(current) : undefined}
      onRefresh={onRefresh}
    />
  );

  const totalBuildings = projects.reduce((acc, p) => acc + p.buildings.length, 0);
  const pendingDispatches = projects.reduce(
    (acc, p) => acc + p.purchaseOrders.filter(needsDispatch).length,
    0,
  );

  return (
    <div className="space-y-6 [overflow-wrap:anywhere]">
      {!keeper && <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-5">
          <div className="text-[13px] text-[#4B525E]">Obras activas</div>
          <div className="text-[28px] font-semibold font-numeric text-[#17191C] mt-1">
            {projects.length}
          </div>
          <div className="text-[12px] text-[#6B7280] mt-1">{user.tenant.name}</div>
        </div>

        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-5">
          <div className="text-[13px] text-[#4B525E]">Edificios registrados</div>
          <div className="text-[28px] font-semibold font-numeric text-[#17191C] mt-1">
            {totalBuildings}
          </div>
          <div className="text-[12px] text-[#6B7280] mt-1">
            Comparten bodega, recursos y presupuesto por obra
          </div>
        </div>

        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-5">
          <div className="text-[13px] text-[#4B525E]">Órdenes de compra sin despacho</div>
          <div className="text-[28px] font-semibold font-numeric text-[#B84A0E] mt-1">
            {pendingDispatches}
          </div>
          <div className="text-[12px] text-[#6B7280] mt-1">
            Requieren seguimiento en horario laboral
          </div>
        </div>
      </div>}

      {feedback && (
        <div role="status" className="px-4 py-3 rounded-[6px] bg-[#EBF0FA] border border-[#C5D4F2] text-[#1C3D8C] text-[14px]">
          {deliveryFeedback(feedback, projects)}
          {needsRefresh === projects && (
            <p role="alert" className="mt-1 text-amber-800">
              Se guardó el cambio, pero no se pudo actualizar la vista. Reintenta la carga antes de continuar.
            </p>
          )}
        </div>
      )}

      {!keeper && <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[17px] font-semibold text-[#17191C]">Obras de tu constructora</h2>
          <p className="text-[13px] text-[#4B525E]">
            Cada obra puede tener varios edificios con un mismo presupuesto, bodega compartida y horario laboral propio.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            disabled={busy}
            onClick={() => open(creating ? null : { kind: 'project' })}
            className="h-10 px-4 rounded-[6px] bg-[#1C3D8C] hover:bg-[#153070] text-white text-[14px] font-medium inline-flex shrink-0 items-center gap-2"
          >
            <Plus className="w-4 h-4" strokeWidth={1.75} />
            Nueva obra
          </button>
        )}
      </div>}

      {creating && form}

      {projects.length === 0 ? (
        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-8 text-center text-[#4B525E]">
          No tienes obras asignadas todavía.
        </div>
      ) : (
        <div className="space-y-4">
          {projects.map((project) => {
            const active = editor?.project?.id === project.id ? editor : null;
            const canReceive = canManage || !!project.warehouse?.receive;
            const prioritizeWarehouse = !canManage && canReceive;
            const wh = workingShift(project);
            const daysText = wh.days
              .map((d) => DAY_LABELS[d] || d)
              .join(', ');

            return (
              <div
                key={project.id}
                className="bg-white border border-[#E2E0D8] rounded-[8px] p-3 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E0D8] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-numeric text-[12px] px-2 py-0.5 rounded-[4px] bg-[#EFEDE7] text-[#4B525E]">
                        {project.code}
                      </span>
                      <h3 className="text-[17px] font-semibold text-[#17191C] [overflow-wrap:anywhere]">{project.name}</h3>
                      {canManage && (
                        <button type="button" disabled={busy} onClick={() => open({ kind: 'project', project })}
                          className="inline-flex items-center gap-1.5 px-2 h-8 rounded text-[13px] font-medium text-[#1C3D8C] hover:bg-[#EBF0FA]">
                          <Pencil className="w-3.5 h-3.5" /> Editar obra
                        </button>
                      )}
                    </div>
                    <p className="text-[13px] text-[#4B525E] mt-1">
                      {project.location || 'Ubicación por definir'} · Gasto fijo diario de obra:{' '}
                      <span className="font-numeric font-medium text-[#17191C]">
                        {formatClp(project.siteFixedDailyClp)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] px-2.5 py-1 rounded-[4px] bg-[#F6F5F1] border border-[#E2E0D8] text-[#17191C]">
                      <Clock className="w-3.5 h-3.5 text-[#1C3D8C]" strokeWidth={1.75} />
                      <span>
                        {daysText} · <span className="font-numeric">{wh.start}–{wh.end}</span>
                      </span>
                    </span>
                    {canManage && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => open({ kind: 'hours', project })}
                          className="h-9 px-3 rounded-[6px] border border-[#C8C5BA] text-[13px] hover:bg-[#F6F5F1]"
                        >
                          Cambiar horario
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => open({ kind: 'building', project })}
                          className="h-9 px-3 rounded-[6px] border border-[#1C3D8C] text-[#1C3D8C] text-[13px] font-medium hover:bg-[#EBF0FA]"
                        >
                          + Agregar edificio
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {active && active.kind !== 'receipt' && active.kind !== 'dispatch' && form}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="min-w-0 p-2.5 sm:p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8]">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[#17191C] mb-2.5">
                      <Building2 className="w-4 h-4 text-[#1C3D8C]" strokeWidth={1.75} />
                      <span>Edificios en esta obra ({project.buildings.length})</span>
                    </div>
                    {project.buildings.length === 0 ? (
                      <p className="text-[13px] text-[#6B7280]">Sin edificios registrados todavía.</p>
                    ) : (
                      <ul className="space-y-2">
                        {project.buildings.map((b) => (
                          <li key={b.id} className="relative @container px-2 py-1 rounded-[4px] bg-white border border-[#E2E0D8] text-[13px]">
                            <details className="group">
                              <summary className={`flex flex-wrap items-center gap-2 py-2 cursor-pointer list-none text-[#1C3D8C] hover:underline ${canManage ? 'pr-[74px]' : ''}`}>
                                <ChevronDown className="h-4 w-4 group-open:rotate-180" />
                                <span className="font-numeric text-xs text-[#6B7280]">{b.code}</span>
                                <span className="font-medium [overflow-wrap:anywhere]">{b.name}</span>
                                <span className="text-[#6B7280]">{b.floors} {b.floors === 1 ? 'piso' : 'pisos'}</span>
                              </summary>
                              <dl className="grid grid-cols-1 @sm:grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-t border-[#E2E0D8] py-2 text-[#4B525E] [&>dt]:font-medium [&>dd]:mb-1.5">
                                <dt>Estado</dt><dd>{b.status === 'ACTIVE' ? 'Activo' : b.status}</dd>
                                <dt>Obra</dt><dd>{project.name} · {project.code}</dd>
                                <dt>Ubicación</dt><dd>{project.location || 'Por definir'}</dd>
                                <dt>Jornada</dt><dd>{daysText} · {wh.start}–{wh.end}</dd>
                                <dt>Registro</dt><dd>{buildingDate.format(new Date(b.createdAt))}</dd>
                                <dt>Actualización</dt><dd>{buildingDate.format(new Date(b.updatedAt))}</dd>
                              </dl>
                              <p className="pb-2 text-[#6B7280]">La bodega y el presupuesto se comparten con toda la obra.</p>
                            </details>
                            {canManage && (
                              <div className="absolute top-1 right-2 flex gap-1">
                                <button type="button" disabled={busy} title={`Editar ${b.name}`}
                                  aria-label={`Editar ${b.name}`} onClick={() => open({ kind: 'building', project, building: b })}
                                  className="p-2 rounded text-[#1C3D8C] hover:bg-[#EBF0FA]">
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button type="button" disabled={busy} title={`Eliminar ${b.name}`}
                                  aria-label={`Eliminar ${b.name}`} onClick={() => open({ kind: 'delete', project, building: b })}
                                  className="p-2 rounded text-red-700 hover:bg-red-50">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className={`min-w-0 p-2.5 sm:p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8] ${prioritizeWarehouse ? 'order-first' : ''}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <h4 className="flex items-center gap-2 text-[13px] font-semibold">
                        <Package className="w-4 h-4 shrink-0 text-[#1C3D8C]" strokeWidth={1.75} />
                        Bodega compartida y órdenes de compra
                      </h4>
                      {canReceive && (
                        <button type="button" disabled={busy || (!canManage && !project.resources?.length)} onClick={() => open({ kind: 'receipt', project })}
                          className="min-h-11 inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-[13px] font-medium text-white bg-[#1C3D8C] hover:bg-[#153070] disabled:opacity-60">
                          <Plus className="w-4 h-4" /> {canManage ? 'Registrar material' : 'Recibir material'}
                        </button>
                      )}
                    </div>
                    {prioritizeWarehouse && !project.resources?.length && <p className="text-[13px]">Solicita el alta de materiales a administración.</p>}
                    {project.erpReadOnly && <p className="mb-2 text-[13px] text-[#4B525E]">Inventario local. Las recepciones se concilian por separado con el ERP de solo lectura.</p>}
                    {active?.kind === 'receipt' && form}
                    {project.stocks.length === 0 && project.purchaseOrders.length === 0 && (
                      <p className="text-[13px] text-[#6B7280]">Sin datos cargados todavía.</p>
                    )}
                    <div className="space-y-2 text-[13px] [overflow-wrap:anywhere]">
                      {project.stocks.map(s => (
                        <div key={s.id} className="flex flex-wrap justify-between items-center gap-1 pt-1">
                          <div>
                            <div>{s.resource.name}</div>
                            <span className="font-numeric text-xs text-[#6B7280]">{s.resource.sku}</span>
                          </div>
                          <span className="font-numeric font-medium text-[#157347]">
                            {formatQuantity(s.availableQty, s.resource.unit)} en bodega
                          </span>
                          {!!s.pendingErpReceiptQty && <p className="w-full text-amber-800">
                            Conciliación ERP pendiente · {formatQuantity(s.pendingErpReceiptQty, s.resource.unit)} de ingreso local
                          </p>}
                        </div>
                      ))}
                      <InternalDispatches project={project} refresh={onRefresh} busy={busy} />
                      {project.purchaseOrders.map(po => (
                        <div key={po.id} role="group" aria-label={po.poNumber} className="space-y-2 pt-2 border-t border-[#E2E0D8]">
                          <div className="flex flex-wrap gap-2 items-center justify-between">
                            <span><strong className="font-numeric">{po.poNumber}</strong> · {po.resource.name}</span>
                            {needsDispatch(po) ? (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-[#FDF3EC] border-[#F5CBB0] text-[#B84A0E] text-xs">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                Saldo de {formatQuantity(po.remainingQty, po.resource.unit)} sin despacho pedido
                              </span>
                            ) : po.dispatchWaStatus === 'PENDING' || po.dispatchWaStatus === 'UNKNOWN' ? (
                              <span className="text-amber-800">
                                {po.dispatchWaStatus === 'PENDING' ? 'WhatsApp en cola' : 'Envío sin confirmar. Revisa WhatsApp antes de reenviar.'}
                                <button type="button" className="ml-2 underline" disabled={busy}
                                  onClick={() => onRefresh().catch(() => {})}>Actualizar</button>
                              </span>
                            ) : (
                              <span className="font-medium text-[#157347]">
                                {po.status !== 'OPEN' ? 'Orden cerrada' : po.remainingQty <= 0 ? 'Sin saldo pendiente'
                                  : po.dispatchWaStatus === 'SENT' ? 'Despacho solicitado · WhatsApp enviado'
                                  : 'Despacho solicitado · Sin envío de WhatsApp registrado'}
                              </span>
                            )}
                          </div>
                          {po.dispatchWaStatus === 'FAILED' && needsDispatch(po) && (
                            <p role="alert" className="text-red-700">Falló el envío de WhatsApp. Revisa el contacto y la conexión antes de reintentar.</p>
                          )}
                          {canManage && needsDispatch(po) && (
                            active?.kind === 'dispatch' && active.order.id === po.id ? form : (
                              <button type="button" disabled={busy} onClick={() => open({ kind: 'dispatch', project, order: po })}
                                className="h-9 px-3 rounded-md border border-[#1C3D8C] text-[#1C3D8C] font-medium hover:bg-[#EBF0FA]">
                                Solicitar despacho
                              </button>
                            )
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
