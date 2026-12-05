// A pattern: a preloaded piece the player copies (the learning game, SPEC §14 2026-12-05).
// It is split into regions, each with the stitch that suits it best, the ones that are fine, and
// what to say when another is used; milestones give a teaching order. Millimetres, hoop space
// (origin = hoop centre, +y up), like everything else. Pure data plus the geometry the coach and
// the perfect-stitch generator share.
import { distToSegment } from './eyedropper';
import type { FabricId, HSL, StitchType, Thread, Vec2 } from './types';

export type RegionKind = 'line' | 'fill' | 'dots';

export interface Region {
  id: string;
  label: string; // "Stem", "Left leaf"…
  kind: RegionKind;
  /** line: the path (repeat the first point to close it); fill: the outline; dots: where each dot goes. */
  points: Vec2[];
  threadId: string;
  best: StitchType;
  ok?: StitchType[]; // also fine here, a little less suited
  notes?: Partial<Record<StitchType, string>>; // what to say when this stitch is used here (else the coach's defaults)
  satinAngleDeg?: number; // fill: the direction satin stitches run (across the shape's narrow way)
}

export interface Milestone {
  id: string;
  title: string; // "Outline the leaf"
  lesson: string; // the one thing this step teaches
  regionIds: string[];
}

export interface Pattern {
  id: string;
  title: string;
  blurb: string;
  difficulty: 1 | 2 | 3;
  fabric: FabricId;
  fabricColor: HSL;
  hoopDiameterMm: 100 | 150 | 200;
  threads: Thread[]; // the kit: these are in the toolbar when the piece starts
  regions: Region[];
  milestones: Milestone[];
}

// ---------------------------------------------------------------------------------------------
// Geometry

export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

export function polylineLength(pts: Vec2[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += dist(pts[i - 1]!, pts[i]!);
  return n;
}

/** Points every `step` mm along a polyline, from its first point to its last (always included). */
export function resample(pts: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [pts[0]!];
  let carry = 0; // distance walked since the last point placed
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = dist(a, b);
    let t = step - carry;
    while (t <= len) {
      out.push({ x: a.x + ((b.x - a.x) * t) / len, y: a.y + ((b.y - a.y) * t) / len });
      t += step;
    }
    carry = len - (t - step);
  }
  const last = pts[pts.length - 1]!;
  if (dist(out[out.length - 1]!, last) > step * 0.35) out.push(last);
  else out[out.length - 1] = last; // a sliver at the end: stretch the last step instead
  return out;
}

/** The point `s` mm along a polyline (clamped to its ends). */
export function pointAlong(pts: Vec2[], s: number): Vec2 {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = dist(a, b);
    if (s <= len) return { x: a.x + ((b.x - a.x) * s) / len, y: a.y + ((b.y - a.y) * s) / len };
    s -= len;
  }
  return pts[pts.length - 1]!;
}

export function distToPolyline(p: Vec2, pts: Vec2[]): number {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, distToSegment(p, pts[i - 1]!, pts[i]!));
  return pts.length === 1 ? dist(p, pts[0]!) : d;
}

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function distToPolygon(p: Vec2, poly: Vec2[]): number {
  return pointInPolygon(p, poly) ? 0 : distToPolyline(p, [...poly, poly[0]!]);
}

export function polygonArea(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    a += (poly[j]!.x + poly[i]!.x) * (poly[j]!.y - poly[i]!.y);
  return Math.abs(a) / 2;
}

export function bounds(pts: Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Where a line through `o` in direction `d` (unit) enters and leaves a convex polygon, or null. */
export function chord(poly: Vec2[], o: Vec2, d: Vec2): [Vec2, Vec2] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den; // along the line
    const u = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / den; // along the edge
    if (u < 0 || u > 1) continue;
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  if (!(hi > lo)) return null;
  return [
    { x: o.x + d.x * lo, y: o.y + d.y * lo },
    { x: o.x + d.x * hi, y: o.y + d.y * hi },
  ];
}

/** The design as transfer-pen strokes for the guide on the fabric: lines, shape outlines, little dot circles. */
export function guideStrokes(p: Pattern): { points: Vec2[]; widthMm: number; erase: boolean }[] {
  return p.regions.flatMap((r) => {
    if (r.kind === 'line') return [{ points: r.points, widthMm: 0.45, erase: false }];
    if (r.kind === 'fill') return [{ points: [...r.points, r.points[0]!], widthMm: 0.45, erase: false }];
    return r.points.map((c) => ({
      points: Array.from({ length: 13 }, (_, i) => ({
        x: c.x + 0.7 * Math.cos((i / 12) * 2 * Math.PI),
        y: c.y + 0.7 * Math.sin((i / 12) * 2 * Math.PI),
      })),
      widthMm: 0.35,
      erase: false,
    }));
  });
}
