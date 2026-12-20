import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, ClipboardCheck, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import {
  api,
  type AuthUser,
  type LookaheadChecklistTemplate,
  type LookaheadConstraintCategory,
  type LookaheadExecutionMode,
  type LookaheadTemplateItem,
} from '../lib/api';

const CATEGORIES: { value: LookaheadConstraintCategory; label: string }[] = [
  { value: 'MATERIALES', label: 'Materiales · ERP' },
  { value: 'MANO_DE_OBRA', label: 'Mano de obra' },
  { value: 'SEGURIDAD', label: 'Seguridad (HSE)' },
  { value: 'TERRENO', label: 'Condiciones terreno' },
  { value: 'ARQUITECTURA', label: 'Arquitectura / Método' },
];

const ACTIONS = [
  { value: 'VERIFY_ERP', label: 'Verificar ERP' },
  { value: 'CALL_SUPPLIER', label: 'Llamar proveedor' },
  { value: 'WHATSAPP_SUBCONTRACTOR', label: 'WhatsApp subcontrato' },
  { value: 'CALL_SUBCONTRACTOR', label: 'Llamar subcontrato' },
  { value: 'CALL_FIELD_CHIEF', label: 'Llamar jefe de terreno' },
  { value: 'WHATSAPP_FIELD_CHIEF', label: 'WhatsApp jefe de terreno' },
  { value: 'MARK_RELEASED', label: 'Marcar liberada' },
] as const;

const emptyItem = (): Partial<LookaheadTemplateItem> & { category: LookaheadConstraintCategory; title: string } => ({
  category: 'ARQUITECTURA',
  title: '',
  detail: '',
  materialQuery: '',
  defaultQty: undefined,
  unit: '',
  recommendedAction: 'MARK_RELEASED',
});

