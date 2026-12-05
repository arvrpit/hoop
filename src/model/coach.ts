// The coach (learning game, SPEC §14 2026-12-05): measures a piece against its pattern. Pure.
// For each region: how much of it is stitched in a matching colour (accuracy), whether the stitch
// suits it (technique) and how neatly it's done (neatness). Problems come back as nudges that say
// what to try instead; nothing is ever refused.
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

export type IssueCode =
  | 'wrong-stitch'
  | 'wrong-colour'
  | 'long-satin'
  | 'crooked-satin'
  | 'spill'
  | 'long-stitch'
  | 'uneven'
  | 'off-line'
  | 'crowded-knots'
  | 'stray';

export interface Issue {
  regionId: string | null; // null: about the piece as a whole
  code: IssueCode;
  message: string;
}

export interface RegionReport {
  id: string;
  coverage: number; // 0–1, stitched in a matching colour
  used: StitchType | null; // the stitch used most here; null until started
  technique: number | null; // 0–1; null until started
  neatness: number | null; // 0–1; null until started
  done: boolean;
  issues: Issue[];
}

export interface Report {
  progress: number; // 0–1: how much of the piece is stitched
  accuracy: number; // 0–1: how closely it matches the pattern's shapes and colours
  technique: number; // 0–1: right stitch in the right place
  neatness: number; // 0–1
  score: number; // 0–1, weighted (tuning.coach.weights)
  verdict: string;
  perfectTechnique: boolean; // every region stitched, all with their best stitch
  milestones: { id: string; progress: number; done: boolean }[];
  regions: RegionReport[];
  issues: Issue[];
  strayMm: number; // stitching outside the design
}

const stitchName: Record<StitchType, string> = {
  running: 'running stitch',
  back: 'back stitch',
  satin: 'satin stitch',
  knot: 'French knots',
};

