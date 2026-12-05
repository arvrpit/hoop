// The game while stitching (SPEC §14, 2026-12-05): a quiet progress bar (one segment per step),
// the current step's Accuracy, Technique and Neatness out of 10, "Get feedback" for the detail
// behind those numbers, "Undo to last mistake" when a score is low, and Finish. Nothing pops up
// on its own: feedback is only ever shown when asked for, and the verdict only at the end.
import { useEffect, useMemo, useState } from 'react';
import { evaluate, type Metric, type Report, type StepScore } from '../../model/coach';
import type { Pattern } from '../../model/pattern';
import { buildPieceZip, downloadBytes } from '../../render/export/pieceZip';
import { patterns } from '../../model/patterns';
import { finishPiece, leavePattern, startPattern, useGame } from '../../state/game';
import { session, useSession } from '../../state/session';
import { useHoop } from '../../state/store';
import { coach } from '../../tuning';
import { pieceImage } from './pieces';

const metrics: { id: Metric; label: string }[] = [
  { id: 'accuracy', label: 'Accuracy' },
  { id: 'technique', label: 'Technique' },
  { id: 'neatness', label: 'Neatness' },
];
const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const LOW = 7; // below this, offer to undo back to the last mistake

/** The coach's report on the piece in the hoop, recomputed when the stitching or threads change. */
function useReport(): { p: Pattern; r: Report } | null {
  const source = useHoop((s) => s.source);
  const id = useHoop((s) => s.patternId);
  const punctures = useSession((s) => s.punctures);
  const threads = useSession((s) => s.threads);
  return useMemo(() => {
    const p = patterns[id];
    if (!p || (source !== 'pattern' && source !== 'perfect')) return null;
    return { p, r: evaluate(p, session.engine.piece) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- punctures and threads stand for "the piece changed"
  }, [source, id, punctures, threads]);
}

/** The step being worked on: the first one not done yet (or the last). */
const currentStep = (r: Report) => r.steps.find((s) => !s.done) ?? r.steps[r.steps.length - 1]!;

export function GameHud() {
  const data = useReport();
  const feedbackOpen = useGame((s) => s.feedbackOpen);
  const verdictOpen = useGame((s) => s.verdictOpen);
  if (!data) return null;
  const { p, r } = data;
  const cur = currentStep(r);
  const i = r.steps.indexOf(cur);
  const last = r.mistakes[r.mistakes.length - 1];
  const low = cur.scored && (cur.accuracy < LOW || cur.technique < LOW);
  const back = last
    ? session.engine.stitches.filter((s) => s.side === 'front' && s.order >= last.seq).length +
      session.engine.knots.filter((k) => k.order >= last.seq).length
    : 0;

  return (
    <>
      <section className="hoop-game" aria-label="Your progress">
        <div className="head">
          <strong>{p.title}</strong>
          <span>
            Step {i + 1} of {r.steps.length} · {p.milestones[i]!.title}
          </span>
        </div>
        <div
          className="bar"
          role="progressbar"
          aria-label="Progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(r.progress * 100)}
        >
          {r.steps.map((s, k) => (
            <span key={s.id} data-done={s.done || undefined} title={p.milestones[k]!.title}>
              <span style={{ width: `${s.progress * 100}%` }} />
            </span>
          ))}
        </div>
        <div className="row">
          <dl className="scores" aria-label={`Step ${i + 1} scores`}>
            {metrics.map((m) => (
              <div
                key={m.id}
                title={cur.scored ? undefined : `Scores show after ${coach.minStitches} stitches`}
              >
                <dt>{m.label}</dt>
                <dd>{cur.scored ? `${fmt(cur[m.id])}/10` : '—'}</dd>
              </div>
            ))}
          </dl>
          <div className="actions">
            {low && last && (
              <button className="ghost" onClick={() => session.undoTo(last.seq)}>
                Undo to last mistake
                <small>
                  {back} {back === 1 ? 'stitch' : 'stitches'} back
                </small>
              </button>
            )}
            <button
              className="ghost"
              aria-expanded={feedbackOpen}
              aria-describedby="hoop-feedback-help"
              onClick={() => useGame.getState().set({ feedbackOpen: !feedbackOpen, feedbackStep: null })}
            >
              Get feedback
              <small id="hoop-feedback-help">Get to know how you are doing so far</small>
            </button>
            <button
              className="primary"
              data-ready={r.progress >= 0.999 || undefined}
              disabled={!session.hasStitches()}
              onClick={() => void finishPiece(r.progress)}
            >
              Finish
            </button>
          </div>
        </div>
      </section>
      {feedbackOpen && <FeedbackCard p={p} r={r} current={cur} />}
      {verdictOpen && <Verdict p={p} r={r} />}
    </>
  );
}

/** What is good and what could be better, line by line under the score each one counts toward. */
function FeedbackCard({ p, r, current }: { p: Pattern; r: Report; current: StepScore }) {
  const chosen = useGame((s) => s.feedbackStep);
  const close = () => useGame.getState().set({ feedbackOpen: false });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const started = r.steps.filter((s) => s.stitches > 0 || s === current);
  const s = r.steps.find((x) => x.id === chosen) ?? current;
  const title = p.milestones.find((m) => m.id === s.id)!.title;
  return (
    <section className="hoop-feedback" role="dialog" aria-label="Feedback">
      <header>
        <h2>How you are doing so far</h2>
        <button className="x" aria-label="Close feedback" onClick={close}>
          ×
        </button>
      </header>
      {started.length > 1 && (
        <div className="tabs" role="tablist" aria-label="Steps">
          {started.map((x) => {
            const k = r.steps.indexOf(x);
            return (
              <button
                key={x.id}
                role="tab"
                aria-selected={x === s}
                onClick={() => useGame.getState().set({ feedbackStep: x.id })}
              >
                Step {k + 1}
              </button>
            );
          })}
        </div>
      )}
      <p className="step">
        {title}
        {!s.scored && ` · scores show after ${coach.minStitches} stitches (${s.stitches} so far)`}
      </p>
      {s.stitches === 0 ? (
        <p className="empty">Nothing stitched in this step yet.</p>
      ) : (
        metrics.map((m) => (
          <section key={m.id}>
            <h3>
              {m.label}
              <span>{s.scored ? `${fmt(s[m.id])}/10` : '—'}</span>
            </h3>
            <ul>
              {s.lines
                .filter((l) => l.metric === m.id)
                .map((l, k) => (
                  <li key={k} data-good={l.good || undefined}>
                    <span aria-hidden>{l.good ? '✓' : '–'}</span>
                    {l.text}
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}

/** The end: the verdict, the total out of 30, and every step's scores. */
function Verdict({ p, r }: { p: Pattern; r: Report }) {
  return (
    <div className="hoop-dialog-backdrop">
      <div className="hoop-verdict" role="dialog" aria-modal="true" aria-labelledby="hoop-verdict-title">
        <img src={pieceImage(p.id)} alt={`The finished ${p.title.toLowerCase()}`} />
        <div className="body">
          <p className="kicker">{p.title}</p>
          <h2 id="hoop-verdict-title">{r.verdict}</h2>
          <p className="total">
            <strong>{fmt(Math.round(r.total * 10) / 10)}</strong> out of 30
          </p>
          {r.perfectTechnique && <p className="badge">★ Perfect technique: every part in its best stitch</p>}
          <table>
            <thead>
              <tr>
                <th scope="col">Step</th>
                <th scope="col">Done</th>
                {metrics.map((m) => (
                  <th key={m.id} scope="col">
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.steps.map((s, k) => (
                <tr key={s.id}>
                  <th scope="row">{p.milestones[k]!.title}</th>
                  <td>{Math.round(s.progress * 100)}%</td>
                  {metrics.map((m) => (
                    <td key={m.id}>{fmt(s[m.id])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <Download p={p} r={r} />
          <div className="actions">
            <button className="ghost" onClick={() => void leavePattern()}>
              Choose another piece
            </button>
            <button className="primary" onClick={() => startPattern(p.id)} autoFocus>
              Try again
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The reward: the finished piece as a 3D model and pictures to keep (render/export/pieceZip.ts). */
function Download({ p, r }: { p: Pattern; r: Report }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  // The review page's host refuses downloads a page starts.
  const review = import.meta.env.VITE_REVIEW === '1';
  const go = async () => {
    setState('busy');
    try {
      const zip = await buildPieceZip({
        title: p.title,
        sizeMm: p.hoopDiameterMm,
        verdict: r.verdict,
        total: r.total,
        perfectTechnique: r.perfectTechnique,
      });
      downloadBytes(zip, `hoop-${p.id}.zip`, 'application/zip');
      setState('idle');
    } catch {
      setState('failed');
    }
  };
  return (
    <div className="download">
      <button className="ghost" disabled={review || state === 'busy'} onClick={() => void go()}>
        {state === 'busy' ? 'Preparing your piece…' : 'Download 3D piece (.zip)'}
        <small>
          {review
            ? 'Downloading works in the app, not on this review page.'
            : state === 'failed'
              ? "Couldn't make the file. Try again."
              : 'A 3D model (GLB and USDZ) and pictures, at true size'}
        </small>
      </button>
    </div>
  );
}
