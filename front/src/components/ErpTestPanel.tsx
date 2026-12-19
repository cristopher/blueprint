import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Building2, Paperclip, Plus, Search, X } from 'lucide-react';
import { api, ApiError, type ErpPreview, type ErpScenario, type ErpWc, type ProjectItem } from '../lib/api';

const field = 'block w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] bg-white text-sm text-[#17191C]';
const label = 'block min-w-0 space-y-1 font-medium text-[#4B525E]';
const action = 'h-10 px-4 rounded-[6px] bg-[#1C3D8C] hover:bg-[#153070] text-white font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60';
const heading = 'text-base font-semibold text-[#132347]';
const quantity = new Intl.NumberFormat('es-CL', { maximumSignificantDigits: 15 });

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'No se pudo conectar con el simulador. Vuelve a intentarlo.';
}

export function ErpTestPanel({ projects }: { projects: ProjectItem[] }) {
  const [projectId, setProjectId] = useState(projects[0].id);
  const project = projects.find(p => p.id === projectId) ?? projects[0];

  return (
    <div className="rounded-lg border border-[#E2E0D8] bg-white text-[13px] text-[#4B525E]">
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-6 bg-[#EBF0FA] rounded-t-lg">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[#132347]">
            <Building2 className="size-5" /> Simulación de obra
          </h2>
          <p>Usa datos ficticios. Las pruebas no modifican el inventario ni el plan y no envían avisos.</p>
        </div>
        <div className={label + ' w-full sm:w-80'}>
          <label htmlFor="erp-project">Obra</label>
          <select id="erp-project" className={field} value={project.id} onChange={e => setProjectId(e.target.value)}>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
          </select>
        </div>
      </div>
      <div key={project.id} className="divide-y divide-[#E2E0D8]">
        <WcPlanner project={project} />
        <SupplyPreview projectId={project.id} />
      </div>
    </div>
  );
}

function WcPlanner({ project }: { project: ProjectItem }) {
  const buildings = project.buildings.filter(b => b.status === 'ACTIVE');
  const north = buildings.find(b => b.code === 'ED-N') ?? buildings[0];
  const [buildingId, setBuildingId] = useState(north?.id);
  const building = buildings.find(b => b.id === buildingId) ?? north;
  const [wcs, setWcs] = useState<ErpWc[] | null>(null);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void api.erpWcs(project.id, controller.signal)
      .then(data => setWcs(data.wcs))
      .catch(err => {
        if (!controller.signal.aborted) setError(errorText(err));
      });
    return () => controller.abort();
  }, [project.id, retry]);

  async function createWc(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!building || !wcs || saving) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError('');
    setConfirmation('');
    try {
      const wc = await api.putErpWc(project.id, {
        buildingId: building.id, code: String(form.get('code')), floor: Number(form.get('floor')),
      });
      // A repeated PUT for the same location returns the original fixture.
      setWcs([wc, ...wcs.filter(w => w.buildingId !== wc.buildingId || w.code !== wc.code)]);
      setConfirmation(`${wc.code} planificado en ${building.name}, piso ${wc.floor}.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 p-4 sm:p-6">
      <div>
        <h3 className={heading}>WC planificados</h3>
        <p>Los WC se conservan en el simulador hasta que se reinicie.</p>
      </div>
      {building ? (
        <form onSubmit={createWc} onChange={() => { setConfirmation(''); if (wcs) setError(''); }}>
          <fieldset disabled={!wcs || saving} className="grid grid-cols-[1fr_2fr] sm:grid-cols-[2fr_1fr_1.5fr_auto] gap-3 items-end">
            <div className={label + ' col-span-2 sm:col-span-1'}>
              <label htmlFor="erp-building">Edificio</label>
              <select id="erp-building" className={field} value={building.id} onChange={e => setBuildingId(e.target.value)}>
                {buildings.map(b => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}
              </select>
            </div>
            <label className={label}>
              Piso
              <input type="number" name="floor" className={field} required min={1} max={building.floors}
                key={building.id} defaultValue={Math.min(4, building.floors)} />
            </label>
            <label className={label}>
              Código
              <input name="code" className={field} required pattern="WC-[0-9]{1,6}" defaultValue="WC-401"
                title="Usa WC- seguido de 1 a 6 dígitos, por ejemplo WC-401." />
            </label>
            <button className={action + ' col-span-2 sm:col-span-1'} type="submit">
              <Plus className="size-4" /> {saving ? 'Creando…' : 'Crear WC'}
            </button>
          </fieldset>
        </form>
      ) : <p>La obra no tiene edificios activos.</p>}
      {error && (
        <p role="alert" className="text-red-800">
          {error} {!wcs && <button className="underline" onClick={() => setRetry(n => n + 1)}>Reintentar</button>}
        </p>
      )}
      {!wcs && !error && <p role="status">Consultando WC planificados…</p>}
      {confirmation && <p role="status" className="font-medium text-green-800">{confirmation}</p>}
      {!!wcs?.length && (
        <DataTable name="WC planificados" columns={['Código', 'Edificio', 'Piso', 'SKU']}
          emphasis={{ Código: 'font-semibold' }}
          rows={wcs.map(wc => ({
            key: wc.buildingId + '/' + wc.code,
            cells: [wc.code, project.buildings.find(b => b.id === wc.buildingId)?.name ?? 'Edificio no disponible', wc.floor, wc.sku],
          }))} />
      )}
    </section>
  );
}

function SupplyPreview({ projectId }: { projectId: string }) {
  const [scenario, setScenario] = useState<ErpScenario>('partial');
  const [file, setFile] = useState<File | null>(null);
  const [view, setView] = useState<{ data?: ErpPreview; loading?: boolean; error?: string }>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function resetPreview() {
    pending.current?.abort();
    setView({});
  }

  function chooseFile(next: File | null) {
    resetPreview();
    if (next && (!/\.(csv|xlsx)$/i.test(next.name) || next.size > 5 * 1024 * 1024)) {
      setView({ error: 'Selecciona un archivo CSV o XLSX de hasta 5 MiB.' });
      next = null;
    }
    if (!next && fileInput.current) fileInput.current.value = '';
    setFile(next);
  }

  async function consult(event: FormEvent) {
    event.preventDefault();
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setView({ loading: true });
    try {
      const data = await api.erpPreview(projectId, scenario, file, controller.signal);
      if (!controller.signal.aborted) setView({ data });
    } catch (err) {
      if (!controller.signal.aborted) setView({ error: errorText(err) });
    }
  }

  return (
    <section className="space-y-4 p-4 sm:p-6">
      <div>
        <h3 className={heading}>Abastecimiento</h3>
        <p>Consulta bodega y órdenes de compra. Para calcular faltantes, adjunta el plan semanal.</p>
      </div>
      <form className="grid gap-3 items-end md:grid-cols-[1fr_2fr_auto]" onSubmit={consult}>
        <div className={label}>
          <label htmlFor="erp-scenario">Escenario</label>
          <select id="erp-scenario" className={field} value={scenario} onChange={e => {
            resetPreview();
            setScenario(e.target.value as ErpScenario);
          }}>
            <option value="partial">Recepción parcial</option>
            <option value="complete">Recepción completa</option>
            <option value="outage">ERP caído</option>
          </select>
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="erp-plan" id="erp-plan-label" className="font-medium">Plan semanal</label>
          <span id="erp-formats" className="ml-2 text-xs">Opcional, CSV o XLSX de hasta 5 MiB</span>
          <div className="flex items-center gap-2">
            <input className="sr-only peer" id="erp-plan" aria-labelledby="erp-plan-label" aria-describedby="erp-formats"
              ref={fileInput} type="file" accept=".csv,.xlsx" onChange={e => chooseFile(e.target.files?.[0] ?? null)} />
            <label htmlFor="erp-plan" aria-hidden="true" className="flex min-w-0 flex-1 h-10 cursor-pointer items-center gap-2 rounded-[6px] border border-dashed border-[#9FB0CE] px-3 text-[#1C3D8C] hover:bg-[#EBF0FA] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
              <Paperclip className="size-4 shrink-0" /> <span className="truncate">{file?.name ?? 'Adjuntar archivo'}</span>
            </label>
            {file && <button type="button" onClick={() => chooseFile(null)} aria-label="Quitar archivo"
              title="Quitar archivo" className="p-2 hover:text-red-800"><X className="size-4" /></button>}
          </div>
        </div>
        <button className={action} type="submit" disabled={view.loading}>
          <Search className="size-4" />
          {view.loading ? 'Consultando…' : file ? 'Comparar con plan' : 'Consultar ERP'}
        </button>
      </form>
      {view.error && <p role="alert" className="text-red-800">{view.error}</p>}
      {view.data && <SupplyResults data={view.data} />}
    </section>
  );
}

function SupplyResults({ data }: { data: ErpPreview }) {
  const { items, orders, shortages, unmatched } = data;
  return (
    <div className="space-y-5" aria-live="polite">
      {shortages && (
        <div>
          <h4 className="font-semibold mb-2">Faltantes por partida</h4>
          {shortages.length > 0 && (
            <DataTable name="Faltantes por partida" columns={['Partida', 'Material', 'Requerido', 'Disponible', 'Faltante', 'Unidad', 'OC']}
              emphasis={{ Faltante: 'font-semibold bg-amber-50 text-amber-900' }}
              rows={shortages.map(row => ({
                key: row.wbsCode,
                cells: [row.wbsCode, row.materialName, row.requiredQty, row.availableQty, row.shortageQty, row.unit, row.poNumber ?? '—'],
              }))} />
          )}
          {!shortages.length && !unmatched?.length && <p className="font-medium text-green-800">0 faltantes</p>}
          {unmatched?.map(row => (
            <p key={row.wbsCode} className="text-amber-900">Sin datos de bodega para {row.wbsCode} ({row.materialName}).</p>
          ))}
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-[5fr_7fr]">
        <div className="min-w-0">
          <h4 className="font-semibold mb-2">Bodega</h4>
          <DataTable name="Bodega" columns={['SKU', 'Material', 'Disponible', 'Unidad']}
            rows={items.map(item => ({
              key: item.sku,
              cells: [item.sku, item.name, item.availableQty, item.unit],
            }))} />
        </div>
        <div className="min-w-0">
          <h4 className="font-semibold mb-2">Órdenes de compra</h4>
          <DataTable name="Órdenes de compra" columns={['OC', 'Proveedor', 'SKU', 'Pedido', 'Recibido', 'Saldo']}
            emphasis={{ Saldo: 'font-semibold' }}
            rows={orders.map(order => ({
              key: order.poNumber,
              cells: [order.poNumber, order.supplierName, order.sku, order.orderedQty, order.receivedQty, order.remainingQty],
            }))} />
        </div>
      </div>
    </div>
  );
}

interface DataTableProps {
  name: string;
  columns: string[];
  rows: Array<{ key: string; cells: (string | number)[] }>;
  emphasis?: Record<string, string>;
}

function DataTable({ name, columns, rows, emphasis }: DataTableProps) {
  return (
    <div className="overflow-x-auto rounded-[6px] border border-[#E2E0D8]">
      <table aria-label={name} className="w-full max-md:table-fixed text-left text-[#17191C] tabular-nums [&_th]:font-medium [&_th]:px-2.5 [&_th]:py-1.5">
        <thead className="max-md:sr-only bg-[#F6F5F1] text-[#4B525E]">
          <tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr>
        </thead>
        <tbody role="rowgroup" className="max-md:block divide-y divide-[#E2E0D8]">
          {rows.map(row => (
            <tr key={row.key} role="row" className="max-md:block max-md:py-1.5">
              {columns.map((column, index) => {
                const value = row.cells[index];
                return (
                  <td key={column} role="cell" className={`px-2.5 py-0.5 md:py-2 max-md:grid max-md:grid-cols-[5.5rem_1fr] ${emphasis?.[column] ?? ''}`}>
                    <span aria-hidden="true" className="md:hidden font-medium text-[#4B525E]">{column}</span>
                    <span className="max-md:wrap-anywhere">{typeof value === 'number' ? quantity.format(value) : value}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
