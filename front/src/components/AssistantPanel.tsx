import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Send, ClipboardList } from 'lucide-react';
import { api } from '../lib/api';

const CATEGORY_LABELS: Record<string, string> = {
  MATERIALES: 'Materiales',
  MANO_DE_OBRA: 'Mano de Obra',
  MAQUINARIA: 'Maquinaria',
  METODO: 'Planos y Método',
};

interface AssistantPanelProps {
  defaultProjectName?: string;
}

function renderFormattedAnswer(text: string) {
  return text.split('\n').map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <div key={lineIdx} className={line.trim() === '' ? 'h-2' : undefined}>
        {parts.map((part, i) =>
          part.startsWith('**') && part.endsWith('**') ? (
            <strong key={i} className="font-semibold text-[#17191C]">
              {part.slice(2, -2)}
            </strong>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
      </div>
    );
  });
}

export function AssistantPanel({ defaultProjectName }: AssistantPanelProps) {
  const [status, setStatus] = useState<{ configured: boolean; model: string } | null>(null);
  const [question, setQuestion] = useState(
    defaultProjectName
      ? `¿Qué tenemos en bodega hoy en ${defaultProjectName} y qué órdenes de compra faltan por despachar?`
      : '¿Qué obras activas tenemos hoy y qué alertas de bodega o compras están pendientes?',
  );
  const [answer, setAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const [sampleReport, setSampleReport] = useState(
    'Falta acero para la losa del piso 3, la cuadrilla quedaría parada mañana.',
  );
  const [classification, setClassification] = useState<{
    category4m: string;
    isHseCritical: boolean;
    summary: string;
    suggestedAction: string;
  } | null>(null);
  const [classifying, setClassifying] = useState(false);
  const [classifyError, setClassifyError] = useState<string | null>(null);

  useEffect(() => {
    api
      .aiStatus()
      .then((s) => setStatus({ configured: s.configured, model: s.model }))
      .catch(() => setStatus(null));
  }, []);

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    setAsking(true);
    setAskError(null);
    setAnswer(null);
    try {
      const res = await api.aiAsk(question);
      setAnswer(res.answer);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'No pudimos obtener respuesta.');
    } finally {
      setAsking(false);
    }
  }

  async function handleClassify(e: React.FormEvent) {
    e.preventDefault();
    setClassifying(true);
    setClassifyError(null);
    setClassification(null);
    try {
      const res = await api.aiClassify(sampleReport);
      setClassification(res.classification);
    } catch (err) {
      setClassifyError(err instanceof Error ? err.message : 'No pudimos clasificar el aviso.');
    } finally {
      setClassifying(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-[#17191C]">Consultas sobre tus obras</h2>
          <p className="text-[13px] text-[#4B525E]">
            Pregunta en lenguaje natural por obras, edificios, bodega compartida y órdenes de compra de tu constructora.
          </p>
        </div>
        {status && (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] border text-[12px] font-medium ${
              status.configured
                ? 'bg-[#EDF7F1] border-[#B7E1C8] text-[#157347]'
                : 'bg-[#FDF3EC] border-[#F5CBB0] text-[#B84A0E]'
            }`}
          >
            {status.configured ? (
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
            {status.configured
              ? 'Asistente activo'
              : 'Asistente sin configurar'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-5 space-y-4">
          <h3 className="text-[15px] font-semibold text-[#17191C]">Preguntar sobre mi constructora</h3>
          <form onSubmit={handleAsk} className="space-y-3">
            <textarea
              required
              rows={3}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="w-full p-3 rounded-[6px] border border-[#C8C5BA] text-[14px]"
            />
            <button
              type="submit"
              disabled={asking}
              className="h-10 px-4 rounded-[6px] bg-[#1C3D8C] hover:bg-[#153070] text-white text-[14px] font-medium inline-flex items-center gap-2 disabled:opacity-60"
            >
              <Send className="w-4 h-4" strokeWidth={1.75} />
              {asking ? 'Consultando...' : 'Consultar ahora'}
            </button>
          </form>

          {askError && (
            <div className="p-3.5 rounded-[6px] bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] text-[13px]">
              {askError}
            </div>
          )}

          {answer && (
            <div className="p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8] text-[14px] text-[#17191C] leading-relaxed space-y-1">
              {renderFormattedAnswer(answer)}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#1C3D8C]" strokeWidth={1.75} />
            <h3 className="text-[15px] font-semibold text-[#17191C]">
              Probar ordenamiento de aviso de terreno
            </h3>
          </div>
          <form onSubmit={handleClassify} className="space-y-3">
            <textarea
              required
              rows={3}
              value={sampleReport}
              onChange={(e) => setSampleReport(e.target.value)}
              className="w-full p-3 rounded-[6px] border border-[#C8C5BA] text-[14px]"
            />
            <button
              type="submit"
              disabled={classifying}
              className="h-10 px-4 rounded-[6px] border border-[#1C3D8C] text-[#1C3D8C] hover:bg-[#EBF0FA] text-[14px] font-medium disabled:opacity-60"
            >
              {classifying ? 'Revisando aviso...' : 'Clasificar aviso'}
            </button>
          </form>

          {classifyError && (
            <div className="p-3.5 rounded-[6px] bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] text-[13px]">
              {classifyError}
            </div>
          )}

          {classification && (
            <div className="p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8] space-y-2 text-[14px]">
              <div className="flex flex-wrap gap-2">
                <span className="px-2.5 py-0.5 rounded-[4px] bg-[#EBF0FA] border border-[#C5D4F2] text-[#1C3D8C] text-[12px] font-medium">
                  {CATEGORY_LABELS[classification.category4m] || classification.category4m}
                </span>
                {classification.isHseCritical && (
                  <span className="px-2.5 py-0.5 rounded-[4px] bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] text-[12px] font-medium">
                    Alerta de Seguridad · Urgente
                  </span>
                )}
              </div>
              <p className="text-[#17191C]">
                <strong>Resumen:</strong> {classification.summary}
              </p>
              <p className="text-[#4B525E]">
                <strong>Acción sugerida:</strong> {classification.suggestedAction}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
