import { useState } from 'react';
import { Building2, Clock, Package, Plus, AlertTriangle } from 'lucide-react';
import { api, formatClp, type AuthUser, type ProjectItem } from '../lib/api';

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

  const [showNewProject, setShowNewProject] = useState(false);
  const [pCode, setPCode] = useState('');
  const [pName, setPName] = useState('');
  const [pLocation, setPLocation] = useState('');
  const [pDailyCost, setPDailyCost] = useState('1200000');

  const [buildingForProject, setBuildingForProject] = useState<string | null>(null);
  const [bCode, setBCode] = useState('');
  const [bName, setBName] = useState('');
  const [bFloors, setBFloors] = useState('7');

  const [hoursForProject, setHoursForProject] = useState<ProjectItem | null>(null);
  const [startHour, setStartHour] = useState('08:00');
  const [endHour, setEndHour] = useState('18:00');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await api.createProject({
        code: pCode,
        name: pName,
        location: pLocation || undefined,
        siteFixedDailyClp: Number(pDailyCost) || 0,
      });
      setPCode('');
      setPName('');
      setPLocation('');
      setShowNewProject(false);
      await onRefresh();
      setFeedback('Obra creada correctamente con horario laboral Lunes a Viernes 08:00 a 18:00.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al crear la obra.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddBuilding(e: React.FormEvent) {
    e.preventDefault();
    if (!buildingForProject) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.addBuilding(buildingForProject, {
        code: bCode,
        name: bName,
        floors: Number(bFloors) || 1,
      });
      setBCode('');
      setBName('');
      setBuildingForProject(null);
      await onRefresh();
      setFeedback('Edificio agregado a la obra compartiendo presupuesto y bodega.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al agregar edificio.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveHours(e: React.FormEvent) {
    e.preventDefault();
    if (!hoursForProject) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.updateWorkingHours(hoursForProject.id, {
        ...hoursForProject.workingHoursJson,
        start: startHour,
        end: endHour,
      });
      setHoursForProject(null);
      await onRefresh();
      setFeedback('Horario laboral de la obra actualizado.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo guardar el horario.');
    } finally {
      setBusy(false);
    }
  }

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
            onClick={() => setShowNewProject((v) => !v)}
            className="h-10 px-4 rounded-[6px] bg-[#1C3D8C] hover:bg-[#153070] text-white text-[14px] font-medium inline-flex shrink-0 items-center gap-2"
          >
            <Plus className="w-4 h-4" strokeWidth={1.75} />
            Nueva obra
          </button>
        )}
      </div>

      {showNewProject && (
        <form
          onSubmit={handleCreateProject}
          className="bg-white border border-[#E2E0D8] rounded-[8px] p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-end"
        >
          <div>
            <label className="block text-[13px] font-medium mb-1">Código</label>
            <input
              required
              value={pCode}
              onChange={(e) => setPCode(e.target.value)}
              placeholder="OBRA-03"
              className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] font-numeric"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium mb-1">Nombre de la obra</label>
            <input
              required
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              placeholder="Condominio Los Robles"
              className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA]"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium mb-1">Gasto fijo diario (CLP)</label>
            <input
              type="number"
              required
              value={pDailyCost}
              onChange={(e) => setPDailyCost(e.target.value)}
              className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] font-numeric"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="h-10 px-4 rounded-[6px] bg-[#1C3D8C] text-white text-[14px] font-medium"
            >
              Guardar
            </button>
            <button
              type="button"
              onClick={() => setShowNewProject(false)}
              className="h-10 px-3 rounded-[6px] border border-[#C8C5BA] text-[14px]"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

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
                      <h3 className="text-[17px] font-semibold text-[#17191C]">{project.name}</h3>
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
                          onClick={() => {
                            setHoursForProject(project);
                            setStartHour(wh?.start || '08:00');
                            setEndHour(wh?.end || '18:00');
                          }}
                          className="h-9 px-3 rounded-[6px] border border-[#C8C5BA] text-[13px] hover:bg-[#F6F5F1]"
                        >
                          Cambiar horario
                        </button>
                        <button
                          type="button"
                          onClick={() => setBuildingForProject(project.id)}
                          className="h-9 px-3 rounded-[6px] border border-[#1C3D8C] text-[#1C3D8C] text-[13px] font-medium hover:bg-[#EBF0FA]"
                        >
                          + Agregar edificio
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {hoursForProject?.id === project.id && (
                  <form
                    onSubmit={handleSaveHours}
                    className="p-3.5 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8] flex flex-wrap items-end gap-3"
                  >
                    <div>
                      <label className="block text-[12px] font-medium mb-1">Inicio jornada</label>
                      <input
                        type="time"
                        value={startHour}
                        onChange={(e) => setStartHour(e.target.value)}
                        className="h-9 px-2.5 rounded-[6px] border border-[#C8C5BA] bg-white font-numeric"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium mb-1">Fin jornada</label>
                      <input
                        type="time"
                        value={endHour}
                        onChange={(e) => setEndHour(e.target.value)}
                        className="h-9 px-2.5 rounded-[6px] border border-[#C8C5BA] bg-white font-numeric"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-9 px-3.5 rounded-[6px] bg-[#1C3D8C] text-white text-[13px] font-medium"
                    >
                      Guardar horario
                    </button>
                    <button
                      type="button"
                      onClick={() => setHoursForProject(null)}
                      className="h-9 px-3 rounded-[6px] border border-[#C8C5BA] text-[13px]"
                    >
                      Cancelar
                    </button>
                  </form>
                )}

                {buildingForProject === project.id && (
                  <form
                    onSubmit={handleAddBuilding}
                    className="p-3.5 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 items-end"
                  >
                    <div>
                      <label className="block text-[12px] font-medium mb-1">Código</label>
                      <input
                        required
                        value={bCode}
                        onChange={(e) => setBCode(e.target.value)}
                        placeholder="ED-C"
                        className="w-full h-9 px-2.5 rounded-[6px] border border-[#C8C5BA] bg-white font-numeric"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium mb-1">Nombre edificio</label>
                      <input
                        required
                        value={bName}
                        onChange={(e) => setBName(e.target.value)}
                        placeholder="Edificio Oriente"
                        className="w-full h-9 px-2.5 rounded-[6px] border border-[#C8C5BA] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium mb-1">Pisos</label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={bFloors}
                        onChange={(e) => setBFloors(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-[6px] border border-[#C8C5BA] bg-white font-numeric"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy}
                        className="h-9 px-3.5 rounded-[6px] bg-[#1C3D8C] text-white text-[13px] font-medium"
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setBuildingForProject(null)}
                        className="h-9 px-3 rounded-[6px] border border-[#C8C5BA] text-[13px]"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8]">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[#17191C] mb-2.5">
                      <Building2 className="w-4 h-4 text-[#1C3D8C]" strokeWidth={1.75} />
                      <span>Edificios en esta obra ({project.buildings.length})</span>
                    </div>
                    {project.buildings.length === 0 ? (
                      <p className="text-[13px] text-[#6B7280]">Sin edificios registrados todavía.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {project.buildings.map((b) => (
                          <span
                            key={b.id}
                            className="px-2.5 py-1 rounded-[4px] bg-white border border-[#E2E0D8] text-[13px]"
                          >
                            <span className="font-medium text-[#17191C]">{b.name}</span>{' '}
                            <span className="text-[#6B7280] font-numeric">({b.floors} pisos)</span>
                          </span>
                        ))}
                      </div>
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
