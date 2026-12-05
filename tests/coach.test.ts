// The learning game's core (G1): the starter patterns, their perfect stitching, and the coach.
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/model/coach';
import { dist, polygonArea, type Pattern } from '../src/model/pattern';
import { patterns } from '../src/model/patterns';
import { buildPerfectPiece, patternPiece, perfectClicks } from '../src/model/perfect';
import { StitchEngine } from '../src/model/stitchEngine';
import type { Piece, StitchType, Vec2 } from '../src/model/types';
import { coach } from '../src/tuning';

const all = Object.values(patterns);
const withRegion = (p: Pattern, id: string, patch: Record<string, unknown>): Pattern => ({
  ...p,
  regions: p.regions.map((r) => (r.id === id ? { ...r, ...patch } : r)),
});
/** Add stitching to a piece with the real engine. */
function stitch(piece: Piece, threadId: string, type: StitchType, clicks: Vec2[]): Piece {
  const e = new StitchEngine(piece);
  e.pickThread(threadId);
  e.setStitchType(type);
  for (const p of clicks) e.click(p);
  e.tieOff();
  return structuredClone(e.piece) as Piece;
}
const codes = (r: ReturnType<typeof evaluate>, regionId: string | null) =>
  r.issues.filter((i) => i.regionId === regionId).map((i) => i.code);

describe('starter patterns', () => {
  it.each(all.map((p) => [p.id, p] as const))('%s is well formed', (_, p) => {
    const ids = p.regions.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Every region is in exactly one milestone.
    expect(p.milestones.flatMap((m) => m.regionIds).sort()).toEqual([...ids].sort());
    for (const r of p.regions) {
      expect(p.threads.map((t) => t.id)).toContain(r.threadId);
      for (const q of r.points) expect(Math.hypot(q.x, q.y)).toBeLessThan(p.hoopDiameterMm / 2 - 4);
      if (r.kind === 'fill') expect(polygonArea(r.points)).toBeGreaterThan(5);
    }
  });

  it('keeps every perfect satin stitch short enough not to sag', () => {
    for (const p of all)
      for (const r of p.regions.filter((x) => x.best === 'satin')) {
        const pts = perfectClicks(p, r);
        for (let i = 0; i < pts.length; i += 2)
          expect(dist(pts[i]!, pts[i + 1]!)).toBeLessThanOrEqual(coach.satinMaxMm);
      }
  });
});

