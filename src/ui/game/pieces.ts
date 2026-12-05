// Shared by the game screens.
import type { Pattern } from '../../model/pattern';
import type { StitchType } from '../../model/types';

/** The finished piece's picture (made by `PATTERN_SHOTS=1 npx playwright test e2e/game.spec.ts`). */
export const pieceImage = (id: string) => `${import.meta.env.BASE_URL}patterns/${id}.jpg`;

/** The stitches a pattern teaches, in the order its steps use them. */
export function teaches(p: Pattern): StitchType[] {
  const seen: StitchType[] = [];
  for (const m of p.milestones)
    for (const id of m.regionIds) {
      const best = p.regions.find((r) => r.id === id)!.best;
      if (!seen.includes(best)) seen.push(best);
    }
  return seen;
}
