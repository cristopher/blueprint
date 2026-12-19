import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Grid2X2, X, type Building2 } from 'lucide-react';
import { NavLink } from 'react-router';
import type { NavTab } from '../App';

export interface NavItemConfig {
  id: NavTab;
  to: string;
  label: string;
  icon: typeof Building2;
  preload: () => Promise<unknown>;
}

const groups: [string, NavTab[]][] = [
  ['', ['projects', 'planning', 'decisions', 'erp', 'automations']],
  ['Comunicación', ['whatsapp', 'calls', 'contacts']],
  ['Gestión', ['users', 'assistant']],
];
const shortcuts: Partial<Record<NavTab, string>> = {
  projects: 'Obras',
  planning: 'Plan',
  decisions: 'Trabas',
  whatsapp: 'Chats',
};

export function Brand() {
  return (
    <NavLink className="dx-brand" to="/">
      <svg viewBox="0 0 32 32" width="33" height="33" fill="currentColor" aria-hidden="true">
        <path d="M2 12.5 13 7v7.5l-4.3 2.2v6L2 19.3zM15 6l9-4.5 6 3V21l-15 7.7v-7.6l8.3-4.2v-6.5L15 14.6z" />
        <path d="m11 18 10-5v2.7l-7.9 4V28L11 26.8z" />
      </svg>
      dextraba
    </NavLink>
  );
}

export function Navigation({
  active,
  items,
  children,
}: {
  active: NavTab;
  items: NavItemConfig[];
  children: ReactNode;
}) {
  const menu = useRef<HTMLDialogElement>(null);
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 951px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 951px)');
    const update = () => setDesktop(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  function link(id: NavTab, compact = false) {
    const item = items.find((candidate) => candidate.id === id);
    if (!item) return null;
    const Icon = item.icon;
    return (
      <NavLink
        key={id}
        to={item.to}
        end={item.to === '/'}
        aria-label={item.label}
        data-active={active === id}
        onMouseEnter={() => void item.preload()}
        onFocus={() => void item.preload()}
        onClick={() => menu.current?.close()}
      >
        <Icon size={18} strokeWidth={1.8} />
        <span>{compact ? (shortcuts[id] ?? item.label) : item.label}</span>
      </NavLink>
    );
  }

  const links = (
    <div className="dx-links">
      {groups.map(([title, ids]) => (
        <div key={title}>
          {title && <p>{title}</p>}
          {ids.map((id) => link(id))}
        </div>
      ))}
    </div>
  );

  if (desktop)
    return (
      <nav className="dx-rail" aria-label="Secciones">
        {children}
        {links}
      </nav>
    );
  return (
    <>
      <nav className="dx-dock" aria-label="Navegación móvil">
        <div>
          {(Object.keys(shortcuts) as NavTab[]).map((id) => link(id, true))}
          {items.filter((item) => !shortcuts[item.id]).map((item) => link(item.id, true))}
        </div>
        <button
          type="button"
          data-active={!shortcuts[active]}
          aria-haspopup="dialog"
          onClick={() => menu.current?.showModal()}
        >
          <Grid2X2 size={20} /> Más
        </button>
      </nav>
      <dialog
        ref={menu}
        className="dx-dialog"
        aria-label="Todas las secciones"
        onClick={(event) => {
          if (event.target === event.currentTarget) menu.current?.close();
        }}
      >
        <div className="dx-dialog-body">
          <div className="dx-row">
            <h2>Todas las secciones</h2>
            <button
              type="button"
              className="dx-icon"
              aria-label="Cerrar"
              onClick={() => menu.current?.close()}
            >
              <X />
            </button>
          </div>
          {links}
        </div>
      </dialog>
    </>
  );
}
