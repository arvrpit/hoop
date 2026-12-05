// The learning game's core: the starter patterns, their perfect stitching, and the coach's points.
import { describe, expect, it } from 'vitest';
import { evaluate, type Report } from '../src/model/coach';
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
/** Add stitching to a piece with the real engine, as a player would. */
function stitch(piece: Piece, threadId: string, type: StitchType, clicks: Vec2[]): Piece {
  const e = new StitchEngine(piece);
  e.pickThread(threadId);
  e.setStitchType(type);
  for (const p of clicks) e.click(p);
  e.tieOff();
  return structuredClone(e.piece) as Piece;
}
const step = (r: Report, id: string) => r.steps.find((s) => s.id === id)!;
const texts = (r: Report, id: string, metric: string) =>
  step(r, id)
    .lines.filter((l) => l.metric === metric)
    .map((l) => l.text);
const lavenderStem = patterns.lavender!.regions.find((r) => r.id === 'stem')!;
/** x of the lavender stem at height y (its points are evenly spaced in y). */
const stemX = (y: number) => {
  const pts = lavenderStem.points;
  const i = Math.max(
    1,
    pts.findIndex((q) => q.y >= y),
  );
  const a = pts[i - 1]!;
  const b = pts[i]!;
  return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
};

describe('starter patterns', () => {
  it.each(all.map((p) => [p.id, p] as const))('%s is well formed', (_, p) => {
    const ids = p.regions.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(p.milestones.flatMap((m) => m.regionIds).sort()).toEqual([...ids].sort()); // each part in one step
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

  it('outlines the strawberry before filling it, and does the leaf vein and stem together', () => {
    expect(patterns.strawberry!.milestones.map((m) => m.id)).toEqual(['m-outline', 'm-berry', 'm-top']);
    expect(patterns.leaf!.milestones.map((m) => m.regionIds)).toEqual([['outline'], ['vein', 'stem']]);
  });
});

describe('the coach', () => {
  it.each(all.map((p) => [p.id, p] as const))('gives the perfect %s full marks, all of it good', (_, p) => {
    const r = evaluate(p, buildPerfectPiece(p));
    for (const s of r.steps) {
      expect(s).toMatchObject({ accuracy: 10, technique: 10, neatness: 10, done: true, scored: true });
      expect(s.lines.filter((l) => !l.good || l.points !== 0)).toEqual([]);
    }
    expect(r.mistakes).toEqual([]);
    expect(r.total).toBeGreaterThan(29.9);
    expect(r).toMatchObject({ verdict: 'Amazing job', perfectTechnique: true });
  });

  it('starts at nothing', () => {
    const r = evaluate(patterns.leaf!, patternPiece(patterns.leaf!));
    expect(r).toMatchObject({
      progress: 0,
      total: 0,
      verdict: 'Lots left to learn',
      perfectTechnique: false,
    });
    expect(
      r.steps.every((s) => s.stitches === 0 && !s.scored && s.accuracy === 0 && s.lines.length === 0),
    ).toBe(true);
  });

  it('shows a step’s scores only after its first five stitches', () => {
    const p = patterns.lavender!;
    const ys = [-40, -37.6, -35.2, -32.8, -30.4, -28];
    const at = (n: number) => ys.slice(0, n).map((y) => ({ x: stemX(y), y }));
    expect(step(evaluate(p, stitch(patternPiece(p), 't-green', 'back', at(5))), 'm-stem')).toMatchObject({
      stitches: 4,
      scored: false,
    });
    expect(step(evaluate(p, stitch(patternPiece(p), 't-green', 'back', at(6))), 'm-stem')).toMatchObject({
      stitches: 5,
      scored: true,
      accuracy: 10,
    });
  });

  it('scores placement as in-place stitches out of all, to the nearest point', () => {
    const p = patterns.lavender!;
    const y = (i: number) => -40 + 2.4 * i;
    const on = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ x: stemX(y(i)), y: y(i) }));
    const off = [7, 8, 9, 10, 11].map((i) => ({ x: stemX(y(i)) + 1.2, y: y(i) })); // 1.2 mm beside the line
    const r = evaluate(p, stitch(patternPiece(p), 't-green', 'back', [...on, ...off]));
    const s = step(r, 'm-stem');
    expect(s.stitches).toBe(11); // 6 on the line, 5 beside it
    expect(s.accuracy).toBe(5); // 6 / 11 = 5.45 → 5
    expect(texts(r, 'm-stem', 'accuracy')).toEqual([
      '5 of 11 stitches are off the guide, most on the stem (−5).',
    ]);
    expect(r.mistakes.filter((m) => m.codes.includes('off-guide'))).toHaveLength(5);
  });

  it('takes one point for a part in the wrong colour, and says which colours', () => {
    const p = patterns.leaf!;
    const r = evaluate(p, buildPerfectPiece(withRegion(p, 'vein', { threadId: 't-dark' })));
    expect(step(r, 'm-details').accuracy).toBe(9);
    expect(step(r, 'm-details').lines).toContainEqual({
      metric: 'accuracy',
      good: false,
      points: -1,
      text: 'Vein is stitched in Forest green; the pattern uses Spring green (−1).',
    });
  });

  it('takes half a point when satin runs the wrong way across its shape', () => {
    const p = patterns.lavender!;
    const leaf = p.regions.find((r) => r.id === 'leaf-l')!;
    const r = evaluate(
      p,
      buildPerfectPiece(withRegion(p, 'leaf-l', { satinAngleDeg: leaf.satinAngleDeg! + 40 })),
    );
    const line = step(r, 'm-leaves').lines.find((l) => l.text.startsWith('Left leaf: the satin runs'))!;
    expect(line).toMatchObject({ metric: 'accuracy', points: -0.5 });
    expect(line.text).toMatch(
      /^Left leaf: the satin runs about \d+° off the pattern's direction \(−0\.5\)\.$/,
    );
  });

  it('scores technique as right stitches out of all, and explains the wrong one', () => {
    const p = patterns.leaf!;
    const r = evaluate(p, buildPerfectPiece(withRegion(p, 'outline', { best: 'running' })));
    const s = step(r, 'm-outline');
    expect(s.technique).toBe(0); // never below zero
    expect(texts(r, 'm-outline', 'technique')).toEqual([
      `${s.stitches} of ${s.stitches} stitches use a stitch that doesn't suit their part (−10).`,
      'Leaf outline: running stitch. Running stitch leaves gaps, so the line looks dashed. Back stitch makes it solid.',
    ]);
    expect(s.accuracy).toBe(10); // the stitches are still on the guide
    expect(r.perfectTechnique).toBe(false);
    expect(r.mistakes.every((m) => m.codes.join() === 'wrong-stitch')).toBe(true);
  });

  it('takes half a point for a stitch that is fine but not the best', () => {
    const p = patterns.leaf!;
    const r = evaluate(p, buildPerfectPiece(withRegion(p, 'vein', { best: 'back' })));
    expect(step(r, 'm-details').technique).toBe(9.5);
    expect(texts(r, 'm-details', 'technique')).toContain(
      'Vein: back stitch works here, but running stitch is better (−0.5). Back stitch works, but it makes a heavy, solid vein. Running stitch gives the light, dashed look this one has.',
    );
    expect(r.mistakes).toEqual([]); // fine is not a mistake
  });

  it('takes a point per neatness problem: uneven and too-long line stitches', () => {
    const p = patterns.lavender!;
    const clicks = [0, 1, 4, 5, 8, 9].map((i) => lavenderStem.points[i]!); // about 4.7, 14, 4.7, 14, 4.7 mm
    const r = evaluate(p, stitch(patternPiece(p), 't-green', 'back', clicks));
    expect(step(r, 'm-stem').neatness).toBe(8);
    expect(texts(r, 'm-stem', 'neatness')).toEqual([
      'Stem: stitch lengths vary a lot. Aim for even stitches, about 2–3 mm (−1).',
      'Stem: some stitches are over 4.5 mm. Shorter stitches (2–3 mm) follow the line, especially round curves (−1).',
    ]);
    expect(r.mistakes.filter((m) => m.codes.includes('long-stitch'))).toHaveLength(5);
  });

  it('tags a crowding knot as the latest mistake (where undo goes back to)', () => {
    const p = patterns.lavender!;
    const bud = p.regions.find((r) => r.id === 'buds')!.points[3]!;
    const piece = stitch(buildPerfectPiece(p), 't-purple', 'knot', [{ x: bud.x + 0.6, y: bud.y }]);
    const r = evaluate(p, piece);
    expect(step(r, 'm-flowers').neatness).toBe(9);
    const last = r.mistakes[r.mistakes.length - 1]!;
    expect(last.codes).toContain('crowded-knot');
    expect(last.seq).toBe(Math.max(...piece.runs.flatMap((run) => run.punctures.map((q) => q.seq))));
  });

  it('counts a stitch far from the design as off the guide on the nearest part', () => {
    const p = patterns.leaf!;
    const r = evaluate(
      p,
      stitch(buildPerfectPiece(p), 't-dark', 'back', [
        { x: 28, y: -30 },
        { x: 31, y: -30 },
      ]),
    );
    const m = r.mistakes[r.mistakes.length - 1]!;
    expect(m.codes).toContain('off-guide');
    // One stray stitch among dozens rounds to no lost point, and the feedback says so.
    expect(step(r, m.stepId).accuracy).toBe(10);
    expect(texts(r, m.stepId, 'accuracy')[0]).toMatch(
      /^1 of \d+ stitches is off the guide, on the .+ \(too few to lose a point\)\.$/,
    );
  });

  it('scales an unfinished step’s points by how much of it is stitched', () => {
    const p = patterns.leaf!;
    const r = evaluate(p, buildPerfectPiece({ ...p, milestones: p.milestones.slice(0, 1) })); // outline only
    expect(step(r, 'm-outline')).toMatchObject({ accuracy: 10, technique: 10, neatness: 10, done: true });
    expect(step(r, 'm-details').stitches).toBe(0);
    expect(r.total).toBeGreaterThan(15);
    expect(r.total).toBeLessThan(28);
  });
});
