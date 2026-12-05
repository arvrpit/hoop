// The coach (learning game, SPEC §14 2026-12-05): measures a piece against its pattern. Pure and
// deterministic: the same stitching always gets the same scores and the same words.
// Every stitch is matched to the part of the pattern it works on and tagged with its mistakes.
// Each step (milestone) gets three scores out of 10, and every point lost is explained by one
// feedback line, so a player can map what they read back to the numbers:
//   Accuracy  = in-place stitches ÷ all stitches, as 0–10, −1 per part in the wrong colour,
//               −0.5 per satin part running the wrong way.
//   Technique = stitches with a stitch that suits their part ÷ all, as 0–10, −0.5 per part using
//               a stitch that is fine but not the best.
//   Neatness  = 10, −1 per kind of problem per part (uneven, too long, long satin, crooked satin,
//               crowded knots).
// Scores never go below 0. Nothing is ever refused.
import { coach as c, threadMaterials } from '../tuning';
import { colourDistance } from './color';
import { distToSegment } from './eyedropper';
import {
  bounds,
  dist,
  distToPolygon,
  distToPolyline,
  pointInPolygon,
  polygonArea,
  polylineLength,
  resample,
  type Pattern,
  type Region,
  type RegionKind,
} from './pattern';
import { deriveAll } from './stitchEngine';
import type { Knot, Piece, Stitch, StitchType, Vec2 } from './types';

export type Metric = 'accuracy' | 'technique' | 'neatness';
export type MistakeCode =
  'off-guide' | 'wrong-colour' | 'wrong-stitch' | 'long-stitch' | 'long-satin' | 'crowded-knot';

/** A stitch (or knot) with something wrong with it. `seq` is the puncture that made it (for undo). */
export interface Mistake {
  seq: number;
  stepId: string;
  regionId: string;
  codes: MistakeCode[];
}

export interface FeedbackLine {
  metric: Metric;
  good: boolean;
  text: string;
  points: number; // what it cost (0 or negative)
}

export interface StepScore {
  id: string;
  progress: number; // 0–1, how much of the step is stitched
  done: boolean;
  stitches: number; // stitches and knots made in this step
  scored: boolean; // enough stitches for the scores to mean something (tuning.coach.minStitches)
  accuracy: number; // out of 10
  technique: number;
  neatness: number;
  lines: FeedbackLine[];
}

export interface Report {
  progress: number; // 0–1, the whole piece
  steps: StepScore[];
  /** Out of 30: each step's three scores added, scaled by how much of it is stitched, averaged by size. */
  total: number;
  verdict: string;
  perfectTechnique: boolean; // every part stitched, all with its best stitch
  mistakes: Mistake[]; // oldest first
  regions: { id: string; coverage: number; used: StitchType | null; done: boolean }[];
}

export const stitchName: Record<StitchType, string> = {
  running: 'running stitch',
  back: 'back stitch',
  satin: 'satin stitch',
  knot: 'French knots',
};

