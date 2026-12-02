/**
 * What the right-hand side of Today shows, as one small state machine.
 *
 *   picker ──choose──▶ writer ──saved──▶ saved ──rated, then a pause──▶ done
 *     ▲                  │                  │                             │
 *     └──────back────────┘                  └──choose an open question──▶ writer
 *   done ──"Read today's entries"──▶ review ──back──▶ done
 *   done ──"Answer another"──▶ picker
 *
 * The reducer only decides what is shown. Talking to the server is done by
 * the hooks next to it (useChooseQuestion, useSaveEntry, useRating).
 */
import type { Analysis, WeightChange, ZoneId } from '../../lib/types.ts';

export type Phase = 'picker' | 'writer' | 'saved' | 'done' | 'review';
export type Rating = 'up' | 'down';

/** The entry that was just saved, as the "saved" card shows it. */
export interface SavedEntry {
  id: string; // the question's promptShownId
  zone: ZoneId;
  text: string;
  at: string;
  analysis: Analysis;
}

export interface TodayView {
  phase: Phase;
  /** the question being written (phase "writer") */
  active: string | null;
  /** the entry just saved (phase "saved") */
  saved: SavedEntry | null;
  /** the line under the chart after saving */
  change: WeightChange | null;
  rating: Rating | null;
  /** "Why this question?" is open */
  explain: boolean;
  /** the "done" card has just appeared (plays its arrival animation) */
  arrive: boolean;
}

export type TodayAction =
  | { type: 'loaded'; active: string | null; anyAnswered: boolean }
  | { type: 'choose'; id: string }
  | { type: 'back' }
  | { type: 'saved'; saved: SavedEntry; change: WeightChange | null }
  | { type: 'rated'; rating: Rating }
  | { type: 'dayDone' }
  | { type: 'review' }
  | { type: 'closeReview' }
  | { type: 'another' }
  | { type: 'toggleExplain' }
  | { type: 'hideExplain' };

export const initialView: TodayView = {
  phase: 'picker',
  active: null,
  saved: null,
  change: null,
  rating: null,
  explain: false,
  arrive: false,
};

export function todayReducer(state: TodayView, action: TodayAction): TodayView {
  switch (action.type) {
    case 'loaded':
      if (action.active) return { ...initialView, phase: 'writer', active: action.active };
      return { ...initialView, phase: action.anyAnswered ? 'done' : 'picker' };
    case 'choose':
      return { ...initialView, phase: 'writer', active: action.id };
    case 'back':
      return { ...initialView, phase: 'picker' };
    case 'saved':
      return { ...initialView, phase: 'saved', saved: action.saved, change: action.change };
    case 'rated':
      return state.phase === 'saved' ? { ...state, rating: action.rating } : state;
    case 'dayDone':
      // only if the person is still looking at the rated entry
      return state.phase === 'saved' ? { ...state, phase: 'done', saved: null, arrive: true } : state;
    case 'review':
      return { ...state, phase: 'review', arrive: false };
    case 'closeReview':
      return { ...state, phase: 'done' };
    case 'another':
      return { ...initialView, phase: 'picker' };
    case 'toggleExplain':
      return { ...state, explain: !state.explain };
    case 'hideExplain':
      return { ...state, explain: false };
    default:
      return state;
  }
}
