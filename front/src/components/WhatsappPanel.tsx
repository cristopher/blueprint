import { useEffect, useState } from 'react';
import { MessageSquare, RefreshCw, Send } from 'lucide-react';
import { api, type WaMessageItem, type WaStatusResponse } from '../lib/api';

const STATUS_BADGE: Record<string, { label: string; style: string }> = {
  CONNECTED: {
    label: 'WhatsApp conectado',
    style: 'bg-[#EDF7F1] border-[#B7E1C8] text-[#157347]',
  },
  QR_READY: {
    label: 'Listo para vincular (escanea el QR)',
    style: 'bg-[#FDF3EC] border-[#F5CBB0] text-[#B84A0E]',
  },
  STARTING: {
    label: 'Iniciando sesión de WhatsApp...',
    style: 'bg-[#EBF0FA] border-[#C5D4F2] text-[#1C3D8C]',
  },
  AUTHENTICATING: {
    label: 'Confirmando vínculo...',
    style: 'bg-[#EBF0FA] border-[#C5D4F2] text-[#1C3D8C]',
  },
  DISCONNECTED: {
    label: 'Desconectado',
    style: 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]',
  },
  OFFLINE: {
    label: 'Esperando servicio de WhatsApp',
    style: 'bg-[#EFEDE7] border-[#C8C5BA] text-[#4B525E]',
  },
};

export function WhatsappPanel() {
  const [status, setStatus] = useState<WaStatusResponse | null>(null);
  const [messages, setMessages] = useState<WaMessageItem[]>([]);
  const [to, setTo] = useState('+569');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadAll() {
    try {
      const [st, msgs] = await Promise.all([api.waStatus(), api.waMessages()]);
      setStatus(st);
      setMessages(msgs);
    } catch {
      // Silencioso en polling
    }
  }

  useEffect(() => {
    loadAll();
    const timer = setInterval(loadAll, 5000);
    return () => clearInterval(timer);
  }, []);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setFeedback(null);
    try {
      await api.waSend(to, body);
      setBody('');
      setFeedback('Mensaje puesto en cola para envío por WhatsApp.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo enviar el mensaje.');
    } finally {
      setSending(false);
    }
  }

  const badge = STATUS_BADGE[status?.status || 'OFFLINE'] || STATUS_BADGE.OFFLINE;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[17px] font-semibold text-[#17191C]">WhatsApp de la obra</h2>
          <p className="text-[13px] text-[#4B525E]">
            Vincula el teléfono de obra escaneando el código QR para recibir avisos y enviar seguimientos.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="h-9 px-3 rounded-[6px] border border-[#C8C5BA] bg-white hover:bg-[#F6F5F1] text-[13px] inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
          Actualizar
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold text-[#17191C]">Estado de la conexión</span>
            <span className={`px-2.5 py-1 rounded-[4px] border text-[12px] font-medium ${badge.style}`}>
              {badge.label}
            </span>
          </div>

          {status?.qrDataUrl ? (
            <div className="flex flex-col items-center p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8]">
              <img
                src={status.qrDataUrl}
                alt="Código QR para vincular WhatsApp"
                className="w-56 h-56 rounded-[6px] border border-[#E2E0D8] bg-white p-2"
              />
              <p className="text-[13px] text-[#4B525E] mt-3 text-center">
                Abre WhatsApp en tu celular → <strong>Dispositivos vinculados</strong> →{' '}
                <strong>Vincular un dispositivo</strong> y apunta al código.
              </p>
            </div>
          ) : status?.status === 'CONNECTED' ? (
            <div className="p-4 rounded-[6px] bg-[#EDF7F1] border border-[#B7E1C8] text-[14px] text-[#157347]">
              Conectado como <strong>{status.info?.pushname || 'Destraba'}</strong>
              {status.info?.number ? (
                <span className="font-numeric"> (+{status.info.number})</span>
              ) : null}
              . Los mensajes que lleguen aparecerán automáticamente a la derecha.
            </div>
          ) : (
            <div className="p-4 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8] text-[13px] text-[#4B525E]">
              Cuando levantes los contenedores con Docker Compose, el código QR aparecerá automáticamente aquí en unos segundos.
            </div>
          )}

          <form onSubmit={handleSend} className="pt-4 border-t border-[#E2E0D8] space-y-3">
            <div className="text-[14px] font-semibold text-[#17191C]">Enviar mensaje de prueba</div>
            {feedback && (
              <div className="px-3 py-2 rounded-[6px] bg-[#EBF0FA] border border-[#C5D4F2] text-[#1C3D8C] text-[13px]">
                {feedback}
              </div>
            )}
            <div>
              <label className="block text-[12px] font-medium text-[#4B525E] mb-1">
                Número con código de país (sin espacios)
              </label>
              <input
                required
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="+56912345678"
                className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] font-numeric"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#4B525E] mb-1">Mensaje</label>
              <textarea
                required
                rows={3}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Hola bodega, ¿llegaron los 15 WC de la OC-412?"
                className="w-full p-3 rounded-[6px] border border-[#C8C5BA] text-[14px]"
              />
            </div>
            <button
              type="submit"
              disabled={sending}
              className="h-10 px-4 rounded-[6px] bg-[#1C3D8C] hover:bg-[#153070] text-white text-[14px] font-medium inline-flex items-center gap-2 disabled:opacity-60"
            >
              <Send className="w-4 h-4" strokeWidth={1.75} />
              {sending ? 'Enviando...' : 'Enviar por WhatsApp'}
            </button>
          </form>
        </div>

        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-5 flex flex-col">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[#17191C] mb-4">
            <MessageSquare className="w-4 h-4 text-[#1C3D8C]" strokeWidth={1.75} />
            <span>Últimos mensajes recibidos ({messages.length})</span>
          </div>
          {messages.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[13px] text-[#6B7280] py-10">
              Aún no llegan mensajes por WhatsApp para tu constructora.
            </div>
          ) : (
            <div className="space-y-3 overflow-y-auto max-h-[480px]">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className="p-3.5 rounded-[6px] bg-[#F6F5F1] border border-[#E2E0D8] space-y-1"
                >
                  <div className="flex items-center justify-between text-[12px] text-[#4B525E]">
                    <span className="font-medium text-[#17191C]">
                      {m.senderName || m.senderRef}
                    </span>
                    <span className="font-numeric">
                      {new Date(m.capturedAt).toLocaleString('es-CL')}
                    </span>
                  </div>
                  <p className="text-[14px] text-[#17191C] whitespace-pre-wrap">{m.rawText}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
