// The learning game (SPEC §14, 2026-12-05): which piece is being stitched, the feedback and
// verdict cards, and the finished-piece window. Starting, continuing, leaving and finishing a
// piece; an unfinished piece saves itself (with its undo log) a moment after every change.
import { create } from 'zustand';
import { evaluate } from '../model/coach';
import { patterns } from '../model/patterns';
import type { Piece } from '../model/types';
import { designLayer } from '../render/design/designCanvas';
import { tuning } from '../tuning';
import { useApp } from './app';
import { camera } from './camera';
import { useProgress, type Progress } from './progress';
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

/**
 * Open a pattern in the hoop with its threads and its design traced on the fabric: blank, or
 * (resume) the saved unfinished piece with its undo log.
 */
export function startPattern(id: string, opts: { resume?: boolean } = {}): void {
  const p = patterns[id];
  if (!p) return;
  const saved = opts.resume ? useProgress.getState().records[id]?.piece : null;
  useHoop.getState().set({
    source: 'pattern',
    patternId: id,
    fabric: p.fabric,
    fabricColor: p.fabricColor,
    hoopDiameterMm: p.hoopDiameterMm,
  });
  session.load('pattern', p.fabric, 0); // also when it is the same piece again (Try again)
  if (saved) session.resume(saved, useProgress.getState().records[id]?.history ?? null);
  camera.jumpTo({ zoom: 1, focus: { x: 0, y: 0 } });
  useHoop.setState({ zoom: 1, focus: { x: 0, y: 0 } });
  designLayer.setHoop(p.hoopDiameterMm);
  useGame.getState().set({ feedbackOpen: false, verdictOpen: false, feedbackStep: null });
  useApp.getState().set({ screen: 'stitch' });
}

/** Back to the gallery. The piece is saved, so nothing is lost. */
export async function leavePattern(): Promise<void> {
  await saveProgress();
  useGame.getState().set({ feedbackOpen: false, verdictOpen: false });
  useApp.getState().set({ screen: 'gallery' });
}

/** Clear a pattern's unfinished piece (keeping its best result), after asking. True if cleared. */
export async function startOver(id: string): Promise<boolean> {
  const ok = await askConfirm({
    title: 'Start over?',
    body: 'Your saved stitching on this piece will be cleared. Your best result stays.',
    confirm: 'Start over',
    danger: true,
  });
  if (!ok) return false;
  await putProgress(id, { piece: null, history: null, progress: 0 });
  return true;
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
  // Finished: keep the best result, and clear the unfinished piece and its undo log.
  clearTimeout(saveTimer);
  const id = useHoop.getState().patternId;
  const p = patterns[id];
  if (p && useHoop.getState().source === 'pattern') {
    const r = evaluate(p, session.engine.piece);
    const best = useProgress.getState().records[id]?.best;
    await putProgress(id, {
      piece: null,
      history: null,
      progress: 0,
      best:
        best && best.total >= r.total
          ? best
          : {
              total: r.total,
              verdict: r.verdict,
              perfectTechnique: r.perfectTechnique,
              finishedAt: new Date().toISOString(),
            },
    });
  }
  useGame.getState().set({ feedbackOpen: false, verdictOpen: true });
}

// ---------------------------------------------------------------------------------------------
// Saving progress

let saveTimer = 0;

async function putProgress(id: string, patch: Partial<Progress>): Promise<void> {
  const prev = useProgress.getState().records[id];
  await useProgress.getState().put({
    patternId: id,
    piece: null,
    history: null,
    progress: 0,
    best: null,
    ...prev,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}

/** Save the unfinished piece in the hoop now (nothing in progress is saved as nothing). */
export async function saveProgress(): Promise<void> {
  clearTimeout(saveTimer);
  const { source, patternId } = useHoop.getState();
  const p = patterns[patternId];
  if (!p || source !== 'pattern' || useGame.getState().verdictOpen) return;
  const piece = structuredClone(session.engine.piece) as Piece;
  const history = session.engine.exportHistory();
  // Opening a piece already records a thread and a stitch type; it counts as started once stitched.
  const started = session.hasStitches();
  await putProgress(patternId, {
    piece: started ? piece : null,
    history: started ? history : null,
    progress: started ? evaluate(p, piece).progress : 0,
  });
}

// A moment after every change while stitching a pattern (not while a piece is only being opened).
session.onEvent((e) => {
  if (e.kind === 'previewThreads') return;
  if (useHoop.getState().source !== 'pattern' || useApp.getState().screen !== 'stitch') return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveProgress(), tuning.autosaveMs);
});
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => void saveProgress());
