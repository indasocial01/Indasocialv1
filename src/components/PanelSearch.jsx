import { useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import { getMenuItems } from './Sidebar';

function normalize(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export default function PanelSearch({ items = [], onOpen }) {
  const dialog = useRef(null);
  const [query, setQuery] = useState('');
  const { currentUser } = useAuth();
  const router = useRouter();
  const pages = getMenuItems(currentUser?.type).map(({ label, href }) => ({
    label, category: 'Sección', keywords: href === '/settings' ? 'Configuración' : href,
    select: () => router.push(href),
  }));
  const term = normalize(query);
  const results = [...items, ...pages].filter(({ label, category, keywords }) =>
    normalize([label, category, keywords].join(' ')).includes(term)
  );

  function choose(item) {
    if (!item || item.disabled) return;
    dialog.current.close();
    item.select();
  }

  return (
    <>
      <button type="button" aria-label="Buscar" aria-haspopup="dialog"
        className="rounded-lg p-2 text-cyan-400 hover:bg-cyan-500/10"
        onClick={() => { onOpen(); dialog.current.showModal(); }}>
        <Search size={24} />
      </button>
      <dialog ref={dialog} aria-label="Buscar en el panel" onClose={() => setQuery('')}
        className="m-auto w-[min(92vw,32rem)] rounded-2xl border border-cyan-500/30 bg-gray-900 text-white backdrop:bg-black/70">
        <form className="flex items-center gap-3 border-b border-gray-700 p-4"
          onSubmit={(event) => { event.preventDefault(); choose(results[0]); }}>
          <Search size={20} className="text-cyan-400" />
          <input autoFocus type="search" aria-label="Buscar en el panel" value={query}
            placeholder="Buscar en el panel…" className="min-w-0 flex-1 bg-transparent"
            onChange={(event) => setQuery(event.target.value)} />
          <button type="button" aria-label="Cerrar búsqueda" onClick={() => dialog.current.close()}><X /></button>
        </form>
        <div className="max-h-[55dvh] overflow-y-auto p-2" key={query}>
          {!results.length && <p role="status" className="p-3 text-gray-300">Sin resultados. Prueba con otro término.</p>}
          {results.map((item, index) => (
            <button key={index} type="button" disabled={item.disabled} onClick={() => choose(item)}
              className="flex w-full items-center justify-between gap-3 rounded-lg p-3 text-left hover:bg-cyan-500/10 focus:bg-cyan-500/10 disabled:opacity-50">
              <span className="break-words min-w-0">{item.label}</span>
              <small className="shrink-0 text-cyan-300">{item.category}</small>
            </button>
          ))}
        </div>
      </dialog>
    </>
  );
}
