// Dev view of the learning game's coach (G1): what it thinks of the piece in the hoop, live.
// Shown only for ?pattern= pieces; the real game screens come in G2/G3.
import { patterns } from '../model/patterns';
import { useSession } from '../state/session';
import { useHoop } from '../state/store';
import { coachReport } from './coachReport';

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function CoachPanel() {
  const patternId = useHoop((s) => s.patternId);
  // Re-read whenever the piece changes (these subscriptions re-render the panel).
  useSession((s) => s.punctures);
  useSession((s) => s.threads);
  useHoop((s) => s.source);
  const r = coachReport();
  const p = patterns[patternId];
  if (!r || !p) return null;
  const label = (id: string | null) => p.regions.find((x) => x.id === id)?.label ?? 'Whole piece';
  return (
    <div
      aria-label="Coach (dev)"
      style={{
        position: 'fixed',
        top: 64,
        right: 16,
        width: 280,
        maxHeight: 'calc(100vh - 160px)',
        overflowY: 'auto',
        padding: '10px 12px',
        borderRadius: 10,
        background: 'rgba(20, 14, 10, 0.82)',
        color: '#efe6da',
        font: '12px/1.45 ui-sans-serif, system-ui, sans-serif',
        zIndex: 15,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
        <span>{p.title}</span>
        <span>{pct(r.progress)} done</span>
      </div>
      <div style={{ height: 4, margin: '6px 0 8px', background: 'rgba(255,255,255,0.15)', borderRadius: 2 }}>
        <div style={{ width: pct(r.progress), height: '100%', background: '#e0a42a', borderRadius: 2 }} />
      </div>
      {p.milestones.map((m, i) => {
        const mr = r.milestones[i]!;
        return (
          <div
            key={m.id}
            style={{ display: 'flex', justifyContent: 'space-between', opacity: mr.done ? 1 : 0.75 }}
          >
            <span>
              {mr.done ? '✓' : '○'} {m.title}
            </span>
            <span>{pct(mr.progress)}</span>
          </div>
        );
      })}
      <div style={{ margin: '8px 0', display: 'grid', gridTemplateColumns: '1fr auto', gap: '0 8px' }}>
        <span>Accuracy</span>
        <span>{pct(r.accuracy)}</span>
        <span>Technique</span>
        <span>{pct(r.technique)}</span>
        <span>Neatness</span>
        <span>{pct(r.neatness)}</span>
        <strong>{r.verdict}</strong>
        <strong>{pct(r.score)}</strong>
      </div>
      {r.perfectTechnique && <div>★ Perfect technique</div>}
      {r.issues.map((i, k) => (
        <p key={k} style={{ margin: '6px 0 0', color: '#f3d9a8' }}>
          <strong>{label(i.regionId)}:</strong> {i.message}
        </p>
      ))}
    </div>
  );
}
