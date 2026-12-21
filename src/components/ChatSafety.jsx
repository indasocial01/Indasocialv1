import { reportReasons } from './reportReasons';
import { useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

export default function ChatSafety({ session, match, hidden, onHide }) {
  const dialog = useRef(null);

  const [status, setStatus] = useState('');
  const [draft, setDraft] = useState(null);

  async function sendReport(event) {
    event.preventDefault();
    if (status === 'sending' || !session) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setDraft(null);
    setStatus('sending');
    try {
      const response = await fetch('/api/chat-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: session.conversationId,
          reason: values.get('reason'),
          details: values.get('details'),
        }),
      });
      const result = await response.json();
      if (response.ok && result.sent) {
        form.elements.reason.value = '';
        form.elements.details.value = '';
        setStatus('Reporte enviado a soporte.');
      } else if (result.draft) {
        const { to, subject, text } = result.draft;
        setDraft('mailto:' + to + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text));
        setStatus('Envío automático sin configurar. Abre el correo y pulsa Enviar para completar el reporte.');
      } else {
        setStatus(response.status === 429 ? 'Espera 30 segundos antes de volver a enviar.' : 'No se pudo confirmar el envío. Inténtalo de nuevo.');
      }
    } catch {
      setStatus('No se pudo confirmar el envío. Revisa tu conexión.');
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-gray-800 bg-cyan-950/30 px-4 py-2 text-xs text-gray-300">
      <p className="flex-1">Esta conversación se monitorea automáticamente para detectar datos de contacto antes del envío.</p>
      <button type="button" onClick={() => dialog.current.showModal()}
        className="flex items-center gap-1 rounded-lg border border-amber-400/40 p-2 text-amber-200 hover:bg-amber-400/10">
        <ShieldAlert size={16} /> Seguridad
      </button>
      {hidden && <button type="button" className="text-cyan-300" onClick={() => onHide(false)}>Mostrar mensajes ocultos</button>}
      <dialog ref={dialog} aria-label="Seguridad del chat"
        className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-gray-700 bg-gray-900 p-5 text-sm text-white backdrop:bg-black/75">
        <form onSubmit={sendReport} onChange={() => { if (status !== "sending") { setDraft(null); setStatus(""); } }} className="space-y-4">
          <h3 className="text-lg font-bold">Seguridad del chat</h3>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 accent-cyan-400" checked={hidden}
              onChange={(event) => onHide(event.target.checked)} />
            Ocultar mensajes de la otra persona hasta cerrar el chat
          </label>
          <label className="block">Motivo del reporte
            <select disabled={status === "sending"} name="reason" required defaultValue="" className="mt-1 block w-full rounded-lg bg-gray-800 p-3">
              <option disabled value="">Selecciona un motivo</option>
              {reportReasons.map(reason =>
                <option key={reason}>{reason}</option>)}
            </select>
          </label>
          <label className="block">¿Qué ocurrió? (opcional)
            <textarea disabled={status === "sending"} name="details" rows={3} maxLength={1500} className="mt-1 block w-full rounded-lg bg-gray-800 p-3" />
          </label>
          <p className="text-gray-300">Soporte recibirá el motivo, tu descripción, el nombre del contacto y los identificadores de los participantes y del chat.</p>
          {!session && <p>Espera a que se conecte el chat para enviar el reporte.</p>}
          {status && status !== 'sending' && <p role="status">{status}</p>}
          {draft && <a className="block text-cyan-300 underline" href={draft}>Abrir correo para enviar</a>}
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => dialog.current.close()}>Cerrar</button>
            <button type="submit" disabled={!session || status === 'sending'}
              className="rounded-lg bg-cyan-300 px-3 py-2 font-semibold text-gray-950 disabled:opacity-50">
              {status === 'sending' ? 'Enviando…' : 'Enviar a soporte'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
