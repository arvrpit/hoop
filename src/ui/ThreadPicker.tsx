// The thread editor (spec 8.2, as changed 2026-12-01). Clicking the thread on the needle opens it.
// One Figma-style colour picker (a saturation × brightness square and a hue slider, with hex and
// R/G/B you can type into or copy), material, strands and a live preview. There is no Save or
// Cancel: every change shows at once, on the stitches and in the toolbar, and is kept when the
// editor closes (click outside, Esc or ×) as one undo step.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { isMac } from '../interaction/projection';
import {
  hexToRgb255,
  hslToRgb255,
  hsvToRgb255,
  rgb255ToHex,
  rgb255ToHsl,
  rgb255ToHsv,
  type HSV,
  type RGB255,
} from '../model/color';
import { colorName, uniqueName } from '../model/threadColors';
import type { Thread, ThreadMaterial } from '../model/types';
import { session, useSession } from '../state/session';
import { useUi } from '../state/ui';
import { threadMaterials } from '../tuning';
import { CheckIcon, CopyIcon } from './icons';
import { ThreadPreview } from './ThreadPreview';

const materials: ThreadMaterial[] = ['floss', 'perle', 'silk', 'wool'];
const channels = ['Red', 'Green', 'Blue'] as const;

interface Draft {
  hsv: HSV;
  material: ThreadMaterial;
  strands: number;
  name: string;
  nameTouched: boolean; // typed by hand: stop renaming it after the colour
}

export function ThreadPicker() {
  const id = useUi((s) => s.picker?.threadId);
  const editing = useSession((s) => s.threads.find((t) => t.id === id));
  if (!editing) return null;
  return <Picker key={editing.id} editing={editing} />;
}

function Picker({ editing }: { editing: Thread }) {
  const id = editing.id;
  const others = useMemo(
    () => session.engine.piece.threads.filter((t) => t.id !== id).map((t) => t.name),
    [id],
  );
  const [d, setD] = useState<Draft>(() => {
    const rgb = hslToRgb255(editing.color);
    return {
      hsv: rgb255ToHsv(rgb),
      material: editing.material,
      strands: editing.strands,
      name: editing.name,
      // A name that came from its colour keeps following the colour.
      nameTouched: !editing.name.startsWith(colorName(rgb)),
    };
  });
  const [hexText, setHexText] = useState<string | null>(null); // only while typing in the hex box
  const dialog = useRef<HTMLDivElement>(null);
  const close = () => useUi.getState().closePicker();

  const rgb = hsvToRgb255(d.hsv);
  const hex = rgb255ToHex(rgb);
  const thread: Thread = useMemo(() => {
    const c = hsvToRgb255(d.hsv);
    return {
      id,
      name: d.name.trim() || uniqueName(colorName(c), others),
      color: rgb255ToHsl(c),
      material: d.material,
      strands: d.strands,
    };
  }, [d, id, others]);

  // Live: the stitches in the hoop and the toolbar skein show the edit as you make it.
  useEffect(() => {
    session.previewThreads(session.engine.piece.threads.map((t) => (t.id === id ? thread : t)));
  }, [thread, id]);
  // Closing (however it happens) keeps the edit, as one undo step.
  const latest = useRef(thread);
  useEffect(() => {
    latest.current = thread;
  }, [thread]);
  useEffect(
    () => () => {
      const before = session.engine.piece.threads.find((t) => t.id === id);
      const after = latest.current;
      if (before && !sameThread(before, after)) {
        const { name, color, material, strands } = after;
        session.updateThread(id, { name, color, material, strands });
      }
      session.previewThreads(null);
    },
    [id],
  );

  useEffect(() => dialog.current?.focus(), []);

  /** A new colour: the name follows it unless it was typed by hand. */
  const recolour = (x: Draft, hsv: HSV): Draft => ({
    ...x,
    hsv,
    name: x.nameTouched ? x.name : uniqueName(colorName(hsvToRgb255(hsv)), others),
  });
  const setRgb = (c: RGB255) => setD((x) => recolour(x, rgb255ToHsv(c, x.hsv)));

  const count = session.stitchCountFor(id);
  return (
    <div
      className="hoop-picker-backdrop"
      data-modal
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={dialog}
        className="hoop-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hoop-picker-title"
        tabIndex={-1}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') close();
        }}
      >
        <header>
          <h2 id="hoop-picker-title">Edit thread</h2>
          <button
            type="button"
            className="icon"
            aria-label="Close"
            title="Close (changes are kept)"
            onClick={close}
          >
            ×
          </button>
        </header>

        <div className="preview-row">
          <ThreadPreview thread={thread} />
          <label className="name">
            <span>Name</span>
            <input
              value={d.name}
              maxLength={40}
              onChange={(e) => setD((x) => ({ ...x, name: e.target.value, nameTouched: true }))}
            />
          </label>
        </div>

        <section aria-label="Colour">
          <SvSquare hsv={d.hsv} hex={hex} onChange={(s, v) => setD((x) => recolour(x, { ...x.hsv, s, v }))} />
          <input
            type="range"
            className="hue"
            min={0}
            max={360}
            value={Math.round(d.hsv.h)}
            aria-label="Hue"
            style={{ '--thumb': `hsl(${d.hsv.h} 100% 50%)` } as CSSProperties}
            onChange={(e) => {
              const h = Number(e.target.value);
              setD((x) => recolour(x, { ...x.hsv, h }));
            }}
          />
          <div className="values">
            <span aria-hidden>Hex</span>
            <input
              aria-label="Hex"
              value={hexText ?? hex}
              spellCheck={false}
              maxLength={7}
              onChange={(e) => {
                setHexText(e.target.value);
                const c = hexToRgb255(e.target.value);
                if (c) setRgb(c);
              }}
              onBlur={() => setHexText(null)}
              onKeyDown={(e) => e.key === 'Enter' && setHexText(null)}
            />
            <CopyButton text={hex} label="Copy hex" />
            <span aria-hidden>RGB</span>
            <div className="rgb">
              {channels.map((label, ch) => (
                <input
                  key={label}
                  type="number"
                  min={0}
                  max={255}
                  value={rgb[ch]}
                  aria-label={label}
                  onChange={(e) => {
                    const next = [...rgb] as RGB255;
                    next[ch] = Math.min(255, Math.max(0, Math.round(Number(e.target.value)) || 0));
                    setRgb(next);
                  }}
                />
              ))}
            </div>
            <CopyButton text={`rgb(${rgb.join(', ')})`} label="Copy RGB" />
          </div>
        </section>

        <section aria-labelledby="hoop-picker-material">
          <h3 id="hoop-picker-material">Material</h3>
          <div className="seg" role="radiogroup" aria-labelledby="hoop-picker-material">
            {materials.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={d.material === m}
                onClick={() => setD((x) => ({ ...x, material: m }))}
              >
                {threadMaterials[m].label}
              </button>
            ))}
          </div>
        </section>

        <section className="strands">
          <h3 id="hoop-picker-strands">Strands</h3>
          <input
            type="range"
            min={1}
            max={6}
            step={1}
            value={d.strands}
            aria-labelledby="hoop-picker-strands"
            onChange={(e) => setD((x) => ({ ...x, strands: Number(e.target.value) }))}
          />
          <output>{d.strands}</output>
        </section>

        <p className="note">
          Changes save as you go
          {count > 0 &&
            ` and recolour the ${count} ${count === 1 ? 'stitch' : 'stitches'} made with it`}.{' '}
          {isMac() ? '⌘Z' : 'Ctrl+Z'} undoes them.
        </p>
      </div>
    </div>
  );
}

