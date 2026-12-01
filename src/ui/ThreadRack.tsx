// The thread rack (spec 8.1), as a group in the bottom toolbar. Up to `tuning.threadSlots` threads
// sit in the toolbar; with more, the last slot becomes a stack of the hidden ones (tucked behind each
// other under a shadow, fading out under a gradient, with a "+n" count). Hovering the stack (or
// tabbing to it, or tapping it) lifts an elevated tray above the toolbar with every thread.
// The thread on the needle is always in the toolbar. Click a skein (or press 1–9) to put it on the
// needle; if it has an unfinished line, stitching picks up from its last hole. Click the one on the
// needle to open its editor. ⋯ or right-click edits, renames or removes a thread. + adds a thread
// in the next floss colour and opens its editor, so you see what was picked; up to `tuning.maxThreads`.
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { threadMaterials, tuning } from '../tuning';
import { nextThread } from '../model/threadColors';
import type { Thread } from '../model/types';
import { session, useSession } from '../state/session';
import { askConfirm, useUi } from '../state/ui';
import { useHoop } from '../state/store';
import { Skein } from './Skein';

/** Which threads sit in the toolbar: all of them if they fit, else the first few plus the one on the needle. */
function splitThreads<T extends { id: string }>(threads: T[], activeId: string | null, slots: number) {
  if (threads.length <= slots) return { shown: threads, hidden: [] as T[] };
  let shown = threads.slice(0, slots - 1); // the last slot is the stack
  const active = threads.find((t) => t.id === activeId);
  if (active && !shown.includes(active)) shown = [...shown.slice(0, -1), active];
  return { shown, hidden: threads.filter((t) => !shown.includes(t)) };
}

export function ThreadRack() {
  const threads = useSession((s) => s.threads);
  const active = useSession((s) => s.thread);
  const activeId = active?.id ?? null;
  const openIds = useSession((s) => s.openThreadIds);
  const pickerOpen = useUi((s) => s.picker !== null);
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const tray = useTray(root, !!menu, pickerOpen);
  useRethreadGlint(activeId, root);

  const { shown, hidden } = splitThreads(threads, activeId, tuning.threadSlots);
  const full = threads.length >= tuning.maxThreads;

  const item = (t: Thread) => {
    const i = threads.indexOf(t);
    const mat = threadMaterials[t.material].label;
    const line = openIds.includes(t.id);
    const on = t.id === activeId;
    const tip = `${t.name} · ${mat}, ${t.strands} ${t.strands === 1 ? 'strand' : 'strands'}${line ? ' · line in progress' : ''}${i < 9 ? ` · ${i + 1}` : ''}${on ? ' · click to edit' : ''}`;
    const openMenu = (el: HTMLElement) =>
      setMenu(menu?.id === t.id ? null : { id: t.id, rect: el.getBoundingClientRect() });
    return (
      <div key={t.id} className="item" data-thread={t.id}>
        <button
          className="hoop-tool spool"
          aria-pressed={on}
          aria-haspopup={on ? 'dialog' : undefined}
          aria-label={`${t.name}${i < 9 ? ` (${i + 1})` : ''}`}
          aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
          data-tip={tip}
          onClick={() => (on ? useUi.getState().openPicker({ threadId: t.id }) : session.pickThread(t.id))}
          onContextMenu={(e) => {
            e.preventDefault();
            openMenu(e.currentTarget);
          }}
        >
          <Skein thread={t} />
          {i < 9 && <span className="badge">{i + 1}</span>}
          {line && <span className="open" aria-hidden />}
        </button>
        <button
          className="more"
          aria-label={`More for ${t.name}`}
          aria-haspopup="menu"
          aria-expanded={menu?.id === t.id}
          onClick={(e) => openMenu(e.currentTarget.parentElement!)}
        >
          <span aria-hidden>⋯</span>
        </button>
      </div>
    );
  };

  return (
    <div className="hoop-threads" role="group" aria-label="Threads" ref={root} onKeyDown={tray.onKeyDown}>
      {shown.map(item)}
      {hidden.length > 0 && (
        <button
          className="hoop-tool stack"
          aria-label={`All threads (${hidden.length} more)`}
          aria-expanded={tray.open}
          aria-controls="hoop-thread-tray"
          {...tray.handlers}
          onClick={tray.toggle}
        >
          <span className="fan" aria-hidden>
            {hidden.slice(0, 3).map((t, i) => (
              <span key={t.id} style={{ '--i': i } as CSSProperties}>
                <Skein thread={t} />
              </span>
            ))}
          </span>
          <span className="count" aria-hidden>
            +{hidden.length}
          </span>
        </button>
      )}
      {hidden.length > 0 && tray.open && (
        <div
          id="hoop-thread-tray"
          className="hoop-thread-tray"
          role="group"
          aria-label="All threads"
          {...tray.handlers}
        >
          {threads.map(item)}
        </div>
      )}
      <button
        className="hoop-tool add"
        aria-label="Add a thread"
        data-tip={full ? `Up to ${tuning.maxThreads} threads in one piece` : 'Add a thread'}
        aria-disabled={full || undefined}
        onClick={() => {
          if (full) return;
          const t = nextThread(threads, active);
          session.addThread(t);
          useUi.getState().openPicker({ threadId: t.id });
        }}
      >
        <span aria-hidden>+</span>
      </button>
      {menu && (
        <ThreadMenu
          thread={threads.find((t) => t.id === menu.id)}
          only={threads.length === 1}
          anchor={menu.rect}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/**
 * The elevated tray: open while the mouse is over the stack or the tray, while a keyboard user is
 * in it, after a click or tap on the stack (until a click elsewhere), and while a thread's menu is
 * open. The thread picker takes its place.
 */
function useTray(root: RefObject<HTMLDivElement | null>, held: boolean, pickerOpen: boolean) {
  const [hover, setHover] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [pinned, setPinned] = useState(false);
  const timer = useRef(0);
  const quiet = useRef(false); // focus handed back to the stack by Escape doesn't reopen the tray
  const open = (hover || keyboard || pinned || held) && !pickerOpen;

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!t.closest?.('.hoop-thread-tray, .hoop-threads .stack, [data-modal]')) setPinned(false);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [pinned]);
  useEffect(() => {
    if (pickerOpen) setPinned(false);
  }, [pickerOpen]);

  return {
    open,
    toggle: () => setPinned((p) => !p),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== 'Escape' || !open) return;
      setPinned(false);
      setKeyboard(false);
      setHover(false);
      quiet.current = true;
      root.current?.querySelector<HTMLElement>('.stack')?.focus();
      quiet.current = false;
    },
    handlers: {
      onPointerEnter: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch') return;
        clearTimeout(timer.current);
        setHover(true);
      },
      onPointerLeave: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch') return;
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setHover(false), tuning.trayCloseDelayMs);
      },
      onFocus: (e: React.FocusEvent) => {
        if (!quiet.current && (e.target as HTMLElement).matches(':focus-visible')) setKeyboard(true);
      },
      onBlur: (e: React.FocusEvent) => {
        const next = e.relatedTarget as Element | null;
        if (!next?.closest?.('.hoop-thread-tray, .hoop-threads .stack')) setKeyboard(false);
      },
    },
  };
}

