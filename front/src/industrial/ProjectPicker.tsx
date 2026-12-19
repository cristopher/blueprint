import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';
import { useLocation } from 'react-router';
import type { ProjectItem } from '../lib/api';

// The picker scrolls to an existing section. All drafts stay mounted across projects.
export function ProjectPicker({
  projects,
  slot,
  busy,
  onCreate,
}: {
  projects: ProjectItem[];
  slot: HTMLElement | null;
  busy: boolean;
  onCreate?: () => void;
}) {
  const [selected, select] = useState<string>();
  const { hash } = useLocation();
  const linkedId = projects.find((p) => '#obra-' + p.id === hash)?.id;
  useEffect(() => {
    if (!linkedId) return;
    // Route changes reset the scroll position before the new page is painted.
    const frame = requestAnimationFrame(() => document.getElementById('obra-' + linkedId)?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [linkedId]);

  useEffect(() => {
    const nodes = projects.map((p) => document.getElementById('obra-' + p.id));
    const sync = () => {
      const atEnd =
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1;
      const next = atEnd
        ? nodes.length - 1
        : nodes.findIndex((node) => node && node.getBoundingClientRect().bottom > window.innerHeight * 0.4);
      select(projects[next]?.id ?? projects.at(-1)?.id);
    };
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    return () => window.removeEventListener('scroll', sync);
  }, [projects]);

  function picker() {
    return (
      <div className="dx-picker">
        <div className="dx-row">
          <h2>
            Obras <sup>{String(projects.length).padStart(2, '0')}</sup>
          </h2>
          {onCreate && (
            <button
              className="dx-new"
              type="button"
              aria-label="Nueva obra"
              disabled={busy}
              onClick={onCreate}
            >
              <Plus size={16} />
              <span>Nueva obra</span>
            </button>
          )}
        </div>
        <div className="dx-sites">
          {projects.map((project) => (
            <button
              className="dx-site"
              type="button"
              key={project.id}
              aria-pressed={project.id === selected}
              onClick={() => {
                document.getElementById('obra-' + project.id)?.scrollIntoView();
                select(project.id);
              }}
            >
              <code>{project.code}</code>
              <strong>{project.name}</strong>
              {project.location && <small>{project.location}</small>}
            </button>
          ))}
        </div>
      </div>
    );
  }
  return slot ? createPortal(picker(), slot) : <div className="dx-mobile-picker">{picker()}</div>;
}
