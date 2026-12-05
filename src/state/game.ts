// The learning game (SPEC §14, 2026-12-05): which piece is being stitched, the feedback and
// verdict cards, and the finished-piece window. Starting, leaving and finishing a piece.
import { create } from 'zustand';
import { patterns } from '../model/patterns';
import { designLayer } from '../render/design/designCanvas';
import { useApp } from './app';
import { camera } from './camera';
import { session } from './session';
import { useHoop } from './store';
import { askConfirm } from './ui';

/** The finished-piece window: docked at the side, floating where you put it, expanded over the hoop, or tucked away. */
export type RefMode = 'docked' | 'floating' | 'expanded' | 'minimised';

const REF_KEY = 'hoop.reference';

function readRef(): { mode: RefMode; x: number; y: number } {
  try {
    const v = JSON.parse(localStorage.getItem(REF_KEY) ?? 'null') as {
      mode?: RefMode;
      x?: number;
      y?: number;
    } | null;
    if (v?.mode && v.mode !== 'expanded') return { mode: v.mode, x: v.x ?? 24, y: v.y ?? 96 };
  } catch {
    /* storage unavailable */
  }
  return { mode: 'docked', x: 24, y: 96 };
}

interface GameState {
  feedbackOpen: boolean;
  verdictOpen: boolean;
  feedbackStep: string | null; // the step the feedback card shows (null: the current one)
  refMode: RefMode;
  refBack: RefMode; // where expanding or minimising returns to
  refPos: { x: number; y: number }; // floating window's top-left
  set: (patch: Partial<Omit<GameState, 'set' | 'setRef'>>) => void;
  setRef: (mode: RefMode) => void;
}

export const useGame = create<GameState>((set, get) => {
  const init = readRef();
  return {
    feedbackOpen: false,
    verdictOpen: false,
    feedbackStep: null,
    refMode: init.mode,
    refBack: init.mode === 'minimised' ? 'docked' : init.mode,
    refPos: { x: init.x, y: init.y },
    set: (patch) => {
      set(patch);
      if (patch.refPos) saveRef(get());
    },
    setRef: (mode) => {
      const { refMode } = get();
      const back = refMode === 'docked' || refMode === 'floating' ? refMode : get().refBack;
      set({ refMode: mode, refBack: back });
      saveRef(get());
    },
  };
});

function saveRef(s: GameState) {
  try {
    localStorage.setItem(REF_KEY, JSON.stringify({ mode: s.refMode, x: s.refPos.x, y: s.refPos.y }));
  } catch {
    /* storage unavailable: it starts docked next time */
  }
}

/** Open a pattern in the hoop, blank, with its threads and its design traced on the fabric. */
export function startPattern(id: string): void {
  const p = patterns[id];
  if (!p) return;
  useHoop.getState().set({
    source: 'pattern',
    patternId: id,
    fabric: p.fabric,
    fabricColor: p.fabricColor,
    hoopDiameterMm: p.hoopDiameterMm,
  });
  session.load('pattern', p.fabric, 0); // also when it is the same piece again (Try again)
  camera.jumpTo({ zoom: 1, focus: { x: 0, y: 0 } });
  useHoop.setState({ zoom: 1, focus: { x: 0, y: 0 } });
  designLayer.setHoop(p.hoopDiameterMm);
  useGame.getState().set({ feedbackOpen: false, verdictOpen: false, feedbackStep: null });
  useApp.getState().set({ screen: 'stitch' });
}

/** Back to the gallery (asks first if anything is stitched: progress isn't saved yet). */
export async function leavePattern(): Promise<void> {
  if (session.hasStitches() && !useGame.getState().verdictOpen) {
    const ok = await askConfirm({
      title: 'Leave this piece?',
      body: 'Your stitching on it will be lost.',
      confirm: 'Leave',
      danger: true,
    });
    if (!ok) return;
  }
  useGame.getState().set({ feedbackOpen: false, verdictOpen: false });
  useApp.getState().set({ screen: 'gallery' });
}

/** Show the final verdict (asks first if parts aren't stitched yet). */
export async function finishPiece(progress: number): Promise<void> {
  if (progress < 0.999) {
    const ok = await askConfirm({
      title: 'Finish now?',
      body: "Parts you haven't stitched yet count as unfinished in your verdict.",
      confirm: 'Finish',
    });
    if (!ok) return;
  }
  useGame.getState().set({ feedbackOpen: false, verdictOpen: true });
}
