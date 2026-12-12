import { RandomPhotoRow } from "../components/search/api";
import { RemixStrategy } from "./slideshowAmbient";

// One shown slide: the seed photo plus any remix companions and the strategy
// that produced them. vectorScore is captured asynchronously for vector
// strategies (similar / juxtapose) and drives the "94% match" badge.
export type NavigationEntry = {
  seed: RandomPhotoRow;
  companions: RandomPhotoRow[];
  strategy: RemixStrategy | null;
  vectorScore?: number | null;
};

// The single source of truth for what is on screen: the history of shown
// slides plus a cursor. The current slide is history[index]; everything the
// page renders (seed, companions, strategy, score, can-go-back) derives from
// this, so there is no parallel current-slide state to keep in sync.
export type SlideshowHistoryState = {
  history: NavigationEntry[];
  index: number;
};

// A kiosk can advance for weeks. Keep enough history for backtracking while
// bounding the number of retained slides and the work needed for each advance.
export const MAX_SLIDESHOW_HISTORY = 256;

export const initialHistoryState = (): SlideshowHistoryState => ({
  history: [],
  index: -1,
});

export type HistoryAction =
  // Forward advance: drop any forward history, append the new slide, point at it.
  | { type: "commit"; entry: NavigationEntry }
  // History navigation (Previous / Next replay): just move the cursor.
  | { type: "goTo"; index: number }
  // Async vector remix resolved: attach companions + score to the matching slide.
  | {
      type: "patchEntry";
      entry: NavigationEntry;
      companions: RandomPhotoRow[];
      vectorScore: number | null;
    }
  // Remix toggled off: collapse the current slide to its lone seed.
  | { type: "clearCurrentRemix" }
  // Pool refetched: start over.
  | { type: "reset" }
  // Switched into similar mode: reset history to just the current seed.
  | { type: "replaceSingle"; seed: RandomPhotoRow };

export const advanceHistory = (
  state: SlideshowHistoryState,
  action: HistoryAction,
): SlideshowHistoryState => {
  switch (action.type) {
    case "commit": {
      const start = Math.max(0, state.index + 2 - MAX_SLIDESHOW_HISTORY);
      const history = [...state.history.slice(start, state.index + 1), action.entry];
      return { history, index: history.length - 1 };
    }
    case "goTo": {
      return { ...state, index: action.index };
    }
    case "patchEntry": {
      // A repeated photograph and a slide whose remix was cleared both
      // have the same path as the original request, but are different entries.
      const target = state.index;
      const current = state.history[target];
      if (current !== action.entry) return state;
      const history = state.history.slice();
      history[target] = {
        ...current,
        companions: action.companions,
        vectorScore: action.vectorScore,
      };
      return { ...state, history };
    }
    case "clearCurrentRemix": {
      const current = state.history[state.index];
      if (state.index < 0 || !current) {
        return state;
      }
      const history = state.history.slice();
      history[state.index] = {
        ...current,
        companions: [],
        strategy: null,
        vectorScore: null,
      };
      return { ...state, history };
    }
    case "reset": {
      return initialHistoryState();
    }
    case "replaceSingle": {
      return {
        history: [{ seed: action.seed, companions: [], strategy: null }],
        index: 0,
      };
    }
  }
};

// --- Derived selectors (pure) -------------------------------------------

export const currentEntry = (state: SlideshowHistoryState): NavigationEntry | null =>
  state.index >= 0 ? (state.history[state.index] ?? null) : null;

export const canGoBack = (state: SlideshowHistoryState): boolean => state.index > 0;

export const hasForwardEntry = (state: SlideshowHistoryState): boolean =>
  state.index < state.history.length - 1;

export const upcomingSeed = (state: SlideshowHistoryState): RandomPhotoRow | null =>
  hasForwardEntry(state) ? (state.history[state.index + 1]?.seed ?? null) : null;

/** The photograph a backward drag is heading towards. */
export const previousSeed = (state: SlideshowHistoryState): RandomPhotoRow | null =>
  canGoBack(state) ? (state.history[state.index - 1]?.seed ?? null) : null;
