import { useState, type FormEvent } from 'react';
import { api, type ProjectItem } from '../lib/api';

export const DAY_LABELS: Record<string, string> = {
  MON: 'Lun',
  TUE: 'Mar',
  WED: 'Mié',
  THU: 'Jue',
  FRI: 'Vie',
  SAT: 'Sáb',
  SUN: 'Dom',
};

const qtyFormat = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 });

export function formatQuantity(quantity: number, unit: string) {
  const label = unit === 'unidad' && quantity !== 1 ? 'unidades' : unit;
  return qtyFormat.format(quantity) + ' ' + label;
}

type Building = ProjectItem['buildings'][number];

export type Editor =
  | { kind: 'project'; project?: ProjectItem }
  | { kind: 'receipt'; project: ProjectItem }
  | { kind: 'dispatch'; project: ProjectItem; order: ProjectItem['purchaseOrders'][number] }
  | { kind: 'hours'; project: ProjectItem }
  | { kind: 'building'; project: ProjectItem; building?: Building }
  | { kind: 'delete'; project: ProjectItem; building: Building };

async function save(editor: Editor, data: FormData) {
  const text = (key: string) => String(data.get(key)).trim();
  switch (editor.kind) {
    case 'project': {
      const values = { name: text('name'), siteFixedDailyClp: Number(text('daily')) };
      if (editor.project) {
        await api.updateProject(editor.project.id, values);
        return 'Obra actualizada.';
      }
      await api.createProject({ ...values, code: text('code') });
      return 'Obra creada correctamente con horario laboral Lunes a Viernes 08:00 a 18:00.';
    }
    case 'building': {
      const values = { code: text('code'), name: text('name'), floors: Number(text('floors')) };
      if (editor.building) {
        await api.updateBuilding(editor.project.id, editor.building.id, values);
        return 'Edificio actualizado.';
      }
      await api.addBuilding(editor.project.id, values);
      return 'Edificio agregado a la obra compartiendo presupuesto y bodega.';
    }
    case 'delete':
      await api.deleteBuilding(editor.project.id, editor.building.id);
      return 'Edificio eliminado.';
    case 'receipt': {
      const resourceId = text('resourceId');
      await api.receiveMaterial(editor.project.id, {
        quantity: Number(text('quantity')),
        material: resourceId
          ? { kind: 'existing', resourceId }
          : { kind: 'new', sku: text('sku'), name: text('name'), unit: text('unit') },
      });
      return 'Entrada registrada en la bodega de ' + editor.project.name + '.';
    }
    case 'dispatch':
      await api.requestDispatch(editor.project.id, editor.order.id, editor.order.remainingQty);
      return 'Solicitud de despacho registrada para ' + editor.order.poNumber + '.';
    case 'hours': {
      const days = data.getAll('days').map(String);
      if (!days.length) throw new Error('Selecciona al menos un día laboral.');
      await api.updateWorkingHours(editor.project.id, {
        ...editor.project.workingHoursJson, days, start: text('start'), end: text('end'),
      });
      return 'Horario laboral de la obra actualizado.';
    }
  }
}

interface Props {
  editor: Editor;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onCancel: () => void;
  onSaved: (message: string) => Promise<void>;
}

const field = 'block w-full min-w-0 mt-1 h-9 px-2.5 rounded-[6px] border border-[#C8C5BA] bg-white font-normal';

function ReceiptFields({ project }: { project: ProjectItem }) {
  const [resourceId, setResourceId] = useState('');
  const selected = project.resources?.find(r => r.id === resourceId);
  return (
    <>
      <label className="w-full min-w-0">Material
        <select className={field} name="resourceId" value={resourceId} onChange={e => setResourceId(e.target.value)}>
          <option value="">Nuevo material</option>
          {project.resources?.map(r => <option key={r.id} value={r.id}>{r.sku} · {r.name} ({r.unit})</option>)}
        </select>
      </label>
      {!selected && (
        <>
          <label className="flex-1 min-w-0 basis-32">Código (SKU)
            <input className={field} name="sku" required maxLength={40} placeholder="CEM-01" />
          </label>
          <label className="flex-1 min-w-0 basis-40">Nombre del material
            <input className={field} name="name" required minLength={2} maxLength={120} placeholder="Cemento" />
          </label>
          <label className="flex-1 min-w-0 basis-24">Unidad
            <input className={field} name="unit" required maxLength={24} placeholder="kg" />
          </label>
        </>
      )}
      <label className="flex-1 min-w-0 basis-40">Cantidad recibida{selected && ' (' + selected.unit + ')'}
        <input key={resourceId} className={field} name="quantity" type="number" required
          min="0.001" step="0.001" max="1000000000" />
      </label>
      <p className="w-full text-[#4B525E] font-normal">La cantidad se suma a las existencias de {project.name}.</p>
    </>
  );
}

