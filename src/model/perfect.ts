// The perfect stitching of a pattern, made by clicking through the real stitch engine the way a
// careful stitcher would (as the M1 demo piece is). It gives the finished-piece picture, the
// "show me" ghost and the coach's yardstick, and always matches what a player can actually make.
import { coach as c, threadMaterials } from '../tuning';
import { holeSpacing, snapToLattice } from './holes';
import { chord, dist, pointAlong, polylineLength, resample, type Pattern, type Region } from './pattern';
import { createPiece } from './piece';
import { StitchEngine } from './stitchEngine';
import type { Piece, Vec2 } from './types';

/** A blank piece for a pattern: its fabric, colour, hoop and thread kit (first thread on the needle). */
export function patternPiece(p: Pattern): Piece {
  return createPiece({
    id: `pattern-${p.id}`,
    now: '2026-12-05T00:00:00.000Z',
    fabric: p.fabric,
    fabricColor: p.fabricColor,
    hoopDiameterMm: p.hoopDiameterMm,
    threads: p.threads,
  });
}

/** Stitch every region with its best stitch, in milestone order. Throws if the engine refuses a click (bad pattern data). */
export function buildPerfectPiece(p: Pattern): Piece {
  const engine = new StitchEngine(patternPiece(p));
  for (const m of p.milestones)
    for (const id of m.regionIds) {
      const r = p.regions.find((x) => x.id === id)!;
      engine.pickThread(r.threadId);
      engine.setStitchType(r.best);
      for (const pt of perfectClicks(p, r)) {
        const { status } = engine.click(pt);
        if (status === 'invalid' || status === 'refused' || status === 'crowded' || status === 'no-thread')
          throw new Error(
            `Perfect stitching of ${p.id}/${r.id}: click at ${pt.x.toFixed(2)},${pt.y.toFixed(2)} ${status}`,
          );
      }
      engine.tieOff();
    }
  return structuredClone(engine.piece) as Piece;
}

/** Where a careful stitcher puts the needle for a region, in order. */
export function perfectClicks(p: Pattern, r: Region): Vec2[] {
  const how = `${r.kind}:${r.best}`;
  if (how === 'line:back') return resample(r.points, c.perfectBackMm);
  if (how === 'dots:knot') return r.points;
  if (how === 'line:running') {
    const out: Vec2[] = [];
    const len = polylineLength(r.points);
    for (let s = 0; s + c.perfectRunOnMm <= len + 0.01; s += c.perfectRunOnMm + c.perfectRunOffMm)
      out.push(pointAlong(r.points, s), pointAlong(r.points, Math.min(len, s + c.perfectRunOnMm)));
    return out;
  }
  if (how === 'fill:satin') {
    // Parallel stitches side by side, one thread's width apart (rounded to whole holes), each
    // running edge to edge across the shape: up at one edge, down at the other, back underneath.
    const thread = p.threads.find((t) => t.id === r.threadId)!;
    const width = threadMaterials[thread.material].widthPerStrandMm * thread.strands;
    const hole = holeSpacing(p.fabric);
    const step = Math.max(1, Math.round(width / hole)) * hole;
    const a = ((r.satinAngleDeg ?? 0) * Math.PI) / 180;
    const d = { x: Math.cos(a), y: Math.sin(a) }; // along the stitches
    const n = { x: -d.y, y: d.x }; // across them
    const across = r.points.map((q) => q.x * n.x + q.y * n.y);
    const lo = Math.min(...across);
    const hi = Math.max(...across);
    const out: Vec2[] = [];
    for (let o = lo + step / 2; o < hi; o += step) {
      const ch = chord(r.points, { x: n.x * o, y: n.y * o }, d);
      if (!ch) continue;
      // Snap here, so a stitch whose two ends would share a hole (at a pointed tip) is skipped
      // rather than throwing the up/down order out; stitches as short as one hole still fill the tips.
      const [a1, b1] = [snapToLattice(ch[0], p.fabric), snapToLattice(ch[1], p.fabric)];
      const [pa, pb] = [out[out.length - 2], out[out.length - 1]];
      const same = pa && pb && dist(pa, a1) < 1e-6 && dist(pb, b1) < 1e-6;
      if (dist(a1, b1) > hole / 2 && !same) out.push(a1, b1);
    }
    return out;
  }
  throw new Error(`No perfect stitching for ${how} (${p.id}/${r.id})`);
}