/** What to say when `used` is stitched where `best` suits a region of this kind. */
function defaultNote(kind: RegionKind, used: StitchType, best: StitchType): string {
  const instead = stitchName[best];
  if (kind === 'line') {
    if (used === 'running')
      return `Running stitch leaves gaps, so this line will look dashed. Use ${instead} for a solid line.`;
    if (used === 'back')
      return `Back stitch makes a heavy, solid line. ${cap(instead)} gives the lighter look this line has.`;
    if (used === 'satin')
      return `Satin is for filling shapes. Along a line it leaves long, loose stitches; follow the line with ${instead}.`;
    return `French knots make dots, not lines. Follow the line with ${instead}.`;
  }
  if (kind === 'fill') {
    if (used === 'running')
      return `Running stitch leaves gaps, so the shape won't look filled. ${cap(instead)} covers it smoothly.`;
    if (used === 'back')
      return `Back stitch only outlines. To fill a small shape, use ${instead}, side by side.`;
    if (used === 'knot')
      return `Knots fill a shape with texture, but this part is smooth in the original: use ${instead}.`;
    return `This shape is filled with ${instead} in the original.`;
  }
  return `These are dots: ${instead} make small raised dots that stand up from the fabric.`;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const messages: Record<Exclude<IssueCode, 'wrong-stitch' | 'wrong-colour' | 'stray'>, string> = {
  'long-satin': `Some satin stitches here are over ${c.satinMaxMm} mm. Long satin sags and snags: split the shape into sections, or angle the stitches.`,
  'crooked-satin': 'Keep satin stitches parallel, so the thread catches the light evenly.',
  spill: 'A few stitches go past the edge. Bring the needle down right on the line for a crisp shape.',
  'long-stitch': 'Shorter stitches (2–3 mm) follow the line more closely, especially round curves.',
  uneven: 'Your stitch lengths vary a lot here. Aim for even stitches, about 2–3 mm.',
  'off-line': 'Some stitches wander off the line. Bring the needle up and down right on it.',
  'crowded-knots': "Some knots crowd each other. Give each knot its own hole so they don't pull through.",
};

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

  // Each front stitch and knot belongs to the region it is on (or none: stray).
  const mine = new Map(p.regions.map((r) => [r.id, { stitches: [] as Stitch[], knots: [] as Knot[] }]));
  let strayMm = 0;
  for (const s of front) {
    const r = regionForStitch(p.regions, s, typeOf.get(s.runId)!);
    if (r) mine.get(r.id)!.stitches.push(s);
    else strayMm += dist(s.a, s.b);
  }
  for (const k of knots) {
    const r = regionForKnot(p.regions, k.pos);
    if (r) mine.get(r.id)!.knots.push(k);
    else strayMm += 1; // a stray knot counts as a millimetre
  }

  const regions: RegionReport[] = p.regions.map((r) => {
    const { stitches: own, knots: ownKnots } = mine.get(r.id)!;
    const coverage = coverageOf(r, tracing, front, knots, width, sameColour);
    const counts = new Map<StitchType, number>();
    for (const s of own) counts.set(typeOf.get(s.runId)!, (counts.get(typeOf.get(s.runId)!) ?? 0) + 1);
    if (ownKnots.length) counts.set('knot', (counts.get('knot') ?? 0) + ownKnots.length);
    const total = own.length + ownKnots.length;
    const issues: Issue[] = [];
    const say = (code: IssueCode, message = messages[code as keyof typeof messages]) =>
      issues.push({ regionId: r.id, code, message });

    let used: StitchType | null = null;
    let technique: number | null = null;
    if (total > 0) {
      let credit = 0;
      for (const [type, n] of counts) {
        if (!used || n > counts.get(used)!) used = type;
        credit += n * (type === r.best ? 1 : r.ok?.includes(type) ? c.techniqueOk : c.techniqueWrong);
        if (type !== r.best) say('wrong-stitch', r.notes?.[type] ?? defaultNote(r.kind, type, r.best));
      }
      technique = credit / total;
      const items = [...own.map((s) => s.threadId), ...ownKnots.map((k) => k.threadId)];
      if (items.filter((id) => !sameColour(id, r)).length > items.length / 2)
        say('wrong-colour', `This part is ${kit.get(r.threadId)?.name ?? 'another colour'} in the original.`);
    }

    // Neatness, by stitch.
    const satin = own.filter((s) => typeOf.get(s.runId) === 'satin');
    if (satin.some((s) => dist(s.a, s.b) > c.satinMaxMm)) say('long-satin');
    if (satin.length >= 3 && spreadDeg(satin) > c.satinSpreadDeg) say('crooked-satin');
    if (
      r.kind === 'fill' &&
      satin.some((s) => Math.max(distToPolygon(s.a, r.points), distToPolygon(s.b, r.points)) > c.spillMm)
    )
      say('spill');
    const lineStitches = own.filter((s) => ['back', 'running'].includes(typeOf.get(s.runId)!));
    if (r.kind === 'line' && lineStitches.length) {
      const lens = lineStitches.map((s) => dist(s.a, s.b));
      if (lens.some((l) => l > c.lineStitchMaxMm)) say('long-stitch');
      if (lens.length >= 5 && cv(lens) > c.unevenCv) say('uneven');
      const off = lineStitches.flatMap((s) => [distToPolyline(s.a, r.points), distToPolyline(s.b, r.points)]);
      if (mean(off) > c.offLineMm) say('off-line');
    }
    if (ownKnots.some((k, i) => ownKnots.some((o, j) => j > i && dist(k.pos, o.pos) < c.knotGapMm)))
      say('crowded-knots');

    const problems = issues.filter((i) => i.code !== 'wrong-stitch' && i.code !== 'wrong-colour').length;
    return {
      id: r.id,
      coverage,
      used,
      technique,
      neatness: total > 0 ? Math.max(0, 1 - problems * c.issuePenalty) : null,
      done: coverage >= c.doneCoverage,
      issues,
    };
  });

  const effort = new Map(p.regions.map((r) => [r.id, effortOf(r)]));
  const weighted = (ids: string[], f: (rr: RegionReport) => number | null) => {
    let sum = 0;
    let w = 0;
    for (const rr of regions) {
      if (!ids.includes(rr.id)) continue;
      const v = f(rr);
      if (v === null) continue;
      sum += v * effort.get(rr.id)!;
      w += effort.get(rr.id)!;
    }
    return w > 0 ? sum / w : 0;
  };
  const all = p.regions.map((r) => r.id);
  const stitchedMm = front.reduce((n, s) => n + dist(s.a, s.b), 0) + knots.length;
  const accuracy =
    weighted(all, (rr) => rr.coverage) * (stitchedMm > 0 ? Math.max(0, 1 - strayMm / stitchedMm) : 1);
  const technique = weighted(all, (rr) => rr.technique);
  const neatness = weighted(all, (rr) => rr.neatness);
  const score =
    c.weights.accuracy * accuracy + c.weights.technique * technique + c.weights.neatness * neatness;
  const issues = regions.flatMap((rr) => rr.issues);
  if (strayMm >= c.strayMinMm)
    issues.push({
      regionId: null,
      code: 'stray',
      message:
        'A few stitches are outside the design. Unpick them, or leave them: they lower your accuracy a little.',
    });
  const progressOf = (ids: string[]) => weighted(ids, (rr) => Math.min(1, rr.coverage / c.doneCoverage));

  return {
    progress: progressOf(all),
    accuracy,
    technique,
    neatness,
    score,
    verdict: c.verdicts.find((v) => score >= v.min)!.label,
    perfectTechnique: regions.every((rr) => rr.technique === 1),
    milestones: p.milestones.map((m) => ({
      id: m.id,
      progress: progressOf(m.regionIds),
      done: m.regionIds.every((id) => regions.find((rr) => rr.id === id)!.done),
    })),
    regions,
    issues,
    strayMm,
  };
}

