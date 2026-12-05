// Saved progress (learning game G4): an unfinished piece is saved with its undo log, so after
// Continue (or a reload) undo and redo carry on exactly where they were.
import { describe, expect, it } from 'vitest';
import { patterns } from '../src/model/patterns';
import { patternPiece } from '../src/model/perfect';
import { StitchEngine } from '../src/model/stitchEngine';
import type { Piece } from '../src/model/types';
import type { Progress } from '../src/state/progress';

const p = patterns.lavender!;
const stem = p.regions.find((r) => r.id === 'stem')!.points;

/** A little stitching with the real engine: a back-stitch stem, a thread change, two knots. */
function stitched() {
  const e = new StitchEngine(patternPiece(p));
  e.pickThread('t-green');
  e.setStitchType('back');
  for (const q of stem.slice(0, 6)) e.click(q);
  e.tieOff();
  e.pickThread('t-purple');
  e.setStitchType('knot');
  const bud = p.regions.find((r) => r.id === 'buds')!.points;
  e.click(bud[0]!);
  e.click(bud[1]!);
  return e;
}
const front = (e: StitchEngine) => e.stitches.filter((s) => s.side === 'front').length + e.knots.length;

describe('saved progress', () => {
  it('brings back the undo log with the piece, through JSON (as storage keeps it)', () => {
    const a = stitched();
    a.undo(); // one knot undone: it sits on the redo stack
    const saved = JSON.parse(JSON.stringify({ piece: a.piece, history: a.exportHistory() })) as Pick<
      Progress,
      'piece' | 'history'
    >;

    const b = new StitchEngine(saved.piece as Piece);
    expect(b.importHistory(saved.history!)).toBe(true);
    expect(front(b)).toBe(front(a));
    expect(b.canRedo).toBe(true);
    b.redo(); // the undone knot comes back
    expect(b.knots).toHaveLength(2);
    let n = 0;
    while (b.canUndo) {
      b.undo();
      n++;
    }
    expect(front(b)).toBe(0); // all the way back to the first stitch
    expect(n).toBeGreaterThan(8);
    expect(b.piece.threads).toEqual(patternPiece(p).threads);
  });

  it('keeps going after Continue: a new stitch clears the redo stack, undo still reaches the old ones', () => {
    const a = stitched();
    a.undo();
    const b = new StitchEngine(structuredClone(a.piece) as Piece);
    b.importHistory(a.exportHistory());
    b.click(p.regions.find((r) => r.id === 'buds')!.points[2]!);
    expect(b.canRedo).toBe(false);
    b.undo();
    b.undo();
    expect(b.knots).toHaveLength(0);
  });

  it('refuses a log that does not match the piece, and keeps the stitching', () => {
    const a = stitched();
    const other = new StitchEngine(patternPiece(p)); // a blank piece: the log's stitches aren't there
    expect(other.importHistory(a.exportHistory())).toBe(false);
    expect(other.canUndo).toBe(false);
    const same = new StitchEngine(structuredClone(a.piece) as Piece);
    expect(same.importHistory({ done: [], undone: [] })).toBe(true);
    expect(front(same)).toBe(front(a));
  });
});