/** Why `used` is a poor choice where `best` suits a part of this kind. */
function defaultNote(kind: RegionKind, used: StitchType, best: StitchType): string {
  const instead = stitchName[best];
  if (kind === 'line') {
    if (used === 'running')
      return `Running stitch leaves gaps, so the line looks dashed. ${cap(instead)} makes it solid.`;
    if (used === 'back')
      return `Back stitch makes a heavy, solid line. ${cap(instead)} gives the lighter look this line has.`;
    if (used === 'satin')
      return `Satin is for filling shapes; along a line it leaves long, loose stitches. Follow the line with ${instead}.`;
    return `French knots make dots, not lines. Follow the line with ${instead}.`;
  }
  if (kind === 'fill') {
    if (used === 'running')
      return `Running stitch leaves gaps, so the shape won't look filled. ${cap(instead)} covers it smoothly.`;
    if (used === 'back')
      return `Back stitch only outlines. Fill a small shape with ${instead}, side by side.`;
    if (used === 'knot')
      return `Knots give a shape texture, but this part is smooth in the original: use ${instead}.`;
    return `This shape is filled with ${instead} in the original.`;
  }
  return `These are dots: ${instead} make small raised dots.`;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const minus = (n: number) => (n > 0 ? `(−${n})` : '(too few to lose a point)');
const ofN = (k: number, n: number, one: string, many: string) =>
  `${k} of ${n} stitches ${k === 1 ? one : many}`;

const neatMessages = {
  uneven: 'stitch lengths vary a lot. Aim for even stitches, about 2–3 mm',
  'long-stitch':
    'some stitches are over 4.5 mm. Shorter stitches (2–3 mm) follow the line, especially round curves',
  'long-satin': `some satin stitches are over ${c.satinMaxMm} mm. Long satin sags and snags: keep to the sections`,
  'crooked-satin':
    "the satin stitches aren't parallel. Keep them side by side so the thread catches the light evenly",
  'crowded-knots': "some knots crowd each other. Give each knot its own hole so they don't pull through",
} as const;

interface Item {
  seq: number;
  type: StitchType;
  threadId: string;
  a: Vec2;
  b: Vec2;
  knot: boolean;
}

export function evaluate(p: Pattern, piece: Piece): Report {
  const { stitches, knots } = deriveAll(piece);
  const typeOf = new Map(piece.runs.map((r) => [r.id, r.stitchType]));
  const threads = new Map(piece.threads.map((t) => [t.id, t]));
  const kit = new Map(p.threads.map((t) => [t.id, t]));
  const front = stitches.filter((s) => s.side === 'front');
  // Running stitch's travel underneath still traces its line (dashed), so it counts toward covering a line.
  const tracing = stitches.filter((s) => s.side === 'front' || typeOf.get(s.runId) === 'running');
  const width = (threadId: string) => {
    const t = threads.get(threadId);
    return t ? threadMaterials[t.material].widthPerStrandMm * t.strands : 0.6;
  };
  const sameColour = (threadId: string, r: Region) => {
    const t = threads.get(threadId);
    const k = kit.get(r.threadId);
    return !!t && !!k && colourDistance(t.color, k.color) < c.sameColour;
  };
  const stepOf = new Map(p.milestones.flatMap((m) => m.regionIds.map((id) => [id, m.id] as const)));

  // Every stitch and knot, matched to a part, and checked.
  const items: Item[] = [
    ...front.map((s) => ({
      seq: s.order,
      type: typeOf.get(s.runId)!,
      threadId: s.threadId,
      a: s.a,
      b: s.b,
      knot: false,
    })),
    ...knots.map((k) => ({
      seq: k.order,
      type: 'knot' as const,
      threadId: k.threadId,
      a: k.pos,
      b: k.pos,
      knot: true,
    })),
  ].sort((x, y) => x.seq - y.seq);
  const placed = items.map((it) => {
    const near = regionFor(p.regions, it);
    const region = near ?? nearestRegion(p.regions, it);
    return { it, region, inPlace: !!near && inPlace(region, it) };
  });
  const knotsSoFar: Vec2[] = [];
  const mistakes: Mistake[] = [];
  const tagged = placed.map(({ it, region, inPlace: ok }) => {
    const codes: MistakeCode[] = [];
    if (!ok) codes.push('off-guide');
    if (!sameColour(it.threadId, region)) codes.push('wrong-colour');
    if (it.type !== region.best && !region.ok?.includes(it.type)) codes.push('wrong-stitch');
    const len = dist(it.a, it.b);
    if (region.kind === 'line' && (it.type === 'back' || it.type === 'running') && len > c.lineStitchMaxMm)
      codes.push('long-stitch');
    if (it.type === 'satin' && len > c.satinMaxMm) codes.push('long-satin');
    if (it.knot) {
      if (knotsSoFar.some((q) => dist(q, it.a) < c.knotGapMm)) codes.push('crowded-knot');
      knotsSoFar.push(it.a);
    }
    if (codes.length)
      mistakes.push({ seq: it.seq, stepId: stepOf.get(region.id)!, regionId: region.id, codes });
    return { it, region, inPlace: ok, codes };
  });

  const regions = p.regions.map((r) => {
    const mine = tagged.filter((t) => t.region === r);
    const counts = new Map<StitchType, number>();
    for (const t of mine) counts.set(t.it.type, (counts.get(t.it.type) ?? 0) + 1);
    let used: StitchType | null = null;
    for (const [type, n] of counts) if (!used || n > counts.get(used)!) used = type;
    const coverage = coverageOf(r, tracing, front, knots, width, sameColour);
    return { id: r.id, coverage, used, done: coverage >= c.doneCoverage };
  });
  const effort = new Map(p.regions.map((r) => [r.id, effortOf(r)]));
  const progressOf = (ids: string[]) => {
    let w = 0;
    let sum = 0;
    for (const id of ids) {
      const rr = regions.find((x) => x.id === id)!;
      sum += effort.get(id)! * Math.min(1, rr.coverage / c.doneCoverage);
      w += effort.get(id)!;
    }
    return w > 0 ? sum / w : 0;
  };

  const steps: StepScore[] = p.milestones.map((m) => {
    const parts = m.regionIds.map((id) => p.regions.find((r) => r.id === id)!);
    const mine = tagged.filter((t) => m.regionIds.includes(t.region.id));
    const n = mine.length;
    const lines: FeedbackLine[] = [];
    const add = (metric: Metric, good: boolean, text: string, points = 0) =>
      lines.push({ metric, good, text, points });
    const label = (r: Region) => r.label;

    // Accuracy
    let accuracy = 0;
    if (n) {
      const off = mine.filter((t) => !t.inPlace);
      accuracy = Math.round((10 * (n - off.length)) / n);
      if (!off.length) add('accuracy', true, `All ${n} stitches follow the guide.`);
      else {
        const where = mostCommon(off.map((t) => t.region));
        add(
          'accuracy',
          false,
          `${ofN(off.length, n, 'is', 'are')} off the guide, ${off.length === 1 ? 'on' : 'most on'} the ${lower(label(where))} ${minus(10 - accuracy)}.`,
          accuracy - 10,
        );
      }
      for (const r of parts) {
        const wrong = mine.filter((t) => t.region === r && t.codes.includes('wrong-colour'));
        if (!wrong.length) continue;
        const used = threads.get(mostCommon(wrong.map((t) => t.it.threadId)))?.name ?? 'another thread';
        add(
          'accuracy',
          false,
          `${label(r)} is stitched in ${used}; the pattern uses ${kit.get(r.threadId)?.name} ${minus(c.points.wrongColour)}.`,
          -c.points.wrongColour,
        );
        accuracy -= c.points.wrongColour;
      }
      for (const r of parts) {
        if (r.kind !== 'fill' || r.satinAngleDeg === undefined) continue;
        const satin = mine.filter((t) => t.region === r && t.it.type === 'satin');
        if (satin.length < 3) continue;
        const off = Math.abs(
          medianAngleOff(
            satin.map((t) => t.it),
            r.satinAngleDeg,
          ),
        );
        if (off <= c.satinAngleOffDeg) continue;
        add(
          'accuracy',
          false,
          `${label(r)}: the satin runs about ${Math.round(off)}° off the pattern's direction ${minus(c.points.angleOff)}.`,
          -c.points.angleOff,
        );
        accuracy -= c.points.angleOff;
      }
    }

    // Technique
    let technique = 0;
    if (n) {
      const wrong = mine.filter((t) => t.codes.includes('wrong-stitch'));
      technique = Math.round((10 * (n - wrong.length)) / n);
      if (wrong.length)
        add(
          'technique',
          false,
          `${ofN(wrong.length, n, "uses a stitch that doesn't suit its part", "use a stitch that doesn't suit their part")} ${minus(10 - technique)}.`,
          technique - 10,
        );
      for (const r of parts) {
        const here = mine.filter((t) => t.region === r);
        if (!here.length) continue;
        const bad = here.filter((t) => t.codes.includes('wrong-stitch'));
        const okOnly = here.filter((t) => t.it.type !== r.best && !t.codes.includes('wrong-stitch'));
        if (bad.length) {
          const used = mostCommon(bad.map((t) => t.it.type));
          add(
            'technique',
            false,
            `${label(r)}: ${stitchName[used]}. ${r.notes?.[used] ?? defaultNote(r.kind, used, r.best)}`,
          );
        }
        if (okOnly.length) {
          const used = okOnly[0]!.it.type;
          add(
            'technique',
            false,
            `${label(r)}: ${stitchName[used]} works here, but ${stitchName[r.best]} is better ${minus(c.points.okStitch)}. ${r.notes?.[used] ?? ''}`.trim(),
            -c.points.okStitch,
          );
          technique -= c.points.okStitch;
        }
        if (!bad.length && !okOnly.length)
          add('technique', true, `${label(r)}: ${stitchName[r.best]}, the right stitch here.`);
      }
    }

    // Neatness
    let neatness = 0;
    if (n) {
      neatness = 10;
      for (const r of parts) {
        const here = mine.filter((t) => t.region === r).map((t) => t.it);
        const problems: (keyof typeof neatMessages)[] = [];
        const lineSt = here.filter((it) => it.type === 'back' || it.type === 'running');
        const lens = lineSt.map((it) => dist(it.a, it.b));
        if (r.kind === 'line' && lens.length >= 5 && cv(lens) > c.unevenCv) problems.push('uneven');
        if (r.kind === 'line' && lens.some((l) => l > c.lineStitchMaxMm)) problems.push('long-stitch');
        const satin = here.filter((it) => it.type === 'satin');
        if (satin.some((it) => dist(it.a, it.b) > c.satinMaxMm)) problems.push('long-satin');
        if (satin.length >= 3 && spreadDeg(satin) > c.satinSpreadDeg) problems.push('crooked-satin');
        if (mine.some((t) => t.region === r && t.codes.includes('crowded-knot')))
          problems.push('crowded-knots');
        for (const k of problems) {
          add(
            'neatness',
            false,
            `${label(r)}: ${neatMessages[k]} ${minus(c.points.neatIssue)}.`,
            -c.points.neatIssue,
          );
          neatness -= c.points.neatIssue;
        }
      }
      if (neatness === 10) add('neatness', true, 'Clean work: no problems found.');
    }

    const progress = progressOf(m.regionIds);
    return {
      id: m.id,
      progress,
      done: m.regionIds.every((id) => regions.find((x) => x.id === id)!.done),
      stitches: n,
      scored: n >= c.minStitches,
      accuracy: Math.max(0, accuracy),
      technique: Math.max(0, technique),
      neatness: Math.max(0, neatness),
      lines,
    };
  });

  let w = 0;
  let sum = 0;
  for (const s of steps) {
    const m = p.milestones.find((x) => x.id === s.id)!;
    const e = m.regionIds.reduce((a, id) => a + effort.get(id)!, 0);
    sum += e * (s.accuracy + s.technique + s.neatness) * s.progress;
    w += e;
  }
  const total = w > 0 ? sum / w : 0;
  return {
    progress: progressOf(p.regions.map((r) => r.id)),
    steps,
    total,
    verdict: c.verdicts.find((v) => total >= v.min)!.label,
    perfectTechnique: p.regions.every((r) => {
      const here = tagged.filter((t) => t.region === r);
      return here.length > 0 && here.every((t) => t.it.type === r.best);
    }),
    mistakes,
    regions,
  };
}

/** The part a stitch or knot works on (within reach), or null. Knots go to a marked dot first. */
function regionFor(regions: Region[], it: Item): Region | null {
  const mid = { x: (it.a.x + it.b.x) / 2, y: (it.a.y + it.b.y) / 2 };
  if (it.knot) {
    let best: Region | null = null;
    let bestD = c.dotAssignMm;
    for (const r of regions)
      if (r.kind === 'dots')
        for (const q of r.points)
          if (dist(mid, q) <= bestD) {
            bestD = dist(mid, q);
            best = r;
          }
    if (best) return best;
  }
  let best: Region | null = null;
  let bestD = Infinity;
  for (const r of regions) {
    let d: number;
    if (r.kind === 'line') {
      d = Math.max(
        distToPolyline(it.a, r.points),
        distToPolyline(it.b, r.points),
        distToPolyline(mid, r.points),
      );
      if (d > c.lineAssignMm) continue;
    } else if (r.kind === 'fill') {
      // Judged by its middle, so a long stitch across a shape still works on it; a middle right on
      // the edge means the stitch runs along the edge (an outline), not across the shape.
      const depth = pointInPolygon(mid, r.points) ? distToPolyline(mid, [...r.points, r.points[0]!]) : 0;
      d = depth > 0 ? Math.max(0, c.fillEdgeMm - depth) : c.fillEdgeMm + distToPolygon(mid, r.points);
      if (d > c.fillAssignMm + c.fillEdgeMm) continue;
    } else {
      d = Math.min(...r.points.map((q) => dist(mid, q)));
      if (d > c.dotAssignMm) continue;
    }
    if (it.type !== r.best && !r.ok?.includes(it.type)) d += c.misfitMm;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** For a stitch off every part: the part it is nearest to (its mistake is counted there). */
function nearestRegion(regions: Region[], it: Item): Region {
  const mid = { x: (it.a.x + it.b.x) / 2, y: (it.a.y + it.b.y) / 2 };
  const d = (r: Region) =>
    r.kind === 'line'
      ? distToPolyline(mid, r.points)
      : r.kind === 'fill'
        ? distToPolygon(mid, r.points)
        : Math.min(...r.points.map((q) => dist(mid, q)));
  return regions.reduce((a, b) => (d(b) < d(a) ? b : a));
}

function inPlace(r: Region, it: Item): boolean {
  if (r.kind === 'line')
    return Math.max(distToPolyline(it.a, r.points), distToPolyline(it.b, r.points)) <= c.placeLineMm;
  if (r.kind === 'fill')
    return Math.max(distToPolygon(it.a, r.points), distToPolygon(it.b, r.points)) <= c.placeFillMm;
  const mid = { x: (it.a.x + it.b.x) / 2, y: (it.a.y + it.b.y) / 2 };
  return r.points.some((q) => dist(mid, q) <= c.placeDotMm);
}

function coverageOf(
  r: Region,
  tracing: Stitch[],
  front: Stitch[],
  knots: Knot[],
  width: (threadId: string) => number,
  sameColour: (threadId: string, r: Region) => boolean,
): number {
  if (r.kind === 'dots') {
    const ks = knots.filter((k) => sameColour(k.threadId, r));
    return r.points.filter((q) => ks.some((k) => dist(k.pos, q) <= c.dotCoverMm)).length / r.points.length;
  }
  const b = bounds(r.points);
  const near = (s: Stitch) =>
    sameColour(s.threadId, r) &&
    Math.max(s.a.x, s.b.x) >= b.minX - 2 &&
    Math.min(s.a.x, s.b.x) <= b.maxX + 2 &&
    Math.max(s.a.y, s.b.y) >= b.minY - 2 &&
    Math.min(s.a.y, s.b.y) <= b.maxY + 2;
  if (r.kind === 'line') {
    const ss = tracing.filter(near);
    const samples = resample(r.points, c.sampleMm);
    return (
      samples.filter((q) => ss.some((s) => distToSegment(q, s.a, s.b) <= c.lineCoverMm)).length /
      samples.length
    );
  }
  const ss = front.filter(near);
  const samples: Vec2[] = [];
  for (let y = b.minY + c.sampleMm / 2; y < b.maxY; y += c.sampleMm)
    for (let x = b.minX + c.sampleMm / 2; x < b.maxX; x += c.sampleMm)
      if (pointInPolygon({ x, y }, r.points)) samples.push({ x, y });
  if (!samples.length) return 0;
  return (
    samples.filter((q) =>
      ss.some((s) => distToSegment(q, s.a, s.b) <= width(s.threadId) / 2 + c.fillCoverExtraMm),
    ).length / samples.length
  );
}

/** How much a part weighs in progress and the total: roughly the length of thread it takes. */
function effortOf(r: Region): number {
  if (r.kind === 'line') return polylineLength(r.points);
  if (r.kind === 'fill') return polygonArea(r.points) / c.fillEffortMm;
  return r.points.length * c.dotEffortMm;
}

/** How far satin stitches spread from parallel (degrees; direction doesn't matter, so angles are doubled). */
function spreadDeg(ss: Item[]): number {
  let x = 0;
  let y = 0;
  for (const s of ss) {
    const a = 2 * Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x);
    x += Math.cos(a);
    y += Math.sin(a);
  }
  const R = Math.min(1, Math.hypot(x, y) / ss.length);
  return ((Math.sqrt(-2 * Math.log(Math.max(R, 1e-9))) / 2) * 180) / Math.PI;
}

/** The middle satin stitch's angle off `targetDeg`, in degrees (−90 to 90; direction doesn't matter). */
function medianAngleOff(ss: Item[], targetDeg: number): number {
  const offs = ss
    .map((s) => {
      const a = (Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x) * 180) / Math.PI - targetDeg;
      return ((((a + 90) % 180) + 180) % 180) - 90;
    })
    .sort((x, y) => x - y);
  return offs[Math.floor(offs.length / 2)]!;
}

function mostCommon<T>(xs: T[]): T {
  const n = new Map<T, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function cv(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) / m;
}