/** Saturation (left → right) × brightness (bottom → top) for the current hue. Drag, or use the arrow keys. */
function SvSquare({
  hsv,
  hex,
  onChange,
}: {
  hsv: HSV;
  hex: string;
  onChange: (s: number, v: number) => void;
}) {
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onChange(
      clamp100(((e.clientX - r.left) / r.width) * 100),
      clamp100((1 - (e.clientY - r.top) / r.height) * 100),
    );
  };
  const s = Math.round(hsv.s);
  const v = Math.round(hsv.v);
  return (
    <div
      className="sv"
      role="slider"
      tabIndex={0}
      aria-label="Saturation and brightness"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={s}
      aria-valuetext={`Saturation ${s}%, brightness ${v}%`}
      style={{ '--hue': `hsl(${hsv.h} 100% 50%)` } as CSSProperties}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        at(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && at(e)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 1;
        const move = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, step],
          ArrowDown: [0, -step],
        }[e.key];
        if (!move) return;
        e.preventDefault();
        onChange(clamp100(hsv.s + move[0]!), clamp100(hsv.v + move[1]!));
      }}
    >
      <span className="knob" style={{ left: `${hsv.s}%`, top: `${100 - hsv.v}%`, background: hex }} />
    </div>
  );
}

/** Copies to the clipboard; the icon turns into a tick for a moment. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1200);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className="copy"
      aria-label={label}
      title={done ? 'Copied' : label}
      onClick={() =>
        void copyText(text).then(
          () => setDone(true),
          () => {}, // nothing to copy with: the fields can still be selected by hand
        )
      }
    >
      {done ? <CheckIcon /> : <CopyIcon />}
      <span className="sr-only" role="status">
        {done ? `Copied ${text}` : ''}
      </span>
    </button>
  );
}

/** The async clipboard, or the old copy command where it's blocked (an embedded page, plain http). */
async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const back = document.activeElement as HTMLElement | null; // so Esc still closes the editor after
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    back?.focus();
    if (!ok) throw new Error('copy failed');
  }
}

function sameThread(a: Thread, b: Thread): boolean {
  return (
    a.name === b.name &&
    rgb255ToHex(hslToRgb255(a.color)) === rgb255ToHex(hslToRgb255(b.color)) &&
    a.material === b.material &&
    a.strands === b.strands
  );
}

const clamp100 = (x: number) => Math.min(100, Math.max(0, x));
