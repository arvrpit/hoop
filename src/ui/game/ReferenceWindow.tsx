// The finished-piece window: the piece the player is copying. Docked at the right edge, floating
// where you drag it (and as wide as you pull it), expanded over the hoop to zoom into the details,
// or tucked away as a small chip. The choice is remembered.
import { useEffect, useRef, useState } from 'react';
import { patterns } from '../../model/patterns';
import { useGame } from '../../state/game';
import { useHoop } from '../../state/store';
import { DockIcon, ExpandIcon, FloatIcon, MinimiseIcon } from '../icons';
import { pieceImage } from './pieces';

export function ReferenceWindow() {
  const id = useHoop((s) => s.patternId);
  const mode = useGame((s) => s.refMode);
  const back = useGame((s) => s.refBack);
  const pos = useGame((s) => s.refPos);
  const setRef = useGame((s) => s.setRef);
  const [drag, setDrag] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const p = patterns[id];
  if (!p) return null;
  const src = pieceImage(id);
  const alt = `The finished ${p.title.toLowerCase()}`;

  if (mode === 'minimised')
    return (
      <button className="hoop-ref-chip" onClick={() => setRef(back)} aria-label="Show the finished piece">
        <img src={src} alt="" />
        Finished piece
      </button>
    );
  if (mode === 'expanded') return <Expanded src={src} alt={alt} onClose={() => setRef(back)} />;

  const floating = mode === 'floating';
  const at = drag ?? pos;
  return (
    <section
      className="hoop-ref"
      data-mode={mode}
      aria-label="Finished piece"
      style={floating ? { left: at.x, top: at.y } : undefined}
    >
      <header
        onPointerDown={(e) => {
          if (!floating || (e.target as Element).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag({ x: pos.x, y: pos.y, dx: e.clientX - pos.x, dy: e.clientY - pos.y });
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const x = Math.min(Math.max(8, e.clientX - drag.dx), window.innerWidth - 120);
          const y = Math.min(Math.max(8, e.clientY - drag.dy), window.innerHeight - 60);
          setDrag({ ...drag, x, y });
        }}
        onPointerUp={() => {
          if (drag) useGame.getState().set({ refPos: { x: drag.x, y: drag.y } });
          setDrag(null);
        }}
      >
        <span>Finished piece</span>
        <WindowButton
          label={floating ? 'Dock to the side' : 'Float'}
          onClick={() => setRef(floating ? 'docked' : 'floating')}
        >
          {floating ? <DockIcon /> : <FloatIcon />}
        </WindowButton>
        <WindowButton label="Expand" onClick={() => setRef('expanded')}>
          <ExpandIcon />
        </WindowButton>
        <WindowButton label="Minimise" onClick={() => setRef('minimised')}>
          <MinimiseIcon />
        </WindowButton>
      </header>
      <button className="picture" onClick={() => setRef('expanded')} aria-label="Expand the finished piece">
        <img src={src} alt={alt} draggable={false} />
      </button>
    </section>
  );
}

function WindowButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button className="win" aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}

/** Large view over the hoop: scroll or +/− to zoom, drag to look around, Esc to close. */
function Expanded({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const zoomTo = (z: number) => {
    const nz = Math.min(6, Math.max(1, z));
    setZoom(nz);
    if (nz === 1) setPan({ x: 0, y: 0 });
  };
  return (
    <div
      className="hoop-dialog-backdrop hoop-ref-expanded"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        className="frame"
        role="dialog"
        aria-modal="true"
        aria-label="Finished piece"
        tabIndex={-1}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          if (e.key === '+' || e.key === '=') zoomTo(zoom * 1.25);
          if (e.key === '-') zoomTo(zoom / 1.25);
        }}
      >
        <div
          className="view"
          onWheel={(e) => zoomTo(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
          }}
          onPointerMove={(e) => {
            if (drag.current && zoom > 1)
              setPan({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
          }}
          onPointerUp={() => (drag.current = null)}
          onDoubleClick={() => zoomTo(zoom > 1 ? 1 : 2.5)}
        >
          <img
            src={src}
            alt={alt}
            draggable={false}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          />
        </div>
        <div className="tools">
          <button aria-label="Zoom out" onClick={() => zoomTo(zoom / 1.25)}>
            −
          </button>
          <output aria-label="Zoom">{Math.round(zoom * 100)}%</output>
          <button aria-label="Zoom in" onClick={() => zoomTo(zoom * 1.25)}>
            +
          </button>
          <button className="close" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
