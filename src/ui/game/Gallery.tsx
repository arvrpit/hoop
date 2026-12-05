// The game's start screen: the pieces you can stitch (with your saved progress and best result),
// and a short intro to each before you start or carry on.
import { useEffect, useRef, useState } from 'react';
import { hslToHex } from '../../model/color';
import { stitchName } from '../../model/coach';
import type { Pattern } from '../../model/pattern';
import { patterns } from '../../model/patterns';
import { startOver, startPattern } from '../../state/game';
import { useProgress, type Progress } from '../../state/progress';
import { pieceImage, teaches } from './pieces';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const done = (x: number) => (x < 0.005 ? 'just started' : `${pct(x)} done`);
const fmt = (x: number) => String(Math.round(x * 10) / 10);
const levels = ['Beginner', 'Getting comfortable', 'A little stretch'];

export function Gallery() {
  const [open, setOpen] = useState<Pattern | null>(null);
  const records = useProgress((s) => s.records);
  const unavailable = useProgress((s) => s.status === 'unavailable');
  return (
    <main className="hoop-gallery">
      <header>
        <h1>Choose a piece to stitch</h1>
        <p>Copy a finished piece on the hoop. Each one teaches when to use which stitch.</p>
        {unavailable && (
          <p className="note">Progress can't be saved in this browser, so a piece starts fresh each time.</p>
        )}
      </header>
      <ul>
        {Object.values(patterns).map((p) => (
          <li key={p.id}>
            <button className="card" onClick={() => setOpen(p)}>
              <img src={pieceImage(p.id)} alt="" />
              <span className="title">{p.title}</span>
              <span className="level" aria-label={`Difficulty ${p.difficulty} of 3`}>
                {'●'.repeat(p.difficulty)}
                <span aria-hidden>{'○'.repeat(3 - p.difficulty)}</span> {levels[p.difficulty - 1]}
              </span>
              <span className="teaches">
                {teaches(p)
                  .map((t) => cap(stitchName[t]))
                  .join(' · ')}
              </span>
              <Saved rec={records[p.id]} />
            </button>
          </li>
        ))}
      </ul>
      {open && <Intro p={open} rec={records[open.id]} onClose={() => setOpen(null)} />}
    </main>
  );
}

/** "Continue · 40% done" for a piece in progress; "Best: Nicely done · 23/30 ★" once finished. */
function Saved({ rec }: { rec: Progress | undefined }) {
  if (!rec?.piece && !rec?.best) return null;
  return (
    <span className="saved">
      {rec.piece && <span className="continue">Continue · {done(rec.progress)}</span>}
      {rec.best && (
        <span className="best">
          Best: {rec.best.verdict} · {fmt(rec.best.total)}/30
          {rec.best.perfectTechnique && <span aria-label=", perfect technique"> ★</span>}
        </span>
      )}
    </span>
  );
}

function Intro({ p, rec, onClose }: { p: Pattern; rec: Progress | undefined; onClose: () => void }) {
  const resume = !!rec?.piece;
  const start = useRef<HTMLButtonElement>(null);
  useEffect(() => start.current?.focus(), []);
  return (
    <div
      className="hoop-dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="hoop-intro"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hoop-intro-title"
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <img src={pieceImage(p.id)} alt={`The finished ${p.title.toLowerCase()}`} />
        <div className="body">
          <h2 id="hoop-intro-title">{p.title}</h2>
          <p>{p.blurb}</p>
          <h3>Steps</h3>
          <ol>
            {p.milestones.map((m) => (
              <li key={m.id}>
                <strong>{m.title}.</strong> {m.lesson}
              </li>
            ))}
          </ol>
          <h3>Your threads</h3>
          <ul className="kit">
            {p.threads.map((t) => (
              <li key={t.id}>
                <span style={{ background: hslToHex(t.color) }} aria-hidden />
                {t.name}, {t.strands} strands
              </li>
            ))}
          </ul>
          <div className="actions">
            <button className="ghost" onClick={onClose}>
              Cancel
            </button>
            {resume && (
              <button
                className="ghost"
                onClick={() => void startOver(p.id).then((ok) => ok && startPattern(p.id))}
              >
                Start over
              </button>
            )}
            <button ref={start} className="primary" onClick={() => startPattern(p.id, { resume })}>
              {resume ? `Continue · ${done(rec!.progress)}` : 'Start stitching'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