export function LookaheadTemplatesPanel({ user, onChanged }: { user: AuthUser; onChanged?: () => void }) {
  const canManage = user.tenantRole === 'TENANT_ADMIN' || user.tenantRole === 'OPERATIONS_MANAGER';
  const [templates, setTemplates] = useState<LookaheadChecklistTemplate[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newKeywords, setNewKeywords] = useState('');
  const [newMode, setNewMode] = useState<LookaheadExecutionMode>('SUBCONTRATISTA');
  const [editingItem, setEditingItem] = useState<{ key: string; id: string } | null>(null);
  const [itemDraft, setItemDraft] = useState(emptyItem());
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [metaDraft, setMetaDraft] = useState<{ key: string; name: string; keywords: string; defaultExecutionMode: LookaheadExecutionMode } | null>(null);

  async function load() {
    setError(null);
    try {
      setTemplates(await api.listLookaheadTemplates());
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las plantillas.');
    }
  }

  useEffect(() => { void load(); }, []);

  if (!canManage) return null;

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key); setError(null);
    try { await fn(); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar.'); }
    finally { setBusy(null); }
  }

  return (
    <div className="bg-white border border-[#E2E0D8] rounded-[10px] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold text-[#132347]">Plantillas base de checklist</h3>
          <p className="text-[12.5px] text-[#4B525E] mt-1">
            La IA y el sistema usan estas plantillas para generar el checklist al subir una planificación. Si una tarea coincide por palabra clave, se aplican sus restricciones; las sugerencias IA quedan pendientes de aprobación y lo aprendido se puede guardar aquí.
          </p>
        </div>
      </div>

      {error ? <div role="alert" className="px-3 py-2 rounded-[6px] bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-[12.5px]">{error}</div> : null}

      <div className="space-y-2">
        {templates.map((tpl) => {
          const open = openKey === tpl.key;
          const editingMeta = metaDraft?.key === tpl.key;
          return (
            <div key={tpl.key} className="border border-[#E2E0D8] rounded-[8px]">
              <div className="flex items-center gap-2 px-3 py-2.5">
                <button type="button" className="p-1 text-[#6B7280] hover:text-[#132347]" aria-label={open ? 'Contraer' : 'Expandir'} onClick={() => setOpenKey(open ? null : tpl.key)}>
                  {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-[#132347]">{tpl.name}</div>
                  <div className="text-[11.5px] text-[#6B7280]">
                    {tpl.items.length} restricciones · {tpl.learnedCount} aprendidas · palabras clave: {tpl.keywords.join(', ') || '(sin palabras clave)'} · {tpl.defaultExecutionMode === 'SUBCONTRATISTA' ? 'Subcontratista' : 'Por la casa'}
                  </div>
                </div>
                <button type="button" className="dx-icon" title="Editar plantilla" aria-label="Editar plantilla" onClick={() => setMetaDraft(editingMeta ? null : { key: tpl.key, name: tpl.name, keywords: tpl.keywords.join(', '), defaultExecutionMode: tpl.defaultExecutionMode })}><Pencil className="w-4 h-4" /></button>
                <button type="button" className="dx-icon" title="Eliminar plantilla" aria-label="Eliminar plantilla" disabled={busy === tpl.key} onClick={() => { if (confirm(`¿Eliminar la plantilla "${tpl.name}"?`)) void run(tpl.key, () => api.deleteLookaheadTemplate(tpl.key).then(() => undefined)); }}><Trash2 className="w-4 h-4 text-[#991B1B]" /></button>
              </div>

              {editingMeta && metaDraft ? (
                <div className="px-4 pb-3 grid grid-cols-1 sm:grid-cols-3 gap-2 border-t border-[#ECEAE2] pt-3">
                  <input aria-label="Nombre plantilla" value={metaDraft.name} onChange={(e) => setMetaDraft({ ...metaDraft, name: e.target.value })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px]" placeholder="Nombre" />
                  <input aria-label="Palabras clave" value={metaDraft.keywords} onChange={(e) => setMetaDraft({ ...metaDraft, keywords: e.target.value })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px]" placeholder="Palabras clave (coma)" />
                  <div className="flex gap-2">
                    <select aria-label="Modalidad por defecto" value={metaDraft.defaultExecutionMode} onChange={(e) => setMetaDraft({ ...metaDraft, defaultExecutionMode: e.target.value as LookaheadExecutionMode })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px] flex-1">
                      <option value="SUBCONTRATISTA">Subcontratista</option>
                      <option value="POR_LA_CASA">Por la casa</option>
                    </select>
                    <button type="button" disabled={busy === tpl.key} className="min-h-10 px-3 rounded-[6px] bg-[#132347] text-white text-[12px] font-medium inline-flex items-center gap-1" onClick={() => void run(tpl.key, async () => { await api.updateLookaheadTemplate(tpl.key, { name: metaDraft.name, keywords: metaDraft.keywords.split(',').map(s=>s.trim()).filter(Boolean), defaultExecutionMode: metaDraft.defaultExecutionMode }); setMetaDraft(null); })}><Save className="w-3.5 h-3.5" />Guardar</button>
                  </div>
                </div>
              ) : null}

              {open ? (
                <div className="px-4 pb-4 space-y-2 border-t border-[#ECEAE2] pt-3">
                  {tpl.items.map((item) => {
                    const editing = editingItem?.key === tpl.key && editingItem.id === item.id;
                    return (
                      <div key={item.id} className="border border-[#ECEAE2] rounded-[6px] p-3 bg-[#FAF9F6]">
                        {!editing ? (
                          <div className="flex items-start gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded bg-white border border-[#D4D2C9] text-[10.5px] font-medium text-[#4B525E]">{CATEGORIES.find(c=>c.value===item.category)?.label ?? item.category}</span>
                                {item.learned ? <span className="px-2 py-0.5 rounded bg-[#ECFDF5] text-[#065F46] text-[10.5px] font-medium">Aprendida</span> : null}
                              </div>
                              <div className="text-[13px] font-semibold text-[#132347] mt-1">{item.title}</div>
                              {item.detail ? <div className="text-[12px] text-[#4B525E] mt-0.5">{item.detail}</div> : null}
                              <div className="text-[11px] text-[#6B7280] mt-1">
                                Acción: {ACTIONS.find(a=>a.value===item.recommendedAction)?.label ?? item.recommendedAction ?? 'Marcar liberada'}
                                {item.category === 'MATERIALES' ? ` · Material: ${item.materialQuery || '—'} · Cant.: ${item.defaultQty ?? '—'} ${item.unit || ''}` : ''}
                              </div>
                            </div>
                            <button type="button" className="dx-icon" aria-label="Editar ítem" onClick={() => { setEditingItem({ key: tpl.key, id: item.id }); setItemDraft({ ...item }); }}><Pencil className="w-4 h-4" /></button>
                            <button type="button" className="dx-icon" aria-label="Eliminar ítem" disabled={busy === item.id} onClick={() => { if (confirm('¿Eliminar esta restricción de la plantilla?')) void run(item.id, () => api.deleteLookaheadTemplateItem(tpl.key, item.id).then(() => undefined)); }}><Trash2 className="w-4 h-4 text-[#991B1B]" /></button>
                          </div>
                        ) : (
                          <TemplateItemForm
                            draft={itemDraft}
                            setDraft={setItemDraft}
                            busy={busy === item.id}
                            submitLabel="Guardar"
                            onCancel={() => { setEditingItem(null); setItemDraft(emptyItem()); }}
                            onSubmit={() => void run(item.id, async () => {
                              await api.updateLookaheadTemplateItem(tpl.key, item.id, {
                                category: itemDraft.category,
                                title: itemDraft.title,
                                detail: itemDraft.detail || '',
                                materialQuery: itemDraft.materialQuery || '',
                                defaultQty: itemDraft.defaultQty,
                                unit: itemDraft.unit || '',
                                recommendedAction: itemDraft.recommendedAction as any,
                              });
                              setEditingItem(null); setItemDraft(emptyItem());
                            })}
                          />
                        )}
                      </div>
                    );
                  })}

                  {addingKey === tpl.key ? (
                    <div className="border border-[#D4D2C9] rounded-[6px] p-3 bg-white">
                      <div className="text-[12.5px] font-semibold text-[#132347] mb-2">Nueva restricción de plantilla</div>
                      <TemplateItemForm
                        draft={itemDraft}
                        setDraft={setItemDraft}
                        busy={busy === `add:${tpl.key}`}
                        submitLabel="Agregar"
                        onCancel={() => { setAddingKey(null); setItemDraft(emptyItem()); }}
                        onSubmit={() => void run(`add:${tpl.key}`, async () => {
                          await api.addLookaheadTemplateItem(tpl.key, {
                            category: itemDraft.category,
                            title: itemDraft.title || '',
                            detail: itemDraft.detail || '',
                            materialQuery: itemDraft.materialQuery || '',
                            defaultQty: itemDraft.defaultQty,
                            unit: itemDraft.unit || '',
                            recommendedAction: itemDraft.recommendedAction as any,
                          });
                          setAddingKey(null); setItemDraft(emptyItem());
                        })}
                      />
                    </div>
                  ) : (
                    <button type="button" className="h-9 px-3 rounded-[6px] border border-[#D4D2C9] bg-white hover:bg-[#FAF9F6] text-[#132347] text-[12.5px] font-medium inline-flex items-center gap-1.5" onClick={() => { setAddingKey(tpl.key); setEditingItem(null); setItemDraft(emptyItem()); }}>
                      <Plus className="w-3.5 h-3.5" /> Agregar restricción
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="border border-dashed border-[#D4D2C9] rounded-[8px] p-4 space-y-3">
        <div className="text-[13px] font-semibold text-[#132347]">Nueva plantilla</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input aria-label="Nombre nueva plantilla" value={newName} onChange={(e) => setNewName(e.target.value)} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px]" placeholder="Nombre (ej. Instalación de ventana)" />
          <input aria-label="Palabras clave nueva plantilla" value={newKeywords} onChange={(e) => setNewKeywords(e.target.value)} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px]" placeholder="Palabras clave separadas por coma" />
          <div className="flex gap-2">
            <select aria-label="Modalidad nueva plantilla" value={newMode} onChange={(e) => setNewMode(e.target.value as LookaheadExecutionMode)} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px] flex-1">
              <option value="SUBCONTRATISTA">Subcontratista</option>
              <option value="POR_LA_CASA">Por la casa</option>
            </select>
            <button type="button" disabled={busy === 'create' || !newName.trim()} className="min-h-10 px-3 rounded-[6px] bg-[#132347] text-white text-[12px] font-medium inline-flex items-center gap-1 disabled:opacity-50" onClick={() => void run('create', async () => { await api.createLookaheadTemplate({ name: newName.trim(), keywords: newKeywords.split(',').map(s=>s.trim()).filter(Boolean), defaultExecutionMode: newMode }); setNewName(''); setNewKeywords(''); })}><Plus className="w-3.5 h-3.5" />Crear</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LookaheadTemplatesPage({ user }: { user: AuthUser }) {
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[#1C3D8C]">
          <ClipboardCheck className="w-4 h-4" />
          <span>Gestión · IA de planificación</span>
        </div>
        <h2 className="text-[20px] font-semibold text-[#132347] mt-1">Plantillas de restricciones IA</h2>
        <p className="text-[13.5px] text-[#4B525E] mt-0.5 max-w-[740px]">
          Estas plantillas son la base que usa dextraba para identificar restricciones al subir una planificación.
          Puedes revisar las aprendidas y ajustarlas manualmente para mejorar las decisiones de la IA.
        </p>
      </div>
      <LookaheadTemplatesPanel user={user} />
    </div>
  );
}

function TemplateItemForm({
  draft, setDraft, busy, submitLabel, onCancel, onSubmit,
}: {
  draft: Partial<LookaheadTemplateItem> & { category: LookaheadConstraintCategory; title: string };
  setDraft: (v: Partial<LookaheadTemplateItem> & { category: LookaheadConstraintCategory; title: string }) => void;
  busy: boolean;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <select aria-label="Categoría" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as LookaheadConstraintCategory })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px] bg-white">
          {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <input aria-label="Título restricción" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px] sm:col-span-2" placeholder="Título (ej. Verificar stock de porcelanato)" />
      </div>
      <input aria-label="Detalle restricción" value={draft.detail || ''} onChange={(e) => setDraft({ ...draft, detail: e.target.value })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px] w-full" placeholder="Detalle / instrucción" />
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <input aria-label="Material ERP (si aplica)" value={draft.materialQuery || ''} onChange={(e) => setDraft({ ...draft, materialQuery: e.target.value })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px]" placeholder="Material ERP (si aplica)" />
        <input aria-label="Cantidad por defecto" type="number" min={0} value={draft.defaultQty ?? ''} onChange={(e) => setDraft({ ...draft, defaultQty: e.target.value === '' ? undefined : Number(e.target.value) })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px]" placeholder="Cantidad" />
        <input aria-label="Unidad" value={draft.unit || ''} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px]" placeholder="Unidad" />
        <select aria-label="Acción recomendada" value={draft.recommendedAction || 'MARK_RELEASED'} onChange={(e) => setDraft({ ...draft, recommendedAction: e.target.value as any })} className="min-h-10 px-2.5 rounded-[6px] border border-[#D4D2C9] text-[13px] bg-white">
          {ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" disabled={busy || !draft.title.trim()} className="min-h-9 px-3 rounded-[6px] bg-[#132347] text-white text-[12px] font-medium inline-flex items-center gap-1 disabled:opacity-50" onClick={onSubmit}><Save className="w-3.5 h-3.5" />{submitLabel}</button>
        <button type="button" className="min-h-9 px-3 rounded-[6px] border border-[#D4D2C9] bg-white text-[12px] inline-flex items-center gap-1" onClick={onCancel}><X className="w-3.5 h-3.5" />Cancelar</button>
      </div>
    </div>
  );
}

export function LookaheadTemplatesPage({ user }: { user: AuthUser }) {
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[#1C3D8C]">
          <ClipboardCheck className="w-4 h-4" />
          <span>Gestión · IA de planificación</span>
        </div>
        <h2 className="text-[20px] font-semibold text-[#132347] mt-1">Plantillas de restricciones IA</h2>
        <p className="text-[13.5px] text-[#4B525E] mt-0.5 max-w-[740px]">
          Estas plantillas son la base que usa dextraba para identificar restricciones al subir una planificación.
          Puedes revisar las aprendidas y ajustarlas manualmente para mejorar las decisiones de la IA.
        </p>
      </div>
      <LookaheadTemplatesPanel user={user} />
    </div>
  );
}