describe('the coach', () => {
  it.each(all.map((p) => [p.id, p] as const))(
    'scores the perfect %s as an amazing job, with nothing to nudge',
    (_, p) => {
      const r = evaluate(p, buildPerfectPiece(p));
      expect(r.issues).toEqual([]);
      expect(r.progress).toBeGreaterThan(0.99);
      expect(r.milestones.every((m) => m.done)).toBe(true);
      expect(r.perfectTechnique).toBe(true);
      expect(r.score).toBeGreaterThan(0.95);
      expect(r.verdict).toBe('Amazing job');
      expect(r.strayMm).toBe(0);
    },
  );

  it('starts at nothing done', () => {
    const r = evaluate(patterns.leaf!, patternPiece(patterns.leaf!));
    expect(r).toMatchObject({
      progress: 0,
      score: 0,
      verdict: 'Lots left to learn',
      perfectTechnique: false,
    });
    expect(r.regions.every((rr) => rr.used === null && rr.technique === null)).toBe(true);
  });

  it('counts a milestone done only when its regions are', () => {
    const p = patterns.leaf!;
    const piece = buildPerfectPiece({ ...p, milestones: p.milestones.slice(0, 1) }); // outline only
    const r = evaluate(p, piece);
    expect(r.milestones.map((m) => m.done)).toEqual([true, false, false]);
    expect(r.progress).toBeGreaterThan(0.5);
    expect(r.progress).toBeLessThan(0.9);
  });

  it('nudges a running-stitch outline toward back stitch, but still counts it as stitched', () => {
    const p = patterns.leaf!;
    const r = evaluate(p, buildPerfectPiece(withRegion(p, 'outline', { best: 'running' })));
    const outline = r.regions.find((rr) => rr.id === 'outline')!;
    expect(outline.used).toBe('running');
    expect(outline.technique).toBe(coach.techniqueWrong);
    expect(outline.coverage).toBeGreaterThan(0.95); // dashed, but the shape is there
    expect(outline.issues[0]).toMatchObject({ code: 'wrong-stitch' });
    expect(outline.issues[0]!.message).toMatch(/back stitch/);
    expect(r.perfectTechnique).toBe(false);
  });

  it('is gentler with a stitch that is fine there (back stitch on the vein)', () => {
    const p = patterns.leaf!;
    const r = evaluate(p, buildPerfectPiece(withRegion(p, 'vein', { best: 'back' })));
    const vein = r.regions.find((rr) => rr.id === 'vein')!;
    expect(vein.technique).toBe(coach.techniqueOk);
    expect(vein.issues[0]!.message).toMatch(/heavy, solid vein/); // the pattern's own note
  });

  it("says when a part is stitched in another colour, and doesn't count it as covered", () => {
    const p = patterns.leaf!;
    const r = evaluate(p, buildPerfectPiece(withRegion(p, 'vein', { threadId: 't-dark' })));
    const vein = r.regions.find((rr) => rr.id === 'vein')!;
    expect(codes(r, 'vein')).toContain('wrong-colour');
    expect(vein.issues.find((i) => i.code === 'wrong-colour')!.message).toMatch(/Spring green/);
    expect(vein.coverage).toBeLessThan(0.2);
  });

  it('warns about satin stretched across the whole berry', () => {
    const p = patterns.strawberry!;
    const rows = Array.from({ length: 10 }, (_, i) => -4 + i * 0.9).flatMap((y) => [
      { x: -11, y },
      { x: 11, y },
    ]);
    const r = evaluate(p, stitch(patternPiece(p), 't-red', 'satin', rows));
    expect(r.issues.map((i) => i.code)).toContain('long-satin');
    expect(r.issues.find((i) => i.code === 'long-satin')!.message).toMatch(/split the shape/);
  });

  it('notices crooked satin and satin spilling past the edge', () => {
    const p = patterns.strawberry!;
    // Stitches across the middle-left section at mixed angles; the last one runs 2 mm past its edge.
    const clicks = [0, 3, -3, 2, -2].flatMap((dy, i) => [
      { x: -7.5, y: i },
      { x: -0.5, y: i + dy },
    ]);
    clicks.push({ x: -7.5, y: 5 }, { x: 2, y: 5 });
    const r = evaluate(p, stitch(patternPiece(p), 't-red', 'satin', clicks));
    expect(codes(r, 'berry-2')).toEqual(expect.arrayContaining(['crooked-satin', 'spill']));
  });

  it('notices long, uneven back stitches on a line', () => {
    const p = patterns.lavender!;
    const stem = p.regions.find((r) => r.id === 'stem')!.points;
    const clicks = [0, 1, 4, 5, 8, 9].map((i) => stem[i]!); // about 4.7, 14, 4.7, 14, 4.7 mm
    const r = evaluate(p, stitch(patternPiece(p), 't-green', 'back', clicks));
    expect(codes(r, 'stem')).toEqual(expect.arrayContaining(['long-stitch', 'uneven']));
  });

  it('notices knots crowding each other', () => {
    const p = patterns.lavender!;
    const bud = p.regions.find((r) => r.id === 'buds')!.points[3]!;
    const piece = stitch(buildPerfectPiece(p), 't-purple', 'knot', [{ x: bud.x + 0.6, y: bud.y }]);
    expect(codes(evaluate(p, piece), 'buds')).toContain('crowded-knots');
  });

  it('counts stitching outside the design as stray, and it lowers accuracy', () => {
    const p = patterns.leaf!;
    const perfect = evaluate(p, buildPerfectPiece(p));
    const r = evaluate(
      p,
      stitch(buildPerfectPiece(p), 't-dark', 'back', [
        { x: 28, y: -30 },
        { x: 31, y: -30 },
        { x: 34, y: -30 },
      ]),
    );
    expect(r.strayMm).toBeGreaterThan(5);
    expect(codes(r, null)).toEqual(['stray']);
    expect(r.accuracy).toBeLessThan(perfect.accuracy);
  });

  it('takes a French knot on a bud as the right stitch, with nothing to say', () => {
    const p = patterns.lavender!;
    const bud = p.regions.find((r) => r.id === 'buds')!.points[0]!;
    const r = evaluate(p, stitch(patternPiece(p), 't-purple', 'knot', [bud]));
    const buds = r.regions.find((rr) => rr.id === 'buds')!;
    expect(buds).toMatchObject({ used: 'knot', technique: 1, issues: [] });
    expect(buds.coverage).toBeCloseTo(1 / p.regions.find((x) => x.id === 'buds')!.points.length);
  });
});