/** The skein that goes on the needle glints (never blocks the next click). */
function useRethreadGlint(activeId: string | null, root: RefObject<HTMLDivElement | null>) {
  const prev = useRef(activeId);
  const reduce = useHoop((s) => s.reducedMotion);
  useEffect(() => {
    if (prev.current === activeId) return;
    const first = prev.current === null;
    prev.current = activeId;
    if (first || !activeId) return;
    const system = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce === 'on' || (reduce === 'system' && system)) return;
    root.current?.querySelectorAll<HTMLElement>(`[data-thread="${activeId}"] .hoop-skein`).forEach((el) =>
      el.animate?.(
        [
          { transform: 'scale(1)', filter: 'brightness(1)' },
          { transform: 'scale(1.12)', filter: 'brightness(1.35)', offset: 0.35 },
          { transform: 'scale(1)', filter: 'brightness(1)' },
        ],
        { duration: tuning.rethreadMs, easing: 'cubic-bezier(.2,.8,.2,1)' },
      ),
    );
  }, [activeId, root, reduce]);
}

function ThreadMenu({
  thread,
  only,
  anchor,
  onClose,
}: {
  thread: Thread | undefined;
  only: boolean;
  anchor: DOMRect;
  onClose: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(thread?.name ?? '');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    // Next tick, so the click that opened the menu doesn't close it.
    const id = setTimeout(() => window.addEventListener('pointerdown', away));
    box.current?.querySelector<HTMLElement>('button, input')?.focus();
    return () => {
      clearTimeout(id);
      window.removeEventListener('pointerdown', away);
    };
  }, [onClose, renaming]);

  if (!thread) return null;

  const remove = async () => {
    onClose();
    const n = session.stitchCountFor(thread.id);
    if (n > 0) {
      const ok = await askConfirm({
        title: `Remove ${thread.name}?`,
        body: `This will unpick ${n} ${n === 1 ? 'stitch' : 'stitches'} made with it. You can undo this.`,
        confirm: 'Remove and unpick',
        danger: true,
      });
      if (!ok) return;
    }
    session.removeThread(thread.id);
    useUi.getState().showToast(`Removed ${thread.name}`);
  };
  const saveName = () => {
    const v = name.trim();
    if (v && v !== thread.name) session.updateThread(thread.id, { name: v });
    onClose();
  };

  // Above the skein (the toolbar sits at the bottom), kept on screen.
  const style: CSSProperties = {
    left: Math.max(8, Math.min(anchor.left, window.innerWidth - 220)),
    bottom: window.innerHeight - anchor.top + 10,
  };
  return createPortal(
    <div
      ref={box}
      className="hoop-menu"
      role={renaming ? 'dialog' : 'menu'}
      aria-label={renaming ? `Rename ${thread.name}` : `${thread.name} options`}
      data-modal
      style={style}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
        if (!renaming && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          const items = [
            ...(box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
          ];
          const i = items.indexOf(document.activeElement as HTMLButtonElement);
          items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
          e.preventDefault();
        }
      }}
    >
      {renaming ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveName();
          }}
        >
          <input
            aria-label="Thread name"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="primary">
            Save
          </button>
        </form>
      ) : (
        <>
          <button
            role="menuitem"
            onClick={() => {
              onClose();
              useUi.getState().openPicker({ threadId: thread.id });
            }}
          >
            Edit thread…
          </button>
          <button role="menuitem" onClick={() => setRenaming(true)}>
            Rename…
          </button>
          <button
            role="menuitem"
            className="danger"
            disabled={only}
            title={only ? 'Keep at least one thread' : undefined}
            onClick={() => void remove()}
          >
            Remove
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
