import { RandomPhotoRow } from "../components/search/api";
import { RemixStrategy, VECTOR_REMIX_STRATEGIES } from "./slideshowAmbient";
import { clipPathOf } from "./videoScenePath";

// Pure decision cores for the slideshow's remix slides. The async embeddings
// fetch, the stale guard and all setState / history-entry patching stay in the
// component; these encode the branching and the result→pool mapping so they
// are unit-tested independently of React.

export type RemixPlan =
  | { kind: "none" }
  | {
      kind: "vector";
      strategy: RemixStrategy;
      count: number;
      isAntiSimilar: boolean;
    }
  | { kind: "sync"; strategy: RemixStrategy; count: number };

// The forced choice belongs to this advance alone. Inject the rollers so
// tests can reproduce the layout and strategy without relying on chance.
export const decideRemixPlan = (input: {
  allowRemix: boolean;
  forced: boolean;
  remixEnabled: boolean;
  vectorReady: boolean;
  probability: number;
  rollLayoutCount: () => number;
  decideCount: (probability: number) => number;
  rollStrategy: () => RemixStrategy;
}): RemixPlan => {
  if (!input.allowRemix || !(input.forced || input.remixEnabled)) {
    return { kind: "none" };
  }

  // Forced ("Remix now" / drag-up) bypasses the remix-vs-no-remix dice but
  // shares the same layout-size distribution as organic remixes.
  const count = input.forced ? input.rollLayoutCount() : input.decideCount(input.probability);
  if (count <= 0) {
    return { kind: "none" };
  }

  const strategy = input.rollStrategy();

  // A EmbeddingGemma 2-backed strategy resolves via the async embeddings fetch — but
  // only when embeddings are ready; otherwise fall through to the sync filter
  // chain (which ignores the vector strategy and walks to the best available).
  if (VECTOR_REMIX_STRATEGIES.has(strategy) && input.vectorReady) {
    return {
      kind: "vector",
      strategy,
      count,
      isAntiSimilar: strategy === "juxtapose",
    };
  }

  return { kind: "sync", strategy, count };
};

// Reconcile a similar-results page against the in-memory pool: take the first
// `desiredCount` results that exist in the pool (preserving result order), and
// capture the top candidate's similarity for the "% match" badge. The score
// comes from data[0] (the top match), NOT the first pool-matched row — the two
// differ when the top result isn't in the current pool.
export const mapVectorRemixResult = (input: {
  resultData: ReadonlyArray<{ path: string; similarity?: number | null }>;
  pool: RandomPhotoRow[];
  desiredCount: number;
}): { companions: RandomPhotoRow[]; topSimilarity: number | null } => {
  const companions: RandomPhotoRow[] = [];
  for (const item of input.resultData) {
    if (companions.length >= input.desiredCount) {
      break;
    }
    // A result may be one minute of a long clip; the pool holds the clip, and
    // a clip is a companion once however many of its moments matched.
    const path = clipPathOf(item.path);
    const match = input.pool.find((photo) => photo.path === path);
    if (match && !companions.includes(match)) {
      companions.push(match);
    }
  }

  return {
    companions,
    topSimilarity: input.resultData[0]?.similarity ?? null,
  };
};

/**
 * Similar mode's queue from a page of similar results.
 *
 * A result may be one minute of a long clip: it stands for the clip, taken
 * from the pool when the pool holds it (a moment's own row has no text, place
 * or colours), and a clip is queued once however many of its moments matched.
 * Each row keeps its media kind — dropping it was why a clip never played in
 * similar mode. Rows outside the album filter, or shown recently, are left out.
 */
export const toSimilarQueueRows = (input: {
  results: ReadonlyArray<RandomPhotoRow>;
  pool: ReadonlyArray<RandomPhotoRow>;
  filter: string | null | undefined;
  restrictToPool?: boolean;
  recent: ReadonlyArray<string>;
}): RandomPhotoRow[] => {
  const queued = new Set<string>();
  const rows: RandomPhotoRow[] = [];
  const poolByPath = new Map(input.pool.map((photo) => [photo.path, photo]));
  for (const candidate of input.results) {
    const path = clipPathOf(candidate.path);
    if (queued.has(path)) continue;
    if (input.filter && !path.startsWith(`../albums/${input.filter}/`)) continue;
    if (input.recent.includes(path)) continue;
    queued.add(path);
    const pooled = poolByPath.get(path);
    if (input.restrictToPool && !pooled) continue;
    if (pooled && path !== candidate.path) {
      rows.push(pooled);
      continue;
    }
    // A clip's date and place are not in its EXIF text: they ride on the row,
    // so a row rebuilt without them lost its date line and its map. The pool's
    // copy fills in whatever the result did not bring.
    const capturedAtLocal = candidate.capturedAtLocal ?? pooled?.capturedAtLocal;
    const captureOffset = candidate.captureOffset ?? pooled?.captureOffset;
    const latDeg = candidate.latDeg ?? pooled?.latDeg;
    const lngDeg = candidate.lngDeg ?? pooled?.lngDeg;
    rows.push({
      path,
      exif: candidate.exif,
      geocode: candidate.geocode,
      // Carry colours through: the next slide's remix uses the dominant
      // colour of its seed, so dropping this silently disabled the
      // dominant-colour remix strategy in similar mode.
      ...(candidate.colors !== undefined ? { colors: candidate.colors } : {}),
      ...(candidate.mediaKind !== undefined ? { mediaKind: candidate.mediaKind } : {}),
      ...(candidate.durationSeconds !== undefined
        ? { durationSeconds: candidate.durationSeconds }
        : {}),
      ...(capturedAtLocal !== undefined ? { capturedAtLocal } : {}),
      ...(captureOffset !== undefined ? { captureOffset } : {}),
      ...(latDeg !== undefined ? { latDeg } : {}),
      ...(lngDeg !== undefined ? { lngDeg } : {}),
    });
  }
  return rows;
};
