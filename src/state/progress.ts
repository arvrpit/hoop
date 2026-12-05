// The learning game's saved progress (SPEC §14, 2026-12-05): one record per pattern, kept in this
// browser. An unfinished piece is saved with its undo log, so Continue picks up exactly where you
// left off, undo included; finishing clears it and keeps your best result. If storage is
// unavailable the game still works, it just can't remember.
import { create } from 'zustand';
import type { EngineHistory } from '../model/stitchEngine';
import type { Piece } from '../model/types';
import { idb } from './idb';

export interface Best {
  total: number; // out of 30
  verdict: string;
  perfectTechnique: boolean;
  finishedAt: string;
}

export interface Progress {
  patternId: string;
  piece: Piece | null; // the unfinished piece (null: nothing in progress)
  history: EngineHistory | null; // its undo and redo stacks
  progress: number; // 0–1, how much of it is stitched
  updatedAt: string;
  best: Best | null; // best finished result
}

interface ProgressState {
  records: Record<string, Progress>;
  status: 'loading' | 'ready' | 'unavailable';
  refresh: () => Promise<void>;
  put: (rec: Progress) => Promise<void>;
}

export const useProgress = create<ProgressState>((set, get) => ({
  records: {},
  status: 'loading',
  refresh: async () => {
    try {
      const all = await idb<Progress[]>('progress', 'readonly', (s) => s.getAll() as IDBRequest<Progress[]>);
      set({ records: Object.fromEntries(all.map((r) => [r.patternId, r])), status: 'ready' });
    } catch {
      set({ status: 'unavailable' });
    }
  },
  put: async (rec) => {
    set({ records: { ...get().records, [rec.patternId]: rec } }); // the gallery shows it at once
    try {
      await idb('progress', 'readwrite', (s) => s.put(rec));
      if (get().status !== 'ready') set({ status: 'ready' });
    } catch {
      set({ status: 'unavailable' });
    }
  },
}));

void useProgress.getState().refresh();
