import { evaluate, type Report } from '../model/coach';
import { patterns } from '../model/patterns';
import { session } from '../state/session';
import { useHoop } from '../state/store';

/** The learning game coach's report on the piece in the hoop, or null when it isn't a pattern piece. */
export function coachReport(): Report | null {
  const { source, patternId } = useHoop.getState();
  const p = patterns[patternId];
  return p && (source === 'pattern' || source === 'perfect') ? evaluate(p, session.engine.piece) : null;
}