/** The region a front stitch is on: nearest by its ends and middle, nudged toward regions its stitch suits. */
function regionForStitch(regions: Region[], s: Stitch, type: StitchType): Region | null {
  const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
  let best: Region | null = null;
  let bestD = Infinity;
  for (const r of regions) {
    let d: number;
    if (r.kind === 'line') {
      d = Math.max(
        distToPolyline(s.a, r.points),
        distToPolyline(s.b, r.points),
        distToPolyline(mid, r.points),
      );
      if (d > c.lineAssignMm) continue;
    } else if (r.kind === 'fill') {
      d = distToPolygon(mid, r.points); // a long stitch across a shape still belongs to it
      if (d > c.fillAssignMm) continue;
    } else continue; // dots take knots only
    if (type !== r.best && !r.ok?.includes(type)) d += c.misfitMm;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/** The region a knot is on: a dot first, then a shape, then a line. */
function regionForKnot(regions: Region[], p: Vec2): Region | null {
  let best: Region | null = null;
  let bestD = Infinity;
  for (const r of regions) {
    if (r.kind !== 'dots') continue;
    for (const q of r.points) {
      const d = dist(p, q);
      if (d <= c.dotAssignMm && d < bestD) {
        bestD = d;
        best = r;
      }
    }
  }
  return (
    best ??
    regions.find((r) => r.kind === 'fill' && distToPolygon(p, r.points) <= c.fillAssignMm) ??
    regions.find((r) => r.kind === 'line' && distToPolyline(p, r.points) <= c.lineAssignMm) ??
    null
  );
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

/** How much a region weighs in progress and scores: roughly the length of thread it takes. */
function effortOf(r: Region): number {
  if (r.kind === 'line') return polylineLength(r.points);
  if (r.kind === 'fill') return polygonArea(r.points) / c.fillEffortMm;
  return r.points.length * c.dotEffortMm;
}

/** How far satin stitches spread from parallel (degrees; direction doesn't matter, so angles are doubled). */
function spreadDeg(ss: Stitch[]): number {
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

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function cv(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) / m;
}
