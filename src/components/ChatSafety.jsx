import { useRef } from 'react';
import { ShieldAlert } from 'lucide-react';

export default function ChatSafety({ session, match, hidden, onHide }) {
  const dialog = useRef(null);

  function download(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const report = [
      'Reporte de seguridad de IndaSocial',
      new Date().toISOString(),
      'Conversación: ' + (session?.conversationId ?? 'Sin conexión'),
      'Match: ' + match.id,
      'Contacto: ' + match.profile.name,
      'Motivo: ' + form.get('reason'),
      'Descripción: ' + form.get('details').trim(),
    ].join('\n');
    const url = URL.createObjectURL(new Blob([report], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'reporte-seguridad.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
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
        <form onSubmit={download} className="space-y-4">
          <h3 className="text-lg font-bold">Seguridad del chat</h3>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 accent-cyan-400" checked={hidden}
              onChange={(event) => onHide(event.target.checked)} />
            Ocultar mensajes de la otra persona hasta cerrar el chat
          </label>
          <label className="block">Motivo del reporte
            <select name="reason" required defaultValue="" className="mt-1 block w-full rounded-lg bg-gray-800 p-3">
              <option disabled value="">Selecciona un motivo</option>
              {['Acoso', 'Bullying o intimidación', 'Amenazas', 'Discriminación', 'Contenido sexual no solicitado', 'Fraude', 'Otro'].map(reason =>
                <option key={reason}>{reason}</option>)}
            </select>
          </label>
          <label className="block">¿Qué ocurrió? (opcional)
            <textarea name="details" rows={3} maxLength={1500} className="mt-1 block w-full rounded-lg bg-gray-800 p-3" />
          </label>
          <p className="text-gray-300">El reporte se descarga en tu dispositivo. Incluye el nombre del contacto y los identificadores del chat. No se envía a soporte ni incluye mensajes automáticamente.</p>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => dialog.current.close()}>Cerrar</button>
            <button className="rounded-lg bg-cyan-300 px-3 py-2 font-semibold text-gray-950">Descargar reporte</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