export function ProjectEditor({ editor, busy, setBusy, onCancel, onSaved }: Props) {
  const [error, setError] = useState('');
  const deleting = editor.kind === 'delete';
  const editing = (editor.kind === 'project' && editor.project) || (editor.kind === 'building' && editor.building);
  const submitLabel = deleting ? 'Eliminar edificio'
    : editor.kind === 'receipt' ? 'Registrar entrada'
    : editor.kind === 'dispatch' ? 'Confirmar solicitud'
    : editor.kind === 'hours' ? 'Guardar horario'
    : editing ? 'Guardar cambios' : 'Guardar';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const message = await save(editor, new FormData(event.currentTarget));
      await onSaved(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`rounded-[6px] border p-3.5 text-[13px] font-medium ${deleting
      ? 'border-red-200 bg-red-50' : 'border-[#E2E0D8] bg-[#F6F5F1]'}`}>
      <fieldset disabled={busy} className="flex min-w-0 flex-wrap items-end gap-3 disabled:opacity-60">
        {editor.kind === 'project' && (
          <>
            {!editor.project && (
              <label className="flex-1 basis-32">Código
                <input className={field} name="code" required minLength={2} maxLength={20} placeholder="OBRA-03" />
              </label>
            )}
            <label className="flex-1 basis-56">Nombre de la obra
              <input className={field} name="name" required minLength={2} maxLength={120}
                defaultValue={editor.project?.name} placeholder="Condominio Los Robles" />
            </label>
            <label className="flex-1 basis-44">Gasto fijo diario (CLP)
              <input className={field} name="daily" type="number" required min={0} max={2147483647}
                defaultValue={editor.project?.siteFixedDailyClp ?? 1200000} />
            </label>
          </>
        )}
        {editor.kind === 'receipt' && <ReceiptFields project={editor.project} />}
        {editor.kind === 'dispatch' && (
          <div className="w-full space-y-1 [overflow-wrap:anywhere]">
            <p>Solicitar despacho de {editor.order.poNumber} · {editor.project.name}</p>
            <p>{editor.order.supplierName} · {editor.order.resource.name} · {formatQuantity(editor.order.remainingQty, editor.order.resource.unit)}</p>
            <p className="font-normal text-[#4B525E]">La solicitud queda registrada en Destraba. Debes contactar al proveedor por separado. El stock se mantiene hasta que registres la recepción.</p>
          </div>
        )}
        {editor.kind === 'hours' && (
          <>
            <fieldset className="w-full">
              <legend className="mb-1">Días laborales</legend>
              <div className="flex flex-wrap gap-2">
                {Object.entries(DAY_LABELS).map(([day, label]) => (
                  <label key={day} className="inline-flex items-center gap-1.5 rounded-md border border-[#C8C5BA] bg-white px-2 py-2 cursor-pointer has-checked:bg-[#EBF0FA] has-checked:border-[#1C3D8C]">
                    <input type="checkbox" className="accent-[#1C3D8C]" name="days" value={day}
                      defaultChecked={editor.project.workingHoursJson.days.includes(day)} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <label>Inicio jornada
              <input className={field} name="start" type="time" required
                defaultValue={editor.project.workingHoursJson?.start || '08:00'} />
            </label>
            <label>Fin jornada
              <input className={field} name="end" type="time" required
                defaultValue={editor.project.workingHoursJson?.end || '18:00'} />
            </label>
          </>
        )}
        {editor.kind === 'building' && (
          <>
            <label className="flex-1 basis-32">Código
              <input className={field} name="code" required minLength={2} maxLength={20}
                defaultValue={editor.building?.code} placeholder="ED-C" />
            </label>
            <label className="flex-1 basis-56">Nombre edificio
              <input className={field} name="name" required minLength={2} maxLength={80}
                defaultValue={editor.building?.name} placeholder="Edificio Oriente" />
            </label>
            <label className="flex-1 basis-24">Pisos
              <input className={field} name="floors" type="number" required min={1} max={120}
                defaultValue={editor.building?.floors ?? 7} />
            </label>
          </>
        )}
        {editor.kind === 'delete' && (
          <div className="flex-1 basis-72 [overflow-wrap:anywhere]">
            <p>¿Eliminar <strong>{editor.building.name} ({editor.building.code})</strong> de {editor.project.name}?</p>
            <p className="font-normal">Esta acción no se puede deshacer. La bodega y el presupuesto de la obra se conservan.</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={`h-9 px-3 rounded-[6px] text-white ${deleting
            ? 'bg-red-700 hover:bg-red-800' : 'bg-[#1C3D8C] hover:bg-[#153070]'}`}>
            {submitLabel}
          </button>
          <button type="button" onClick={onCancel} className="h-9 px-3 rounded-[6px] border border-[#C8C5BA] bg-white">
            Cancelar
          </button>
        </div>
      </fieldset>
      {editor.kind === 'project' && editor.project && (
        <p className="mt-2 font-normal text-[#4B525E]">El cambio de gasto diario conserva los valores de los planes ya publicados.</p>
      )}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    </form>
  );
}
