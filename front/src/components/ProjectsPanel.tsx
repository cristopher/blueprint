import { useState } from 'react';
import { Building2, Clock, Package, Plus, AlertTriangle, Pencil, Trash2 } from 'lucide-react';
import { ProjectEditor, type Editor } from './ProjectEditor';
import { formatClp, type AuthUser, type ProjectItem } from '../lib/api';

interface ProjectsPanelProps {
  user: AuthUser;
  projects: ProjectItem[];
  onRefresh: () => Promise<void>;
}

const DAY_LABELS: Record<string, string> = {
  MON: 'Lun',
  TUE: 'Mar',
  WED: 'Mié',
  THU: 'Jue',
  FRI: 'Vie',
  SAT: 'Sáb',
  SUN: 'Dom',
};

export function ProjectsPanel({ user, projects, onRefresh }: ProjectsPanelProps) {
  const canManage =
    user.tenantRole === 'TENANT_ADMIN' || user.tenantRole === 'OPERATIONS_MANAGER';

  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  function open(next: Editor | null) {
    setFeedback(null);
    setEditor(next);
  }

  async function onSaved(message: string) {
    setEditor(null);
    setFeedback(message);
    await onRefresh();
  }

  const creating = editor?.kind === 'project' && !editor.project;
  const form = canManage && editor && (
    <ProjectEditor
      key={editor.kind + ('building' in editor ? editor.building?.id ?? '' : '')}
      editor={editor}
      busy={busy}
      setBusy={setBusy}
      onCancel={() => open(null)}
      onSaved={onSaved}
    />
  );

  const totalBuildings = projects.reduce((acc, p) => acc + p.buildings.length, 0);
  const pendingDispatches = projects.reduce(
    (acc, p) => acc + p.purchaseOrders.filter((po) => po.remainingQty > 0 && !po.dispatchRequested).length,
    0,
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
      </div>

      {feedback && (
        <div role="status" className="px-4 py-3 rounded-[6px] bg-[#EBF0FA] border border-[#C5D4F2] text-[#1C3D8C] text-[14px]">
          {feedback}
        </div>
      )}

      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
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
      </div>

      {creating && form}

      {projects.length === 0 ? (
        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-8 text-center text-[#4B525E]">
          No tienes obras asignadas todavía.
        </div>
      ) : (
        <div className="space-y-4">
          {projects.map((project) => {
            const wh = project.workingHoursJson;
            const daysText = (wh?.days || ['MON', 'TUE', 'WED', 'THU', 'FRI'])
              .map((d) => DAY_LABELS[d] || d)
              .join(', ');

            return (
              <div
                key={project.id}
                className="bg-white border border-[#E2E0D8] rounded-[8px] p-5 space-y-4"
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
                        {daysText} · <span className="font-numeric">{wh?.start || '08:00'}–{wh?.end || '18:00'}</span>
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

                {editor?.project?.id === project.id && form}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8]">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[#17191C] mb-2.5">
                      <Building2 className="w-4 h-4 text-[#1C3D8C]" strokeWidth={1.75} />
                      <span>Edificios en esta obra ({project.buildings.length})</span>
                    </div>
                    {project.buildings.length === 0 ? (
                      <p className="text-[13px] text-[#6B7280]">Sin edificios registrados todavía.</p>
                    ) : (
                      <ul className="space-y-2">
                        {project.buildings.map((b) => (
                          <li key={b.id} className="flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-[4px] bg-white border border-[#E2E0D8] text-[13px]">
                            <span className="font-numeric text-[#6B7280]">{b.code}</span>
                            <span className="font-medium [overflow-wrap:anywhere]">{b.name}</span>
                            <span className="text-[#6B7280]">{b.floors} {b.floors === 1 ? 'piso' : 'pisos'}</span>
                            {canManage && (
                              <div className="flex gap-1 ml-auto">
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

                  <div className="p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8]">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[#17191C] mb-2.5">
                      <Package className="w-4 h-4 text-[#1C3D8C]" strokeWidth={1.75} />
                      <span>Bodega compartida y órdenes de compra</span>
                    </div>
                    {project.stocks.length === 0 && project.purchaseOrders.length === 0 ? (
                      <p className="text-[13px] text-[#6B7280]">Sin datos cargados todavía.</p>
                    ) : (
                      <div className="space-y-2 text-[13px]">
                        {project.stocks.map((s) => (
                          <div key={s.id} className="flex justify-between">
                            <span className="text-[#17191C]">{s.resource.name}</span>
                            <span className="font-numeric font-medium text-[#157347]">
                              {s.availableQty} {s.resource.unit} en bodega
                            </span>
                          </div>
                        ))}
                        {project.purchaseOrders.map((po) => (
                          <div
                            key={po.id}
                            className="flex flex-wrap gap-2 items-center justify-between pt-2 border-t border-[#E2E0D8]"
                          >
                            <span className="text-[#17191C]">
                              <span className="font-numeric font-medium">{po.poNumber}</span> · {po.resource.name}
                            </span>
                            {!po.dispatchRequested && po.remainingQty > 0 ? (
                              <span className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#FDF3EC] border border-[#F5CBB0] text-[#B84A0E] text-[12px] font-medium">
                                <AlertTriangle className="w-3 h-3" strokeWidth={1.75} />
                                Saldo {po.remainingQty} sin despacho pedido
                              </span>
                            ) : (
                              <span className="text-[#157347] font-numeric text-[12px]">
                                Despacho en curso
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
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
