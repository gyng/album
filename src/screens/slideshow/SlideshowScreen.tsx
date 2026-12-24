import {
  DEFAULT_OVERLAY,
  knownOverlay,
  OVERLAY_STORAGE_KEY,
  overlayParams,
  readStoredOverlay,
  type SlideshowOverlaySettings,
} from "../../util/slideshowOverlay";
import { anniversaryPhotos } from "../../util/slideshowAnniversary";
import { SlideshowPresets } from "../../components/slideshow/SlideshowPresets";
import { presetQuery } from "../../util/slideshowPresets";
import { SlideshowFilmstrip } from "../../components/slideshow/SlideshowFilmstrip";
import { Button } from "../../components/ui/Button";
import { Icon } from "../../components/ui/Icon";
import { AppLink as Link } from "../../components/platform";
import React, { useEffect, useCallback } from "react";
import {
  useDatabase,
  useEmbeddingsDatabase,
  refreshDatabasePair,
  type DatabasePair,
} from "../../components/database/useDatabase";
import { usePublicConfig } from "../../components/platform";
import { useSlideshowRuntimeHealth } from "../../components/useSlideshowRuntimeHealth";
import type { PhotoBlock } from "../../services/types";
import {
  fetchSlideshowPhotos,
  fetchRandomPhoto,
  fetchSimilarResults,
  fetchSemanticResults,
  RandomPhotoRow,
} from "../../components/search/api";
import {
  isEmbeddingWorkerSlowStart,
  isEmbeddingWorkerUnavailable,
} from "../../components/search/embeddingWorkerClient";
import { encodeSearchText } from "../../components/search/textEmbeddings";
import { ProgressBar } from "../../components/ProgressBar";
import styles from "../../components/slideshow/SlideshowShared.module.css";
import commonStyles from "../../styles/common.module.css";
import { ThemeToggle } from "../../components/ThemeToggle";
import { useLocalStorage } from "usehooks-ts";
import { SlideshowLayer, type LayerDrag } from "../../components/slideshow/SlideshowLayer";
import { isPlayableClipPath } from "../../util/videoScenePath";
import { Seo } from "../../components/Seo";
import { buildCollectionPageJsonLd, formatPageTitle } from "../../lib/seo";
import { getPhotoAltText } from "../../lib/alt";
import { navigateTo, reloadCurrentPage, replaceLocation } from "../../util/navigate";
import { isRealMouseMove, markAutomaticReload } from "../../util/slideshowBoot";
import {
  finishStalledSlideshowReveal,
  pairLayerFades,
  scheduleSlideshowFrame,
  settleLayerOpacity,
} from "../../util/slideshowFrame";
import {
  chooseRecentSlideshowPhoto,
  readRecentSlideshowUrls,
} from "../../util/recentSlideshowPhotos";
import { handleSlideshowKeyboardShortcut } from "../../util/slideshowKeyboard";
import {
  advanceQueued,
  avoidBoundaryRepeat,
  computePoolStats,
  createRandomQueueState,
  EMPTY_POOL_STATS,
  getSlideshowPhotoSrc,
  peekNextQueued,
  PoolStats,
  RandomQueueState,
  resetRandomQueue,
  shufflePhotos,
  weightedShufflePhotos,
} from "../../util/slideshowQueue";
import {
  decideRemixCompanionCount,
  pickRemixCompanions,
  rollRemixLayoutCount,
  rollRemixStrategy,
  timeAwareShufflePhotos,
} from "../../util/slideshowAmbient";
import { BUILD_METADATA, BUILD_VERSION } from "../../lib/buildVersion";
import { useWakeLock } from "../../components/useWakeLock";
import { useControlsAutoHide } from "../../components/useControlsAutoHide";
import { useSlideshowCadence } from "../../components/useSlideshowCadence";
import { watchSlideMedia } from "./watchSlideMedia";
import {
  buildSlideSnapshot,
  CrossfadeLayer,
  pushLayer,
  removeLayer,
  revealLayers,
  waitingForFade,
  SlideCell,
  slideKeyOf,
} from "../../util/slideshowCrossfade";
import {
  type NavigationEntry,
  advanceHistory,
  canGoBack,
  currentEntry,
  hasForwardEntry,
  initialHistoryState,
  previousSeed,
  upcomingSeed,
} from "../../util/slideshowHistory";
import { SlideshowToolbar } from "../../components/slideshow/SlideshowToolbar";
import { SlideshowBottomBar } from "../../components/slideshow/SlideshowBottomBar";
import { SlideshowDragPreview } from "../../components/slideshow/SlideshowDragPreview";
import { decideBuildUpdate, decideDbUpdateAction } from "../../util/kioskRefresh";
import { fetchWithDeadline } from "../../util/fetchWithDeadline";
import { copyToClipboard } from "../../util/copyToClipboard";
import {
  decideRemixPlan,
  mapVectorRemixResult,
  toSimilarQueueRows,
} from "../../util/slideshowRemix";
import {
  BINDINGS_STORAGE_KEY,
  DEFAULT_BINDINGS,
  knownBindings,
  type Touch,
  touchForControls,
} from "../../util/slideshowBindings";
import {
  HOLD_TO_PAUSE_MS,
  TAP_MAX_DRIFT_PX,
  DEFAULT_GESTURE_THRESHOLDS,
  resolveDragOffset,
  resolvePointerMove,
  resolvePointerUpAction,
  dragTurnsSlide,
  type GestureAction,
  type GestureHint,
  swipeAction,
} from "../../util/slideshowGesture";
import { decidePoolReloadAction } from "../../util/slideshowPoolReload";
import {
  applySlideshowUrlState,
  buildSlideshowDiagnosticsHref,
  buildSlideshowPermalink,
  parseSlideshowSearchParams,
  readStoredSlideshowMode,
  SlideshowMode,
  stripAppliedSlideshowParams,
} from "../../util/slideshowUrl";
import { SlideshowClipChip } from "../../components/slideshow/SlideshowClipChip";
import { useClipPlayback } from "./useClipPlayback";
import {
  advanceUserNavCount,
  clampTopicProgress,
  decideTopicSeed,
  chooseTopicPhoto,
  mapTopicSeedResults,
  TOPIC_MATCH_LIMIT,
  isDeferredTopicStale,
  isSeedCurrent,
  isTopicActive,
  isTopicSeedStale,
  normaliseTopic,
  shouldAbortPendingTopicOnEmbeddingsError,
  shouldEnableTopicEmbeddings,
  SlideChangeSource,
  TOPIC_EMBEDDINGS_UNAVAILABLE_MESSAGE,
  TopicSnapshot,
} from "../../util/slideshowTopic";
import {
  isModifiedClick,
  isSlideshowShellStateMessage,
  shellRedirectForStandalone,
  SLIDESHOW_EXIT_MESSAGE,
  SLIDESHOW_NAVIGATE_MESSAGE,
  SLIDESHOW_RUNTIME_STATE_MESSAGE,
  SLIDESHOW_WAKE_REQUEST_MESSAGE,
  type SlideshowShellWakeState,
} from "../../util/slideshowShell";

// Stable empty companions array so the derived current-slide companions keep a
// constant identity across renders for a non-remix slide (memo/dep stability).
const EMPTY_COMPANIONS: RandomPhotoRow[] = [];
const DATABASE_RETRY_MS = 30_000;
const VERSION_POLL_MS = 300000;
// Backstop hard-reload interval. Was 24h, which was killing the wake lock
// daily on iPad PWA installs (Safari requires a user gesture to re-acquire).
// 7 days is the "something is definitely broken if we got here" failsafe.
// The version-manifest poll handles real build updates without a reload.
const FALLBACK_RELOAD_MS = 7 * 86400000;
// How often to HEAD-check the search DB for changes. Cheap (a few hundred
// bytes per request), so 10 minutes is plenty responsive for a sideboard
// without being chatty.
const DB_POLL_MS = 600000;
// The cross-fade's own length (`--fade-duration`, --t-medium): a clip's sound
// fades with its picture.
const CROSSFADE_MS = 250;
const useSafeLayoutEffect = typeof window === "undefined" ? useEffect : React.useLayoutEffect;

type FullscreenDocument = Document & {
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenElement?: Element | null;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type VersionManifest = {
  buildVersion?: string;
  builtAt?: string;
  gitSha?: string | null;
};

type SearchDbVersion = {
  raw: string;
  label: string;
  title: string;
};

export const formatSearchDbVersion = (response: Response): SearchDbVersion | null => {
  const etag = response.headers.get("etag");
  const lastModified = response.headers.get("last-modified");
  if (lastModified) {
    const date = new Date(lastModified);
    if (!Number.isNaN(date.getTime())) {
      return {
        raw: etag ?? lastModified,
        label: `data ${date.toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
        })} ${date.toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        })}`,
        title: `Photo database last modified ${date.toLocaleString("en-GB")}. Tap to check again.`,
      };
    }
  }

  if (!etag) {
    return null;
  }

  const cleaned = etag.replace(/^W\//, "").replace(/^"|"$/g, "");
  const shortVersion = cleaned.length > 12 ? `${cleaned.slice(0, 12)}...` : cleaned;
  return {
    raw: etag,
    label: `data ${shortVersion}`,
    title: `Photo database version ${cleaned}. Tap to check again.`,
  };
};

const CONTROLS_TOUCH: Record<Touch, string> = {
  tap: "Tap",
  tapLeft: "Tap the left side",
  hold: "Press and hold",
  swipeLeft: "Swipe left",
  swipeRight: "Swipe right",
  swipeUp: "Swipe up",
  swipeDown: "Swipe down",
};

// Touch and pen pointers behave the same for this page's gesture model:
// progress visuals, tap zones, click suppression. Mouse is handled separately.
export const isTouchOrPen = (pointerType: string): boolean =>
  pointerType === "touch" || pointerType === "pen";

export const remapSlideshowPeek = (progress: number): number =>
  Math.max(0, (progress - 0.65) / 0.35);

const SlideshowScreen = () => {
  const [managedCodeReload, setManagedCodeReload] = React.useState(false);
  const [shellWakeLock, setShellWakeLock] = React.useState<SlideshowShellWakeState | null>(null);
  // When the hosting shell started, once it tells us. Null while unhosted or
  // before the first shell-state message arrives.
  const [shellSessionStart, setShellSessionStart] = React.useState<number | null>(null);

  // The static server cannot know whether this document will run in the PWA
  // shell's iframe. Start with the matching false snapshot, then resolve it in
  // a layout effect so child passive effects (notably wake-lock acquisition)
  // see the correct managed state before they run.
  useSafeLayoutEffect(() => {
    setManagedCodeReload(
      window.parent !== window && new URLSearchParams(window.location.search).get("shell") === "1",
    );
  }, []);

  // An installed web app keeps the launch address it was installed with, so an
  // older install still opens this route top-level — where a new build reloads
  // the whole document and the wake lock goes with it. Hand it to the shell,
  // which updates its child and keeps the lock.
  useSafeLayoutEffect(() => {
    const redirect = shellRedirectForStandalone({
      isTopLevel: window.parent === window,
      isStandalone:
        (typeof window.matchMedia === "function" &&
          window.matchMedia("(display-mode: standalone)").matches) ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
      search: window.location.search,
    });
    if (redirect) replaceLocation(redirect);
  }, []);

  useEffect(() => {
    if (!managedCodeReload) {
      return;
    }
    const handleShellState = (event: MessageEvent) => {
      if (
        event.origin === window.location.origin &&
        event.source === window.parent &&
        isSlideshowShellStateMessage(event.data)
      ) {
        setShellWakeLock({
          isSupported: event.data.isSupported,
          isActive: event.data.isActive,
        });
        if (typeof event.data.sessionStart === "number") {
          setShellSessionStart(event.data.sessionStart);
        }
      }
    };
    window.addEventListener("message", handleShellState);
    window.parent.postMessage(
      {
        type: SLIDESHOW_RUNTIME_STATE_MESSAGE,
        buildVersion: BUILD_VERSION,
        search: window.location.search,
      },
      window.location.origin,
    );
    return () => window.removeEventListener("message", handleShellState);
  }, [managedCodeReload]);

  return (
    <Slideshow
      managedCodeReload={managedCodeReload}
      shellWakeLock={shellWakeLock}
      shellSessionStart={shellSessionStart}
    />
  );
};

export const Slideshow: React.FC<{
  disabled?: boolean;
  managedCodeReload?: boolean;
  shellWakeLock?: SlideshowShellWakeState | null;
  shellSessionStart?: number | null;
}> = (props) => {
  const { searchDatabaseUrl, searchEmbeddingsDatabaseUrl, siteOrigin } = usePublicConfig();
  // The server and first hydration render use the unmanaged UI snapshot. Keep
  // shell-owned external lifecycles disabled immediately in the browser,
  // though, so the frame cannot start a competing code poll or wake lock before
  // the wrapper's layout-effect state update lands.
  const delegateShellLifecycleImmediately =
    !!props.managedCodeReload ||
    (typeof window !== "undefined" &&
      window.parent !== window &&
      new URLSearchParams(window.location.search).get("shell") === "1");
  const [refreshedCatalogue, setRefreshedCatalogue] = React.useState<DatabasePair | null>(null);
  const databaseState = useDatabase(refreshedCatalogue?.database);
  const [loadedDatabase, progress] = databaseState;
  const database = refreshedCatalogue?.database ?? loadedDatabase;
  const hasDatabase = database !== null;
  const {
    ref: wakeLockRef,
    isSupported: isWakeLockSupported,
    isActive: isWakeLockActive,
    acquire: tryAcquireWakeLock,
  } = useWakeLock(!!props.disabled || delegateShellLifecycleImmediately);
  const [searchDbVersion, setSearchDbVersion] = React.useState<SearchDbVersion | null>(null);
  const [isCheckingSearchDbVersion, setIsCheckingSearchDbVersion] = React.useState(false);
  const refreshVectorsRef = React.useRef(false);
  const dbCheckInFlightRef = React.useRef(false);
  const dbCheckControllerRef = React.useRef<AbortController | null>(null);
  const catalogueMountedRef = React.useRef(true);
  useEffect(() => {
    catalogueMountedRef.current = true;
    return () => {
      catalogueMountedRef.current = false;
      dbCheckControllerRef.current?.abort();
    };
  }, []);
  const databaseError = databaseState[3];
  const retryDatabase = databaseState[4];
  const buildVersionRef = React.useRef<string>(BUILD_VERSION);
  // When this document started playing, used as the session age when no shell
  // is hosting it (the shell's own start wins when there is one).
  const [runtimeStartedAt] = React.useState(Date.now);
  // Tracks the search DB's Last-Modified / ETag so we can detect a
  // re-indexed DB without a full page reload. Initialised to null and seeded
  // by the first successful HEAD response so the *first* poll never triggers
  // a refresh (otherwise we'd reload on every cold start).
  const lastDbVersionRef = React.useRef<string | null>(null);
  // The version an in-place refresh is trying to reach. Held here (not written
  // straight to lastDbVersionRef) until the reload actually lands, so a failed
  // refresh is retried on the next poll rather than recorded as already handled.
  const pendingDbVersionRef = React.useRef<string | null>(null);
  const isFullscreenActiveRef = React.useRef(false);
  // Mirror of the `filter` state used by the DB-update poll, which is
  // declared *above* the `filter` state — using a ref sidesteps the hoist
  // ordering without forcing a structural re-shuffle.
  const filterRef = React.useRef<string | undefined>(undefined);
  const initialPhotoPathRef = React.useRef<string | null>(null);
  const randomSimilarRequestedRef = React.useRef(false);
  const pendingAdvanceRef = React.useRef<symbol | null>(null);
  const similarQueueLastPathRef = React.useRef<string | undefined>(undefined);
  // Topic seeding state. `topic` drives the toolbar chip; the snapshot ref
  // remembers the pre-topic mode so a dismiss restores it exactly.
  const [topic, setTopic] = React.useState<string | null>(null);
  const [topicBusy, setTopicBusy] = React.useState(false);
  const [topicError, setTopicError] = React.useState<string | null>(null);
  // A topic submitted while the embeddings DB is still downloading is held here
  // rather than fetched against the fallback search.sqlite (which has no
  // embeddings table in production) — it is re-run once the DB arrives.
  const [topicAwaitingEmbeddings, setTopicAwaitingEmbeddings] = React.useState(false);
  // Cold-model download / encode progress (0–100) surfaced in the busy chip.
  const [topicProgress, setTopicProgress] = React.useState<number | null>(null);
  const topicSnapshotRef = React.useRef<TopicSnapshot | null>(null);
  const topicMatchesRef = React.useRef<Array<{ path: string }> | null>(null);
  // An unconsumed `topic=` URL seed waiting for the pool and embeddings DB to
  // load, or null once consumed. `text` is the topic; `preserveCurrentPhoto`
  // records whether the initial URL also carried a `photo=` permalink, so the
  // seed activates but preserves the pinned slide rather than jumping to the
  // best match. A non-null value also pins the embeddings-DB enablement so a
  // shared topic frame can load the model it needs.
  const [pendingInitialTopic, setPendingInitialTopic] = React.useState<{
    text: string;
    preserveCurrentPhoto: boolean;
  } | null>(null);
  // A topic deferred until the embeddings DB is ready; the retry effect re-runs
  // it once the DB lands. `isInitial` marks a deferred one-shot `topic=` URL
  // seed so its abandonment can strip the orphaned URL param.
  const pendingTopicRef = React.useRef<{
    text: string;
    preserveCurrentPhoto: boolean;
    isInitial: boolean;
    modeAtDefer: SlideshowMode;
  } | null>(null);
  // Monotonic token bumped on every topic submit / dismiss, and a running count
  // of USER navigations (manual next/previous, gesture, keyboard, history
  // replay) — together they let a landed async seed detect that a newer topic, a
  // mode change, or a user-initiated slide change superseded it. The count keys
  // on user INTENT, not on every commit: app-driven advances (cadence timer,
  // pool reloads, the seed's own commit) must not burn a topic the user just
  // typed.
  const topicSeedTokenRef = React.useRef(0);
  const userNavCountRef = React.useRef(0);
  // Mirror of the embeddings-DB load error, read inside the topic submit without
  // re-creating the callback when it toggles.
  const embeddingsErrorRef = React.useRef<Error | null>(null);
  // The embeddings-DB error object that was present when a topic was DEFERRED to
  // wait on the DB (and retryEmbeddings() fired). The abort effect compares
  // identity against this so the STALE error that triggered the retry does not
  // insta-kill the fresh deferral in the same commit — only a genuinely NEW
  // failure that arrives afterwards aborts the wait.
  const errorAtDeferralRef = React.useRef<Error | null>(null);

  // Check for a new build manifest we control and reload when one is detected.
  useEffect(() => {
    if (delegateShellLifecycleImmediately) {
      return;
    }

    const lifetime = new AbortController();
    let checking = false;
    const checkForNewBuild = async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await fetchWithDeadline("/version.json", {
          cache: "no-store",
          signal: lifetime.signal,
        });
        if (!response.ok) {
          return;
        }
        const manifest = (await response.json()) as VersionManifest;
        if (
          !lifetime.signal.aborted &&
          decideBuildUpdate(manifest.buildVersion, buildVersionRef.current)
        ) {
          markAutomaticReload();
          reloadCurrentPage();
        }
      } catch (error) {
        if (!lifetime.signal.aborted) console.error(error);
      } finally {
        checking = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkForNewBuild();
      }
    };
    const handleOnline = () => {
      void checkForNewBuild();
    };

    void checkForNewBuild();
    const id = setInterval(() => {
      if (navigator.onLine) {
        void checkForNewBuild();
      }
    }, VERSION_POLL_MS);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnline);
    return () => {
      lifetime.abort();
      clearInterval(id);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnline);
    };
  }, [delegateShellLifecycleImmediately]);

  // Fallback hard reload for long-running kiosk sessions. Guarded by wake lock
  // and fullscreen state: if the page is actively acting as a kiosk, DON'T
  // reload, because tearing down the document releases those browser-granted
  // session states and Safari PWAs require a fresh user gesture to re-acquire.
  // The version-manifest poll above handles real build updates; this interval
  // is purely a "something is broken if we got here" safety net.
  useEffect(() => {
    if (delegateShellLifecycleImmediately) {
      return;
    }

    const id = setInterval(() => {
      if (wakeLockRef.current || isFullscreenActiveRef.current) {
        return;
      }
      markAutomaticReload();
      reloadCurrentPage();
    }, FALLBACK_RELOAD_MS);
    return () => clearInterval(id);
  }, [delegateShellLifecycleImmediately, wakeLockRef]);

  const checkForDbUpdates = useCallback(async () => {
    if (!hasDatabase || dbCheckInFlightRef.current) {
      return;
    }
    dbCheckInFlightRef.current = true;
    setIsCheckingSearchDbVersion(true);
    const controller = new AbortController();
    dbCheckControllerRef.current = controller;
    const deadline = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(searchDatabaseUrl, {
        method: "HEAD",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok || !catalogueMountedRef.current) {
        return;
      }

      const version = formatSearchDbVersion(response);
      if (!version) {
        return;
      }

      setSearchDbVersion(version);
      const action = decideDbUpdateAction({
        observedVersion: version.raw,
        lastVersion: lastDbVersionRef.current,
      });

      if (action === "none") {
        return;
      }

      if (action === "seed") {
        // First observation — record immediately so a fresh page load doesn't
        // mistake "never seen this header before" for an update.
        lastDbVersionRef.current = version.raw;
        return;
      }

      // The only remaining action is refresh-in-place. Fetch a fresh database
      // without tearing down the document, and promote this pending version
      // only after the database object identity changes.
      pendingDbVersionRef.current = version.raw;
      const catalogue = await refreshDatabasePair(
        searchDatabaseUrl,
        searchEmbeddingsDatabaseUrl,
        refreshVectorsRef.current,
      );
      if (catalogueMountedRef.current) setRefreshedCatalogue(catalogue);
    } catch (error) {
      if (catalogueMountedRef.current) console.error("DB update check failed", error);
    } finally {
      window.clearTimeout(deadline);
      dbCheckControllerRef.current = null;
      dbCheckInFlightRef.current = false;
      if (catalogueMountedRef.current) setIsCheckingSearchDbVersion(false);
    }
  }, [hasDatabase, searchDatabaseUrl, searchEmbeddingsDatabaseUrl]);

  // Periodically HEAD-poll the search DB to notice when it has been
  // re-indexed without a full page rebuild (e.g. the user updates the photo
  // pool between deploys). On change, reload the SQLite database and photo
  // pool in place so fullscreen/wake-lock sessions survive data-only updates.
  useEffect(() => {
    if (!hasDatabase) {
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkForDbUpdates();
      }
    };

    void checkForDbUpdates();
    const id = setInterval(() => {
      if (navigator.onLine) {
        void checkForDbUpdates();
      }
    }, DB_POLL_MS);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [checkForDbUpdates, hasDatabase]);

  // Promote a pending in-place-refresh version once the reloaded database has
  // actually landed (its object identity changes). Tying the "seen this
  // version" bookkeeping to refresh SUCCESS — rather than recording it up front
  // — is what lets a failed refresh be retried on the next poll.
  useEffect(() => {
    if (!database || pendingDbVersionRef.current === null) {
      return;
    }
    lastDbVersionRef.current = pendingDbVersionRef.current;
    pendingDbVersionRef.current = null;
  }, [database]);

  // Navigation history is the single source of truth for what's on screen.
  // The current slide is history[index]; currentPhotoPath and the remix
  // companions/strategy/score are DERIVED from it below, so there is no
  // parallel current-slide state to keep in sync (see util/slideshowHistory).
  const [historyState, dispatchHistory] = React.useReducer(
    advanceHistory,
    undefined,
    initialHistoryState,
  );
  // A mirror of historyState for synchronous reads inside callbacks/async
  // closures (kept current each render). Dispatches drive re-render; reads use
  // the ref so the imperative advance logic always sees the latest state.
  const historyStateRef = React.useRef(historyState);
  useSafeLayoutEffect(() => {
    historyStateRef.current = historyState;
  }, [historyState]);

  const currentSlide = currentEntry(historyState);
  const currentPhotoPath = currentSlide?.seed ?? null;
  const remixCompanions = currentSlide?.companions ?? EMPTY_COMPANIONS;
  const remixStrategy = currentSlide?.strategy ?? null;
  const remixVectorScore = currentSlide?.vectorScore ?? null;
  const canGoPrevious = canGoBack(historyState);
  const historyPosition = {
    index: historyState.index,
    total: historyState.history.length,
  };

  const randomPhotoPoolRef = React.useRef<RandomPhotoRow[]>([]);
  const getPlaybackPool = useCallback(() => {
    const matches = topicMatchesRef.current;
    return matches === null
      ? randomPhotoPoolRef.current
      : mapTopicSeedResults({ resultData: matches, pool: randomPhotoPoolRef.current }).slice(
          0,
          TOPIC_MATCH_LIMIT,
        );
  }, []);
  // Single shared queue state for random/weighted modes. Both the forward
  // advance and the preload peek consult it, so the buffered photo always
  // matches the one the next advance shows (see util/slideshowQueue).
  const randomQueueStateRef = React.useRef<RandomQueueState>(createRandomQueueState());
  const [slideshowError, setSlideshowError] = React.useState<string | null>(null);
  const [copiedPhotoLink, setCopiedPhotoLink] = React.useState(false);
  const copiedPhotoTimerRef = React.useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copiedPhotoTimerRef.current !== null) window.clearTimeout(copiedPhotoTimerRef.current);
    },
    [],
  );

  const [timeDelay, setTimeDelay] = useLocalStorage("slideshow-timedelay", 900000, {
    initializeWithValue: false,
  });
  const timeDelayRef = React.useRef(timeDelay);
  const [overlay, setOverlay] = useLocalStorage(OVERLAY_STORAGE_KEY, DEFAULT_OVERLAY, {
    initializeWithValue: false,
    deserializer: (raw) => knownOverlay(JSON.parse(raw)),
  });
  const [bindings, setBindings] = useLocalStorage(BINDINGS_STORAGE_KEY, DEFAULT_BINDINGS, {
    initializeWithValue: false,
    deserializer: (raw) => knownBindings(JSON.parse(raw)),
  });
  const [showCover, setShowCover] = useLocalStorage("slideshow-showcover", false, {
    initializeWithValue: false,
  });
  const [timeAware, setTimeAware] = useLocalStorage("slideshow-time-aware", false, {
    initializeWithValue: false,
  });
  const [remixEnabled, setRemixEnabled] = useLocalStorage("slideshow-remix", true, {
    initializeWithValue: false,
  });
  const remixEnabledRef = React.useRef(remixEnabled);
  useSafeLayoutEffect(() => {
    remixEnabledRef.current = remixEnabled;
  }, [remixEnabled]);
  // Clip playback. A clip's row in the pool is its poster frame like any other
  // photo; these four decide what its slide does with it. Clips play by
  // default, muted — an unmuted autoplay is refused by every modern browser
  // anyway, so a kiosk that never touches these still shows a moving slide —
  // and looping, so a clip keeps moving for the whole slide rather than
  // settling on its poster after a few seconds. Loop off plays it once.
  const [playClips, setPlayClips] = useLocalStorage("slideshow-play-clips", true, {
    initializeWithValue: false,
  });
  const [clipMuted, setClipMuted] = useLocalStorage("slideshow-muted", true, {
    initializeWithValue: false,
  });
  const [clipVolume, setClipVolume] = useLocalStorage("slideshow-volume", 0.5, {
    initializeWithValue: false,
  });
  const [clipLoop, setClipLoop] = useLocalStorage("slideshow-loop", true, {
    initializeWithValue: false,
  });
  // The mute toggle shared by the M key, the clip chip and the toolbar. It is
  // defined with the playback code far below; the key handler reaches it here.
  const toggleClipSoundRef = React.useRef<() => void>(() => {});
  const [poolStats, setPoolStats] = React.useState<PoolStats>(EMPTY_POOL_STATS);
  // Kiosk-extreme timing cadences (3h, 12h, 24h) are kept available but hidden
  // by default behind a "More" disclosure. Persisted so power users don't have
  // to re-expand them every session.
  const [showLongTimings, setShowLongTimings] = useLocalStorage(
    "slideshow-show-long-timings",
    false,
    { initializeWithValue: false },
  );
  // 5% per slide ≈ one remix every 20 photos. At a 15-minute cadence that's
  // a remix every ~5 hours — visible enough to register as a feature, rare
  // enough that it still feels like a surprise rather than a pattern.
  const REMIX_PROBABILITY = 0.05;

  // The cross-fade is a keyed STACK of slide layers (see util/slideshowCrossfade):
  // the newest layer fades in once decoded while older layers fade out, each a
  // stable keyed element so advancing mid-fade reverses smoothly (no flash).
  const [layers, setLayers] = React.useState<CrossfadeLayer[]>([]);

  const layersRef = React.useRef(layers);
  useSafeLayoutEffect(() => {
    layersRef.current = layers;
  }, [layers]);
  const [anniversary, setAnniversary] = React.useState(false);
  const [noAnniversaries, setNoAnniversaries] = React.useState(false);
  const [day, setDay] = React.useState(() => new Date().toDateString());
  useEffect(() => {
    if (!anniversary) return;
    const check = () => setDay(new Date().toDateString());
    check();
    const timer = window.setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [anniversary]);
  const [filter, setFilter] = React.useState<string | undefined>(undefined);
  // Mirror the filter state into the ref consumed by the DB-update poll
  // (declared earlier in the component than `filter` is).
  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);
  const recentPhotoPathsRef = React.useRef<string[]>([]);
  const [shuffleHistorySize, setShuffleHistorySize] = useLocalStorage(
    "slideshow-shuffle-history-size",
    100,
    { initializeWithValue: false },
  );
  const [slideshowMode, setSlideshowMode] = useLocalStorage(
    "slideshow-mode",
    "weighted" as SlideshowMode,
    { initializeWithValue: false },
  );
  // Synchronous mirror for reads inside the async topic seed, whose snapshot
  // must capture the mode at seed time without recreating the callback.
  const slideshowModeRef = React.useRef(slideshowMode);
  useSafeLayoutEffect(() => {
    slideshowModeRef.current = slideshowMode;
  }, [slideshowMode]);
  // When true, every new "next change at" snaps to the next aligned wall-clock
  // boundary (e.g. every :00/:15/:30/:45 for a 15-minute cadence), so the
  // slideshow stays in sync with the clock across days. Default on.
  const [alignCadence, setAlignCadence] = useLocalStorage("slideshow-align-cadence", true, {
    initializeWithValue: false,
  });
  const [hasParsedInitialUrl, setHasParsedInitialUrl] = React.useState(false);
  // Controls visibility lifecycle (coarse-pointer detection, rAF auto-hide
  // countdown, desktop show/hide + post-Hide suppression) lives in a hook;
  // destructured to the same local names the rest of this component uses.
  const {
    controlsVisible,
    showControlsHint,
    setControlsVisible,
    toolbarRef,
    isCoarsePointer,
    setIsPointerOverToolbar,
    setKeyboardFocusInControls,
    extendControlsHideDeadline,
    showControlsForDesktop,
    hideDesktopControls,
    dismissControls,
  } = useControlsAutoHide();
  const [isFullscreenSupported, setIsFullscreenSupported] = React.useState(false);
  const [isFullscreenActive, setIsFullscreenActive] = React.useState(false);
  const isSessionWakeLockSupported = props.managedCodeReload
    ? (props.shellWakeLock?.isSupported ?? false)
    : isWakeLockSupported;
  const isSessionWakeLockActive = props.managedCodeReload
    ? (props.shellWakeLock?.isActive ?? false)
    : isWakeLockActive;
  const requestSessionWakeLock = useCallback(async () => {
    if (props.managedCodeReload) {
      window.parent.postMessage({ type: SLIDESHOW_WAKE_REQUEST_MESSAGE }, window.location.origin);
      return;
    }
    await tryAcquireWakeLock();
  }, [props.managedCodeReload, tryAcquireWakeLock]);
  const [touchGestureHint, setTouchGestureHint] = React.useState<GestureHint | null>(null);
  const [touchPointerActive, setTouchPointerActive] = React.useState(false);
  const [touchArmed, setTouchArmed] = React.useState(false);
  // A hold-to-pause is in progress (finger still down): drives the paused pill.
  const [touchHoldActive, setTouchHoldActive] = React.useState(false);
  // Follow-the-finger horizontal drag on the top slide layer. While the finger
  // is down (settling=false) the offset tracks the live top layer; on release
  // it freezes onto the layer that was dragged (key) and transitions to its
  // target — 0 for a spring-back, off-screen for a committed swipe.
  const [layerDrag, setLayerDrag] = React.useState<LayerDrag | null>(null);
  // Which layer the finger is currently on. Held from the moment of contact
  // until it lifts, so the press-in is the gesture rather than a replay of it:
  // the photograph goes down when you touch it, stays down while you hold, and
  // comes back when you let go — which is the moment the next one starts
  // loading. The old dip fired *after* release and animated on its own clock,
  // so a slow tap got no answer and a quick one got an answer that had already
  // finished.
  const [pressedLayerKey, setPressedLayerKey] = React.useState<string | null>(null);
  // What changes with every finger movement — the photograph's offset, how far
  // the neighbour has come up, the pull and swipe progress — is written straight
  // to the DOM. In state, each move re-rendered the whole slideshow: about 26ms
  // a move on an iPad-class CPU against a 16ms frame, so the photograph lagged
  // the finger. React keeps the discrete parts: the hint, the arming, which
  // neighbour is uncovered and the settle.
  const stageRef = React.useRef<HTMLDivElement>(null);
  const touchAffordancesRef = React.useRef<HTMLDivElement>(null);
  const liveDragRef = React.useRef({
    x: 0,
    peekProgress: 0,
    pull: 0,
    swipe: 0,
    hint: null as typeof touchGestureHint,
    // What the drag state last rendered: null for no drag, else the neighbour
    // it uncovers. State is set only when this changes — even an updater that
    // returns the same value costs a render just after an update.
    shape: null as string | null,
  });
  const controlsVisibleRef = React.useRef(controlsVisible);
  useSafeLayoutEffect(() => {
    controlsVisibleRef.current = controlsVisible;
  }, [controlsVisible]);
  const writeLiveDrag = useCallback(() => {
    const { peekProgress, pull, swipe, hint } = liveDragRef.current;
    const visible = controlsVisibleRef.current;
    const stage = stageRef.current;
    // The chevron handle leads the pull; the toolbar/edge peek only enters in
    // the last 35% so the two indicators don't compete. Below 0.65 only the
    // chevron is visible.
    // On the toolbar itself: these are registered not to inherit.
    const toolbar = toolbarRef.current;
    toolbar?.style.setProperty(
      "--touch-toolbar-show-preview-progress",
      String(!visible && hint === "controls" ? remapSlideshowPeek(pull) : 0),
    );
    toolbar?.style.setProperty(
      "--touch-toolbar-hide-preview-progress",
      String(visible && hint === "hide" ? remapSlideshowPeek(pull) : 0),
    );
    touchAffordancesRef.current?.style.setProperty("--touch-pull-progress", String(pull));
    touchAffordancesRef.current?.style.setProperty("--touch-swipe-progress", String(swipe));
    // Only the neighbour being uncovered comes up; the other stays put.
    stage?.querySelectorAll<HTMLElement>("[data-drag-buffer]").forEach((element) => {
      element.style.setProperty(
        "--drag-peek-progress",
        element.dataset.dragPeek === "true" ? String(peekProgress) : "0",
      );
    });
  }, [toolbarRef]);
  // Loaded for Similar mode and also whenever remixes are on, so vector
  // strategies (similar / juxtapose) can fire on the first roll. Loading
  // lazily after the first vector roll meant the first ~37% of remixes
  // silently fell through to the next-priority sync strategy (same-album),
  // which dominated the badge in practice.
  const embeddingsEnabled =
    hasParsedInitialUrl &&
    shouldEnableTopicEmbeddings({
      mode: slideshowMode,
      remixEnabled,
      activeTopic: topic,
      topicPending: topicBusy || topicAwaitingEmbeddings,
      initialTopicPending: pendingInitialTopic !== null,
    });
  const [loadedEmbeddingsDatabase, embeddingsProgress, , embeddingsError, retryEmbeddings] =
    useEmbeddingsDatabase(embeddingsEnabled, refreshedCatalogue?.embeddingsDatabase);
  const embeddingsDatabase = refreshedCatalogue?.embeddingsDatabase ?? loadedEmbeddingsDatabase;
  useSafeLayoutEffect(() => {
    refreshVectorsRef.current = embeddingsEnabled || Boolean(embeddingsDatabase);
  });
  // Mirror the embeddings error into a ref so the topic submit can decide
  // whether to re-trigger the load without depending on the reactive value.
  useSafeLayoutEffect(() => {
    embeddingsErrorRef.current = embeddingsError;
  });
  const pointerGestureRef = React.useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    controlsWereVisible: boolean;
    // Set on the first move event that crosses the relevant hint threshold;
    // held for the lifetime of the gesture so dragging back does not flip the action.
    committedHorizontalDirection?: "next" | "previous";
    committedVerticalDirection?: "down" | "up";
    // Visual following has its own small tolerance, independent of axis intent.
    // Once crossed, do not reapply it during centre crossings on this contact.
    dragStarted?: boolean;
    // True once the gesture has crossed the commit threshold on its primary axis,
    // so we can fire the haptic exactly once per gesture.
    hapticFired?: boolean;
    /** Whether the release would commit, as last rendered. */
    armed?: boolean;
    // Hold-to-pause: the pending timer, whether it fired, and whether it was
    // this gesture (rather than the toolbar) that paused the cadence — release
    // must only resume what the hold itself paused.
    holdTimerId?: number | undefined;
    held?: boolean;
    holdPausedCadence?: boolean;
  } | null>(null);
  const suppressImageClickRef = React.useRef(false);
  // A hold acts from a timer, when the press that set it may be renders old.
  const actOnTouchRef = React.useRef<(action: GestureAction) => void>(() => {});
  const [bufferedPhotoSrc, setBufferedPhotoSrc] = React.useState<string | null>(null);
  // The photograph a backward drag is heading towards. Held beside the buffered
  // next one so a drag can show where it is going in either direction without
  // asking the history for it mid-gesture.
  const [previousPhotoSrc, setPreviousPhotoSrc] = React.useState<string | null>(null);

  // `topic` is tri-state (see applySlideshowUrlState): undefined preserves any
  // existing topic param — the default for the frequent mode/delay writes — a
  // string sets it (seeding), null deletes it (dismissing).
  const updateSlideshowUrl = useCallback(
    (mode: SlideshowMode, delayMs = timeDelayRef.current, topicParam?: string | null) => {
      window.history.replaceState(
        window.history.state,
        "",
        applySlideshowUrlState(window.location.toString(), {
          mode,
          delayMs,
          ...(topicParam !== undefined ? { topic: topicParam } : {}),
        }),
      );
    },
    [],
  );

  const setTimeDelayAndUrl = useCallback(
    (delay: number) => {
      timeDelayRef.current = delay;
      setTimeDelay(delay);
      updateSlideshowUrl(slideshowMode, delay);
    },
    [setTimeDelay, slideshowMode, updateSlideshowUrl],
  );

  useEffect(() => {
    timeDelayRef.current = timeDelay;
  }, [timeDelay]);

  /**
   * URL Search Parameters for Slideshow Configuration
   *
   * Boolean parameters (accept: 1, true, yes, on):
   * Display and clip settings (the thirteen below, cover, time, remix,
   * align_cadence, clips, muted, loop, volume) are applied ONCE: each is
   * persisted and then removed from the live URL, so a reload keeps what the
   * toolbar last set rather than what the link first said.
   *
   *   - cover=1        Use cover mode (vs contain)
   *
   * On the photograph (`util/slideshowOverlay`; 1 and 0 still mean on and off):
   *   - map=off|round|fade|square         map_style=glass|line|water|region
   *   - clock=off|dial|digital|analog|taken  (dial goes round the map)
   *   - details=off|place|date|full
   *   - clock_font=site|system|geist|serif[-square|-triangle|-heart]|pixel[-circle|-grid|-triangle|-line]
   *   - clock_notches=all|hours|quarters|none  (for a clock with hands)
   *   - clock_format=colon|space|none|dot|12h   clock_seconds=1
   *   - order=map-details-clock  (any order: from the top down, where they share a place)
   *   - text_font=site|system|geist|serif|pixel  (the details and the dates)
   *   - map_at, clock_at, details_at = top-left|top|top-right|bottom-left|bottom|bottom-right
   *
   * Other parameters:
   *   - mode=random|weighted|similar Slideshow playback mode
   *   - photo=<photo-path>          Start on a specific photo; the live URL drops this after load
   *   - seed=<photo-path>           Similar mode only: backward-compatible alias for the starting photo
   *   - topic=<text>                Seed similar mode from a semantic topic (e.g. cat); the
   *                                 text tower encodes it and the library is ranked, then the
   *                                 top text matches anchor subsequent slides and remix companions. Shareable; degrades
   *                                 to the previous behaviour with an error if the model can't load
   *                                 (e.g. offline first use). Dismissing the chip restores the mode.
   *                                 With a `photo=` permalink present the show keeps that starting
   *                                 photo — the topic controls subsequent slides and does NOT jump to the
   *                                 topic's best match.
   *   - delay=<seconds>          Set slide duration in seconds (e.g., 60 = 60 seconds)
   *   - shuffle=<number>         Similar mode only: avoid repeating the last N photos
   *   - anniversary=1            Same calendar day in earlier years, falling back to the full selection
   *   - filter=<album-name>      Filter to specific album
   *   - clips=1                  Play a clip's video in place of its poster frame (default on;
   *                              clips=0 shows the still, which is what every slide did before)
   *   - muted=1                  Start clips muted (default on; an unmuted autoplay is refused)
   *   - loop=1                   Loop a clip for its whole slide (default on; loop=0 plays it
   *                              once, then rests on its poster)
   *   - volume=<0..1>            Clip playback volume (default 0.5)
   *
   * Examples:
   *   /?clock=1&details=1&map=1&delay=60              All features with 60-second slides
   *   /?clock=1&delay=30                              Just clock with 30-second intervals
   *   /?details=1&details_at=bottom-left              Details in the corner (no clock)
   *   /?filter=japan&delay=45                         Japan album, 45-second slides in a shuffled pass
   *   /?mode=weighted&filter=japan                    Recent-biased weighted shuffle for one album
   *   /?mode=similar&filter=japan&shuffle=50          Similar mode, avoid the last 50 photos
   *   /?clips=0                                       Stills only, as if the archive had no clips
   */
  // Parse URL search params to configure slideshow. The pure parser lives in
  // util/slideshowUrl; this effect just fans the parsed values out to the
  // React setters/refs (applying each only when present — null means absent).
  useEffect(() => {
    // The stored mode, not the hook's: that has not hydrated yet at mount.
    let storedMode = slideshowMode;
    try {
      storedMode = readStoredSlideshowMode(window.localStorage, slideshowMode);
    } catch {
      // Storage can be denied outright; the default mode stands.
    }
    const parsed = parseSlideshowSearchParams(window.location.search, storedMode);

    setAnniversary(parsed.anniversary);
    if (parsed.filter) {
      setFilter(parsed.filter);
    }

    initialPhotoPathRef.current = parsed.initialPhotoPath;
    randomSimilarRequestedRef.current = parsed.randomSimilar;
    if (parsed.topic) {
      // Record the pending seed so the embeddings DB it needs starts loading;
      // the seed itself waits for the pool and the DB below.
      setPendingInitialTopic({
        text: parsed.topic,
        preserveCurrentPhoto: parsed.initialPhotoPath !== null,
      });
    }
    if (parsed.mode) {
      setSlideshowMode(parsed.mode);
    }

    // From storage, not the hook, which has not hydrated yet either.
    let storedOverlay = DEFAULT_OVERLAY;
    try {
      storedOverlay = readStoredOverlay(window.localStorage);
    } catch {
      // Denied: the defaults stand.
    }
    setOverlay({ ...storedOverlay, ...parsed.overlay });
    if (parsed.cover !== null) {
      setShowCover(parsed.cover);
    }
    if (parsed.timeAware !== null) {
      setTimeAware(parsed.timeAware);
    }
    if (parsed.remix !== null) {
      setRemixEnabled(parsed.remix);
    }
    if (parsed.alignCadence !== null) {
      setAlignCadence(parsed.alignCadence);
    }
    if (parsed.delayMs !== null) {
      timeDelayRef.current = parsed.delayMs;
      setTimeDelay(parsed.delayMs);
    }
    if (parsed.shuffleHistory !== null) {
      setShuffleHistorySize(parsed.shuffleHistory);
    }
    if (parsed.clips !== null) {
      setPlayClips(parsed.clips);
    }
    if (parsed.muted !== null) {
      setClipMuted(parsed.muted);
    }
    if (parsed.volume !== null) {
      setClipVolume(parsed.volume);
    }
    if (parsed.loop !== null) {
      setClipLoop(parsed.loop);
    }

    // Each of those settings is now in state and in storage, where the toolbar
    // can change it. Left in the address it was applied again on every reload
    // and every code handover — the shell's restart URL is this one — undoing
    // whatever the reader had changed since. A copied link always carries the
    // four clip settings, so opening one pinned them for good.
    const appliedHref = stripAppliedSlideshowParams(window.location.toString());
    if (appliedHref !== window.location.toString()) {
      window.history.replaceState(window.history.state, "", appliedHref);
    }

    setHasParsedInitialUrl(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- slideshowMode is only read as a fallback on mount
  }, [
    setOverlay,
    setShowCover,
    setTimeDelay,
    setShuffleHistorySize,
    setSlideshowMode,
    setTimeAware,
    setRemixEnabled,
    setAlignCadence,
    setPlayClips,
    setClipMuted,
    setClipVolume,
    setClipLoop,
  ]);

  // The advance cadence (deadline, pause/resume, alignment) lives in a hook. The timer fires goNext, which is defined
  // below and changes identity — so the hook receives a STABLE wrapper over a
  // ref to the latest goNext (assigned right after goNext is created).
  const goNextRef = React.useRef<(source: SlideChangeSource, forced?: boolean) => void>(
    /* istanbul ignore next -- replaced during the same render before the cadence can invoke it */
    () => {},
  );
  // The cadence timer is an app-driven advance: it must never move the
  // user-navigation counter that stales an in-flight topic seed.
  const advanceFromCadence = useCallback(() => goNextRef.current("app"), []);
  const {
    pausedRemainingMs,
    nextAdvanceAt,
    isPaused,
    togglePaused,
    setPaused,
    scheduleNextChange,
    alignNextChangeToCadence,
  } = useSlideshowCadence({
    timeDelay,
    alignCadence,
    hasCurrentPhoto: currentPhotoPath !== null,
    onAdvance: advanceFromCadence,
  });

  // The hold-to-pause timer callback fires outside the render cycle and must
  // see the live paused state, not the one captured at pointerdown.
  const isPausedRef = React.useRef(isPaused);
  useSafeLayoutEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  const commitNextPhoto = useCallback(
    (
      candidatePhoto: RandomPhotoRow,
      opts?: { trackRecent?: boolean; allowRemix?: boolean; forced?: boolean },
    ) => {
      pendingAdvanceRef.current = null;
      // NB: a commit does NOT advance the user-navigation counter. This runs for
      // every slide, including app-driven ones (cadence advances, pool reloads,
      // the topic seed's own commit) that must not burn an in-flight topic seed.
      // User intent is counted by goNext / showHistoryPhoto, each threading the
      // provenance of its own caller.
      if (opts?.trackRecent) {
        recentPhotoPathsRef.current = [candidatePhoto.path, ...recentPhotoPathsRef.current].slice(
          0,
          shuffleHistorySize,
        );
      }

      const entry: NavigationEntry = { seed: candidatePhoto, companions: [], strategy: null };
      const plan = decideRemixPlan({
        allowRemix: !!opts?.allowRemix,
        forced: !!opts?.forced,
        remixEnabled: remixEnabledRef.current,
        // Archive-wide image neighbours can miss every topic match. Resolve
        // topic remixes synchronously inside their text-ranked pool instead.
        vectorReady: !!(database && embeddingsDatabase) && topicMatchesRef.current === null,
        probability: REMIX_PROBABILITY,
        rollLayoutCount: rollRemixLayoutCount,
        decideCount: decideRemixCompanionCount,
        rollStrategy: rollRemixStrategy,
      });

      if (plan.kind === "vector") {
        // Async vector path. The history entry starts with no companions and
        // the chosen strategy; the fetch resolves later and patches both the
        // live state and the recorded history entry.
        entry.strategy = plan.strategy;
        const seedPath = candidatePhoto.path;
        const desiredCount = plan.count;
        const isAntiSimilar = plan.isAntiSimilar;

        void (async () => {
          // plan.kind === "vector" implies both databases are present because
          // decideRemixPlan only returns it when vectorReady is true.
          try {
            const result = await fetchSimilarResults({
              database: database!,
              embeddingsDatabase: embeddingsDatabase!,
              path: seedPath,
              similarityOrder: isAntiSimilar ? "least" : "most",
              // Paging is 0-based (api.ts): page 1 skipped the top desiredCount*4
              // ranked matches, so the "% match" badge reported a mid-ranked
              // photo as the best. The trail path below already uses page 0.
              page: 0,
              pageSize: desiredCount * 4,
            });
            const mapped = mapVectorRemixResult({
              // Normalise the optional similarity (SearchResultRow widens it to
              // `number | undefined`) to the `number | null` the helper reads.
              resultData: result.data.map((row) => ({
                path: row.path,
                similarity: row.similarity ?? null,
              })),
              pool: getPlaybackPool(),
              desiredCount,
            });
            if (mapped.companions.length === 0) return;

            // Patch the matching history entry; the live current slide
            // re-derives from it, so Previous/Next replays the same companions
            // and score with no separate live state to keep in sync.
            dispatchHistory({
              type: "patchEntry",
              entry,
              companions: mapped.companions,
              vectorScore: mapped.topSimilarity,
            });
          } catch (err) {
            console.error("Vector remix fetch failed", err);
          }
        })();
      } else if (plan.kind === "sync") {
        // Sync path. If a vector strategy was rolled but embeddings aren't
        // ready, decideRemixPlan already routed here; pickRemixCompanions
        // walks to the best available sync strategy so the slide never stalls.
        const pick = pickRemixCompanions(
          candidatePhoto,
          getPlaybackPool(),
          plan.count,
          Math.random,
          plan.strategy,
        );
        if (pick.companions.length > 0) {
          entry.companions = pick.companions;
          entry.strategy = pick.strategy;
        }
      }

      // The reducer truncates forward history, appends the new slide, and
      // points the cursor at it. The current slide (seed + companions +
      // strategy + score) is derived from this entry — no parallel state.
      dispatchHistory({
        type: "commit",
        entry,
      });
      setSlideshowError(null);
      scheduleNextChange();
    },
    [database, embeddingsDatabase, getPlaybackPool, scheduleNextChange, shuffleHistorySize],
  );

  const showHistoryPhoto = useCallback(
    (index: number, source: SlideChangeSource): RandomPhotoRow | null => {
      pendingAdvanceRef.current = null;
      const entry = historyStateRef.current.history[index]!;

      // A history replay carries its caller's provenance. Previous and a manual
      // Next are user intent — advance the counter so an in-flight topic seed the
      // user moved past is abandoned rather than clobbering the slide they chose.
      // But a cadence tick or a broken-image auto-skip that happens to land on a
      // recorded forward entry is app-driven and must NOT burn a topic the user
      // just typed, so it passes "app" and the counter stays put.
      userNavCountRef.current = advanceUserNavCount(userNavCountRef.current, source);

      // Just move the cursor — the current slide (seed + the original remix
      // layout) re-derives from history[index], so Previous/Next replays
      // the side-by-side faithfully.
      dispatchHistory({ type: "goTo", index });
      setSlideshowError(null);
      scheduleNextChange();
      return entry.seed;
    },
    [scheduleNextChange],
  );

  // When remix is toggled off, collapse the current slide to a single photo.
  useEffect(() => {
    if (!remixEnabled) {
      dispatchHistory({ type: "clearCurrentRemix" });
    }
  }, [remixEnabled]);

  // When time-aware is toggled, force a queue refill on the next advance so
  // the new bias takes effect immediately rather than after the current
  // pre-shuffled queue drains. lastPath is preserved so the rebuilt queue
  // still avoids an immediate repeat.
  useEffect(() => {
    resetRandomQueue(randomQueueStateRef.current);
  }, [timeAware]);

  // Pure builder for the next random/weighted queue. No ref mutation — the
  // queue state machine (peekNextQueued / advanceQueued) owns storage, so the
  // preload peek and the forward advance share the same built queue.
  const buildRandomQueue = useCallback(
    (pool: RandomPhotoRow[], lastPath?: string): RandomPhotoRow[] => {
      if (timeAware) {
        // Time-aware bias overrides the per-mode bias: photos taken near the
        // current hour-of-day and month-of-year are weighted higher.
        return avoidBoundaryRepeat(timeAwareShufflePhotos(pool), lastPath);
      }
      if (slideshowMode === "weighted") {
        return weightedShufflePhotos(pool, lastPath);
      }
      return shufflePhotos(pool, lastPath);
    },
    [slideshowMode, timeAware],
  );

  // Clear all transient topic-seed bookkeeping (busy/awaiting/progress state and
  // any deferred seed), and invalidate any in-flight encode by bumping the seed
  // token so its landed result is dropped as stale.
  const cancelTopicSeeding = useCallback(() => {
    pendingTopicRef.current = null;
    topicSeedTokenRef.current += 1;
    setTopicBusy(false);
    setTopicAwaitingEmbeddings(false);
    setTopicProgress(null);
  }, []);

  // Seed the slideshow from a free-text topic. Encodes the text with the shared
  // EmbeddingGemma 2 text tower (the SAME worker the search page uses — never a second
  // worker entry), ranks the library semantically, then hands the ranked paths
  // to the pure decideTopicSeed to reconcile against the pool/filter. On success
  // it switches to similar mode, commits the best match, and remembers the
  // pre-topic mode for a later dismiss. Subsequent slides and remix companions
  // stay inside the best text matches rather than chaining image neighbours. The embeddings table lives in the split-out
  // embeddings DB in production, so a topic submitted before it has loaded is
  // DEFERRED (not run against the fallback search.sqlite, which would return a
  // bogus empty result) and retried once the DB arrives. On failure (model
  // unavailable — e.g. offline first use) it surfaces an error and leaves the
  // previous mode untouched.
  const seedTopic = useCallback(
    async (rawTopic: string, opts?: { preserveCurrentPhoto?: boolean; isInitial?: boolean }) => {
      const topicText = normaliseTopic(rawTopic);
      if (!topicText || !database) {
        return;
      }

      // Mirror advanceSimilarPhoto's guard: without the embeddings DB there is
      // nothing to rank against, so hold the request and re-run it when the DB
      // lands rather than fetching a misleading empty result.
      if (!embeddingsDatabase) {
        pendingTopicRef.current = {
          text: topicText,
          preserveCurrentPhoto: opts?.preserveCurrentPhoto ?? false,
          isInitial: opts?.isInitial ?? false,
          // The user-intent baseline for the eventual seed: a mode change while
          // we wait (e.g. a cross-tab flip, which bypasses the toolbar
          // dismissal) must abandon this deferral, not be hijacked by it.
          modeAtDefer: slideshowModeRef.current,
        };
        setTopicError(null);
        setTopicBusy(true);
        setTopicAwaitingEmbeddings(true);
        // Remember which error (if any) was present as we deferred, so the abort
        // effect can tell this stale error — the one we are retrying past — from
        // a genuinely new failure. Without this the effect re-runs in the same
        // commit, still sees the stale error, and insta-kills this fresh submit.
        errorAtDeferralRef.current = embeddingsErrorRef.current;
        // If a previous embeddings load FAILED, this submit re-triggers it so a
        // retry doesn't sit forever behind the errored (but still-enabled) hook.
        if (embeddingsErrorRef.current) {
          retryEmbeddings();
        }
        return;
      }

      pendingTopicRef.current = null;
      const seedToken = (topicSeedTokenRef.current += 1);
      const modeAtSubmit = slideshowModeRef.current;
      const userNavAtSubmit = userNavCountRef.current;

      setTopicError(null);
      setTopicAwaitingEmbeddings(false);
      setTopicBusy(true);
      // Reset the progress floor for this seed; the functional update below then
      // clamps upward from it so the busy chip never counts backwards when the
      // worker's per-file progress momentarily regresses.
      setTopicProgress(null);
      try {
        const textVector = await encodeSearchText(topicText, (progress) => {
          // Only the current seed may write progress, and never backwards.
          if (!isSeedCurrent(seedToken, topicSeedTokenRef.current)) {
            return;
          }
          setTopicProgress((prev) => clampTopicProgress(prev ?? 0, progress));
        });
        const result = await fetchSemanticResults({
          database,
          embeddingsDatabase,
          textQuery: topicText,
          textVector,
          page: 0,
          pageSize: Math.max(shuffleHistorySize, 200),
        });

        // Stale-seed guard: a newer topic, a mode change, or a user navigation
        // landing while we encoded means this result would clobber the user's
        // newer choice. Abandon it — no commit, no chip, no topic= URL write.
        if (
          isTopicSeedStale({
            seedToken,
            currentToken: topicSeedTokenRef.current,
            modeAtSubmit,
            currentMode: slideshowModeRef.current,
            userNavAtSubmit,
            currentUserNav: userNavCountRef.current,
          })
        ) {
          // If this was the one-shot initial `topic=` URL seed and nothing newer
          // took over (token unchanged), strip the now-orphaned param and clear
          // its ref so the URL and UI agree rather than leaving topic= dangling.
          if (opts?.isInitial && isSeedCurrent(seedToken, topicSeedTokenRef.current)) {
            // The initial seed was already consumed (pendingInitialTopic
            // cleared) when this effect fired; just strip the orphaned param.
            updateSlideshowUrl(slideshowModeRef.current, timeDelayRef.current, null);
          }
          return;
        }

        const plan = decideTopicSeed({
          resultData: result.data,
          pool: randomPhotoPoolRef.current,
          // Preserve the ORIGINAL snapshot across a re-seed so dismiss always
          // returns to the pre-topic mode, never to "similar".
          previousMode: topicSnapshotRef.current?.mode ?? modeAtSubmit,
          ...(filterRef.current ? { filter: filterRef.current } : {}),
          ...(opts?.preserveCurrentPhoto ? { preserveCurrentPhoto: true } : {}),
        });

        if (plan.kind === "empty") {
          setTopicError("No photos match that topic.");
          return;
        }

        topicSnapshotRef.current = plan.snapshot;
        topicMatchesRef.current = result.data.map(({ path }) => ({ path }));
        setTopic(topicText);
        setSlideshowMode("similar");
        // A `photo=` permalink keeps its starting photo; subsequent advances
        // come from the topic matches even when that pinned photo is unrelated.
        if (plan.commit) {
          commitNextPhoto(plan.seed, { trackRecent: true });
        }
        updateSlideshowUrl("similar", timeDelayRef.current, topicText);
      } catch (err) {
        console.error("Topic seeding failed", err);
        // Only surface the error if this seed is still the current one — a
        // cancelled/superseded seed must not clobber a newer seed's state.
        if (isSeedCurrent(seedToken, topicSeedTokenRef.current)) {
          setTopicError(
            isEmbeddingWorkerUnavailable(err)
              ? "Topic search could not start — the app may have been updated. Reload to try again."
              : isEmbeddingWorkerSlowStart(err)
                ? "The topic model is taking a while to load — check the connection and try again."
                : "Topic search is unavailable right now.",
          );
        }
      } finally {
        // Likewise, only the current seed clears the busy chip — a cancelled
        // seed's finally must not re-enable the input mid-encode of a newer one.
        if (isSeedCurrent(seedToken, topicSeedTokenRef.current)) {
          setTopicBusy(false);
          setTopicProgress(null);
        }
      }
    },
    [
      commitNextPhoto,
      database,
      embeddingsDatabase,
      retryEmbeddings,
      setSlideshowMode,
      shuffleHistorySize,
      updateSlideshowUrl,
    ],
  );

  // Re-run a topic that was deferred because the embeddings DB was still
  // loading, once it becomes available.
  useEffect(() => {
    if (!embeddingsDatabase || !database) {
      return;
    }
    const pending = pendingTopicRef.current;
    if (!pending) {
      return;
    }
    pendingTopicRef.current = null;
    if (
      isDeferredTopicStale({
        modeAtDefer: pending.modeAtDefer,
        currentMode: slideshowModeRef.current,
      })
    ) {
      // The mode changed while the deferral waited (cross-tab flip): honour the
      // newer choice — abandon the wait, and for the one-shot initial seed
      // strip its orphaned URL param so the URL and UI agree.
      setTopicAwaitingEmbeddings(false);
      setTopicBusy(false);
      setTopicProgress(null);
      if (pending.isInitial) {
        setPendingInitialTopic(null);
        updateSlideshowUrl(slideshowModeRef.current, timeDelayRef.current, null);
      }
      return;
    }
    void seedTopic(pending.text, {
      preserveCurrentPhoto: pending.preserveCurrentPhoto,
      isInitial: pending.isInitial,
    });
  }, [database, embeddingsDatabase, seedTopic, updateSlideshowUrl]);

  // If the embeddings DB fails to load while a topic is waiting on it, abandon
  // the wait rather than spinning "Loading embeddings…" forever: clear the
  // pending/busy/progress state and surface a distinct error. The next submit
  // re-triggers the load via retryEmbeddings() (see seedTopic).
  useEffect(() => {
    // Only a NEW failure aborts a fresh deferral. When a topic submitted after a
    // prior failure defers and fires retryEmbeddings(), this effect re-runs in
    // the same commit with the SAME (stale) error object still non-null — that
    // error is the one being retried past, not a fresh failure, so ignore it.
    const isNewEmbeddingsError =
      embeddingsError !== null && embeddingsError !== errorAtDeferralRef.current;
    if (
      !shouldAbortPendingTopicOnEmbeddingsError({
        hasEmbeddingsError: isNewEmbeddingsError,
        topicAwaitingEmbeddings,
        hasDeferredTopic: pendingTopicRef.current !== null,
        hasPendingInitialTopic: pendingInitialTopic !== null,
      })
    ) {
      return;
    }
    const abandonedInitial =
      pendingInitialTopic !== null || pendingTopicRef.current?.isInitial === true;
    // Deliberately NOT dismissTopic(): this abort surfaces an error (rather than
    // clearing it) and clears the busy/awaiting/progress flags in place without
    // bumping the seed token, since there is no in-flight encode to invalidate.
    pendingTopicRef.current = null;
    setPendingInitialTopic(null);
    setTopicAwaitingEmbeddings(false);
    setTopicBusy(false);
    setTopicProgress(null);
    setTopicError(TOPIC_EMBEDDINGS_UNAVAILABLE_MESSAGE);
    if (abandonedInitial) {
      // The one-shot initial `topic=` seed can never activate this session;
      // strip the param so the URL stops advertising a topic that will not
      // run — mirroring the stale-abandon path's cleanup.
      updateSlideshowUrl(slideshowModeRef.current, timeDelayRef.current, null);
    }
  }, [embeddingsError, topicAwaitingEmbeddings, pendingInitialTopic, updateSlideshowUrl]);

  // Stop topic mode and restore the pre-topic mode. The show keeps running from
  // the current photo under the restored mode. The album filter is not
  // restored — topic seeding never changed it.
  const clearTopic = useCallback(() => {
    const snapshot = topicSnapshotRef.current;
    topicSnapshotRef.current = null;
    topicMatchesRef.current = null;
    cancelTopicSeeding();
    setTopic(null);
    setTopicError(null);

    const restoreMode = snapshot?.mode ?? slideshowModeRef.current;
    setSlideshowMode(restoreMode);
    updateSlideshowUrl(restoreMode, timeDelayRef.current, null);
  }, [cancelTopicSeeding, setSlideshowMode, updateSlideshowUrl]);

  // Implicitly drop an active topic without restoring the pre-topic mode: clear
  // the chip/error, cancel any in-flight or deferred seed, and cancel an
  // unconsumed initial URL topic so it can't seed later. The caller owns the URL
  // and the new mode. (Distinct from the embeddings-abort effect, which keeps a
  // surfaced error and does not bump the seed token — see that effect.)
  const dismissTopic = useCallback(() => {
    topicSnapshotRef.current = null;
    topicMatchesRef.current = null;
    cancelTopicSeeding();
    setPendingInitialTopic(null);
    setTopic(null);
    setTopicError(null);
  }, [cancelTopicSeeding]);

  // A manual playback-mode change while a topic is active implicitly dismisses
  // the topic: clear the chip and drop the topic= URL param, but keep the
  // user's new mode (do NOT restore the snapshot). Ordinary mode changes fall
  // through untouched.
  const handleSelectMode = useCallback(
    (mode: SlideshowMode) => {
      // An unconsumed `topic=` URL seed counts as active too: without this a
      // mode chosen BEFORE the pool/embeddings loaded would later be hijacked
      // when the initial topic finally seeds.
      const topicActive = isTopicActive({
        topic,
        topicBusy,
        hasDeferredTopic: pendingTopicRef.current !== null,
        hasUnconsumedInitialTopic: pendingInitialTopic !== null,
      });
      if (topicActive) {
        // Also cancels any unconsumed initial URL topic so it can't seed later
        // and override this explicit choice — no snapshot restore, the user's
        // mode stands.
        dismissTopic();
      }
      setSlideshowMode(mode);
      // Pass null to delete an active topic's param; undefined to preserve
      // (there is none) on an ordinary mode change.
      updateSlideshowUrl(mode, timeDelayRef.current, topicActive ? null : undefined);
    },
    [dismissTopic, pendingInitialTopic, setSlideshowMode, topic, topicBusy, updateSlideshowUrl],
  );

  // Safety net for a mode flip that did NOT go through handleSelectMode — most
  // notably a cross-tab localStorage sync of `slideshow-mode` (usehooks-ts fires
  // storage events across tabs). If a COMMITTED topic (chip visible) sees the
  // mode leave "similar", apply the same implicit dismissal so the chip, URL,
  // and mode stay consistent.
  //
  // Scope is deliberately narrow: only a committed topic (`topic !== null`), NOT
  // a pending/busy submission. A submission made while the mode is still
  // weighted/random renders `topicBusy` with the OLD (non-similar) mode during
  // its pre-success window; keying this effect on busy/pending state made it
  // fire in that window and cancel every fresh submit before it could switch to
  // similar. Pending seeds are already protected by the token + mode-at-submit
  // staleness guard, so they do not belong here. The mode !== "similar" check
  // still lets seedTopic's own switch to "similar" and clearTopic's restore
  // (which clears the topic first) pass without tripping.
  useEffect(() => {
    if (slideshowMode === "similar") {
      return;
    }
    if (topic === null) {
      return;
    }
    dismissTopic();
    updateSlideshowUrl(slideshowMode, timeDelayRef.current, null);
  }, [slideshowMode, topic, dismissTopic, updateSlideshowUrl]);

  // Seed a shared/bookmarked `topic=` frame once, after the pool AND the
  // embeddings DB have loaded — the encode needs something to rank against, and
  // ranking against the fallback search.sqlite (no embeddings table) would burn
  // the one-shot seed on a bogus empty result. Holding off on clearing
  // `pendingInitialTopic` until the DB is ready lets a slow/cold model still
  // seed the shared frame once it arrives. When a `photo=` permalink is also
  // present the topic activates but must not clobber that starting slide.
  useEffect(() => {
    if (!hasParsedInitialUrl || !database || !pendingInitialTopic) {
      return;
    }
    if (poolStats.count === 0 || !embeddingsDatabase) {
      return;
    }
    const { text, preserveCurrentPhoto } = pendingInitialTopic;
    // Clearing the state cell latches the one-shot: the effect re-runs with a
    // null pending topic and early-returns.
    setPendingInitialTopic(null);
    void seedTopic(text, {
      preserveCurrentPhoto,
      isInitial: true,
    });
  }, [
    database,
    embeddingsDatabase,
    hasParsedInitialUrl,
    poolStats,
    seedTopic,
    pendingInitialTopic,
  ]);

  // When there is no eligible replacement, keep the current slide and
  // give the next tick a chance to retry after a connection or pool change.
  const holdCurrentSlide = useCallback(
    (message?: string) => {
      pendingAdvanceRef.current = null;
      if (message) setSlideshowError(message);
      scheduleNextChange();
    },
    [scheduleNextChange],
  );

  const advanceRandomPhoto = useCallback(
    (opts?: { trackRecent?: boolean; forced?: boolean }): RandomPhotoRow | null => {
      const pool = getPlaybackPool();
      if (!pool.length) {
        holdCurrentSlide("No photos match this topic in the selected album.");
        return null;
      }
      const nextPhoto = advanceQueued(randomQueueStateRef.current, pool, buildRandomQueue)!;

      commitNextPhoto(nextPhoto, { ...opts, allowRemix: true });
      return nextPhoto;
    },
    [buildRandomQueue, commitNextPhoto, getPlaybackPool, holdCurrentSlide],
  );

  useEffect(() => {
    if (!hasParsedInitialUrl) {
      return;
    }

    updateSlideshowUrl(slideshowMode);
  }, [currentPhotoPath?.path, hasParsedInitialUrl, slideshowMode, updateSlideshowUrl]);

  // Give the persistent PWA shell a restart URL that includes the live photo
  // and controls. The visible slideshow URL intentionally drops `photo` after
  // boot; this private frame message restores it only for seamless code swaps.
  useEffect(() => {
    if (!props.managedCodeReload || !hasParsedInitialUrl || !currentPhotoPath) {
      return;
    }

    const restartUrl = new URL(window.location.href);
    restartUrl.searchParams.set("photo", currentPhotoPath.path);
    window.parent.postMessage(
      {
        type: SLIDESHOW_RUNTIME_STATE_MESSAGE,
        buildVersion: BUILD_VERSION,
        search: restartUrl.search,
      },
      window.location.origin,
    );
  }, [currentPhotoPath, hasParsedInitialUrl, props.managedCodeReload, slideshowMode, timeDelay]);

  const exitSlideshow = useCallback(() => {
    if (props.managedCodeReload) {
      window.parent.postMessage({ type: SLIDESHOW_EXIT_MESSAGE }, window.location.origin);
      return;
    }
    navigateTo("/");
  }, [props.managedCodeReload]);

  const navigateFromSlideshow = useCallback(
    (href: string) => {
      if (props.managedCodeReload) {
        window.parent.postMessage(
          { type: SLIDESHOW_NAVIGATE_MESSAGE, href },
          window.location.origin,
        );
        return;
      }
      navigateTo(href);
    },
    [props.managedCodeReload],
  );

  // The photo pool cannot load without a database, and this effect used to
  // return silently when there was none — leaving the slideshow on its loading
  // state forever. The "No photos available" toast below is only reachable
  // *after* a successful load that returned zero rows, so it never covered
  // this case.
  useEffect(() => {
    if (databaseError) setSlideshowError("Couldn't load the photo database.");
  }, [databaseError]);

  // Nobody is standing by an unattended frame to press the button, so a first
  // load that failed is tried again when the network returns, and in time
  // regardless. Each failure is a new error, which starts the next wait.
  useEffect(() => {
    if (!databaseError || database) return;
    const retry = () => retryDatabase();
    const timer = window.setTimeout(retry, DATABASE_RETRY_MS);
    window.addEventListener("online", retry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", retry);
    };
  }, [database, databaseError, retryDatabase]);

  useEffect(() => {
    if (!database || !hasParsedInitialUrl) {
      return;
    }

    let cancelled = false;

    fetchSlideshowPhotos({ database, ...(filter ? { filter } : {}) })
      .then(async (allPhotos) => {
        if (cancelled) {
          return;
        }

        const matches = anniversary ? anniversaryPhotos(allPhotos, new Date()) : [];
        const photos = matches.length ? matches : allPhotos;
        setNoAnniversaries(anniversary && matches.length === 0);
        // The slide (if any) on screen before this (re)load, captured BEFORE the
        // history reset — used below to keep the show alive across a data-only
        // refresh (see decidePoolReloadAction).
        const previousEntry = currentEntry(historyStateRef.current);
        const hadCurrentPhoto = previousEntry !== null;
        const previousSeedPath = previousEntry?.seed.path ?? null;

        randomPhotoPoolRef.current = photos;
        randomQueueStateRef.current = createRandomQueueState(previousSeedPath);
        recentPhotoPathsRef.current = [];
        dispatchHistory({ type: "reset" });
        setPoolStats(computePoolStats(photos));
        pendingAdvanceRef.current = null;

        if (photos.length === 0) {
          // Dead end for the initial `topic=` seed: there is nothing to rank
          // against, so clear the pending seed rather than leaving embeddings
          // enablement pinned on for the whole session.
          setPendingInitialTopic(null);
          updateSlideshowUrl(slideshowMode);
          setSlideshowError("No photos available");
          return;
        }

        setSlideshowError(null);

        // A data/filter refresh must preserve the topic boundary and the last
        // photograph when its matching set is unavailable in the new pool.
        if (topicMatchesRef.current !== null && previousEntry) {
          const next = chooseTopicPhoto(getPlaybackPool(), [], previousSeedPath ?? undefined);
          if (next) commitNextPhoto(next, { trackRecent: true });
          else if (anniversary && !photos.some((photo) => photo.path === previousSeedPath)) {
            dismissTopic();
            updateSlideshowUrl(slideshowMode, timeDelayRef.current, null);
            advanceRandomPhoto({ trackRecent: true });
            setTopicError("No matches for this topic today.");
          } else {
            dispatchHistory({ type: "replaceSingle", seed: previousEntry.seed });
            holdCurrentSlide("No photos match this topic in the selected album.");
          }
          return;
        }

        if (
          slideshowMode === "similar" &&
          randomSimilarRequestedRef.current &&
          !initialPhotoPathRef.current
        ) {
          const [randomPhoto] = await fetchRandomPhoto({
            database,
            ...(filter ? { filter } : {}),
          });

          if (cancelled) {
            return;
          }

          randomSimilarRequestedRef.current = false;
          initialPhotoPathRef.current = randomPhoto?.path ?? null;
        }

        if (initialPhotoPathRef.current) {
          const seededPhoto =
            photos.find((photo) => photo.path === initialPhotoPathRef.current) ?? null;

          initialPhotoPathRef.current = null;

          if (seededPhoto) {
            // A direct link bypasses advanceQueued. Record it before the first
            // preload so the opening shuffle cannot immediately repeat it.
            randomQueueStateRef.current.lastPath = seededPhoto.path;
            commitNextPhoto(seededPhoto, {
              trackRecent: slideshowMode === "similar",
            });
            return;
          }
        }

        // Keep the slideshow running across the (re)load in every mode: advance
        // into the new pool, or — for a similar-mode refresh with a slide still
        // showing — re-commit the current photo so the trail continues instead
        // of the page freezing on the boot screen (H1 regression from 76e81d2).
        const reloadAction = decidePoolReloadAction({
          mode: slideshowMode,
          hadCurrentPhoto,
          previousSeedPath,
          pool: photos,
        });
        if (reloadAction.kind === "recommit") {
          commitNextPhoto(reloadAction.photo, { trackRecent: true });
        } else {
          advanceRandomPhoto({ trackRecent: slideshowMode === "similar" });
        }
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) {
          // Same dead end on a DB error: unlatch the initial-topic embeddings
          // enablement so it doesn't stay pinned for the session.
          setPendingInitialTopic(null);
          updateSlideshowUrl(slideshowMode);
          setSlideshowError("No photos available");
        }
      });

    return () => {
      cancelled = true;
    };
    // This effect must fire ONLY when the photo pool can change: on the
    // database becoming ready and on a filter change. It is deliberately NOT
    // keyed on slideshowMode / timeDelay / the advance callbacks — the pool is
    // mode-independent, and re-running on a mode toggle reset history and (via
    // the derived current slide) blanked the photo. A mode change is handled by
    // the mode-switch effect below. The callbacks it invokes are current at
    // fire time because the effect only fires on mount/database/filter, where
    // they reflect the latest render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [database, filter, anniversary, day, hasParsedInitialUrl]);

  // A cadence tick is one-shot. If a mode or catalogue change cancels
  // its pending advance, no photo will commit to schedule the next tick.
  const cancelPendingAdvance = React.useEffectEvent(() => {
    if (pendingAdvanceRef.current !== null) holdCurrentSlide();
  });
  useEffect(() => {
    cancelPendingAdvance();
  }, [database, filter, slideshowMode, topic, anniversary, day]);

  const advanceSimilarPhoto = async (token: symbol, forced: boolean) => {
    const options = { trackRecent: true, forced };
    const activePhoto = currentEntry(historyStateRef.current)?.seed;
    if (topicMatchesRef.current !== null) {
      const next = chooseTopicPhoto(
        getPlaybackPool(),
        recentPhotoPathsRef.current,
        activePhoto?.path,
      );
      if (next) commitNextPhoto(next, { ...options, allowRemix: true });
      else holdCurrentSlide("No photos match this topic in the selected album.");
      return;
    }
    if (!database || !embeddingsDatabase || !activePhoto) {
      advanceRandomPhoto(options);
      return;
    }

    const result = await fetchSimilarResults({
      database,
      embeddingsDatabase,
      path: activePhoto.path,
      page: 0,
      pageSize: Math.max(shuffleHistorySize, 100),
    });
    if (token !== pendingAdvanceRef.current || topicMatchesRef.current !== null) return;
    const candidates = toSimilarQueueRows({
      results: result.data,
      restrictToPool: anniversary,
      pool: randomPhotoPoolRef.current,
      filter,
      recent: recentPhotoPathsRef.current,
    });
    const nextPhoto = shufflePhotos(candidates, similarQueueLastPathRef.current)[0];
    if (!nextPhoto) {
      advanceRandomPhoto(options);
      return;
    }
    similarQueueLastPathRef.current = nextPhoto.path;
    commitNextPhoto(nextPhoto, { ...options, allowRemix: true });
  };

  // `source` is the provenance of whatever triggered this advance: "user" for a
  // manual next (keyboard / toolbar / gesture / click / remix), "app" for the
  // cadence timer and the broken-image auto-skip. It is threaded all the way
  // through so a forward-history replay or a real advance only counts as user
  // navigation — and thus only stales an in-flight topic seed — when the user
  // actually asked for it.
  const photoOutageUntilRef = React.useRef(0);
  useEffect(() => {
    const online = () => {
      photoOutageUntilRef.current = 0;
    };
    window.addEventListener("online", online);
    return () => {
      pendingAdvanceRef.current = null;
      window.removeEventListener("online", online);
    };
  }, []);

  const goNext = (source: SlideChangeSource, forced = false) => {
    if (!database) {
      return;
    }
    const token = Symbol();
    pendingAdvanceRef.current = token;
    if (!navigator.onLine || Date.now() < photoOutageUntilRef.current) {
      userNavCountRef.current = advanceUserNavCount(userNavCountRef.current, source);
      const current = currentEntry(historyStateRef.current)?.seed;
      const matches = topicMatchesRef.current;
      const pool = getPlaybackPool();
      void readRecentSlideshowUrls().then((urls) => {
        if (token !== pendingAdvanceRef.current || matches !== topicMatchesRef.current) return;
        const next = chooseRecentSlideshowPhoto(pool, urls, current?.path);
        if (next) commitNextPhoto(next, { trackRecent: true });
        else if (current && chooseRecentSlideshowPhoto([current], urls)) holdCurrentSlide();
        else if (matches === null) advanceRandomPhoto();
        else holdCurrentSlide("No cached photos match this topic.");
      });
      return;
    }

    // "Remix now" creates a fresh slide even when forward history exists.
    if (!forced && hasForwardEntry(historyStateRef.current)) {
      showHistoryPhoto(historyStateRef.current.index + 1, source);
      return;
    }

    // A real forward advance (no recorded forward entry to replay): count user
    // intent here — showHistoryPhoto owns the replay branch — so an app-driven
    // advance never moves the counter and never burns a fresh topic seed.
    userNavCountRef.current = advanceUserNavCount(userNavCountRef.current, source);

    if (slideshowMode === "random" || slideshowMode === "weighted") {
      advanceRandomPhoto({ forced });
      return;
    }

    // Similar mode: advanceSimilarPhoto falls back to a random advance when the
    // embeddings DB isn't ready, so the show never freezes waiting on it.
    advanceSimilarPhoto(token, forced).catch((err) => {
      if (token !== pendingAdvanceRef.current) return;
      console.error(err);
      if (topicMatchesRef.current === null) advanceRandomPhoto({ trackRecent: true, forced });
      else holdCurrentSlide("Could not advance this topic.");
    });
  };

  const goPrevious = useCallback(() => {
    if (!canGoBack(historyStateRef.current)) {
      return;
    }

    // Previous is always a deliberate user navigation.
    showHistoryPhoto(historyStateRef.current.index - 1, "user");
  }, [showHistoryPhoto]);

  // Freeze the preview with its gesture so a queue advance cannot replace the
  // image underneath the finger. Keep it mounted through the release fade.
  const dragPeek = layerDrag?.peek;
  const waitingForSwipe = Boolean(
    layerDrag?.settling &&
    layerDrag.x &&
    layers.some((layer) => layer.key === layerDrag.key && layer.loaded && layer.exit),
  );

  const getUpcomingPhoto = useCallback((): RandomPhotoRow | null => {
    if (hasForwardEntry(historyStateRef.current)) {
      return upcomingSeed(historyStateRef.current);
    }
    if (topicMatchesRef.current !== null) {
      return chooseTopicPhoto(
        getPlaybackPool(),
        recentPhotoPathsRef.current,
        currentEntry(historyStateRef.current)?.seed.path,
      );
    }

    if (slideshowMode === "random" || slideshowMode === "weighted") {
      // Peek through the SAME queue state the advance will consume — building
      // and storing the next queue here if we're at a boundary — so the
      // preloaded photo is exactly the one the next advance shows.
      return peekNextQueued(
        randomQueueStateRef.current,
        randomPhotoPoolRef.current,
        buildRandomQueue,
      );
    }

    return null;
  }, [buildRandomQueue, getPlaybackPool, slideshowMode]);

  useEffect(() => {
    if (slideshowMode === "similar") {
      resetRandomQueue(randomQueueStateRef.current);

      // Switching into similar mode resets history to just the current seed —
      // discard any remix layout so the new mode starts from a clean single
      // photo.
      const seed = currentEntry(historyStateRef.current)?.seed;
      if (seed) {
        dispatchHistory({ type: "replaceSingle", seed });
      }
      return;
    }

    resetRandomQueue(randomQueueStateRef.current);
  }, [slideshowMode]);

  const playbackSubtitle =
    slideshowMode === "similar"
      ? "Similar trail"
      : slideshowMode === "weighted"
        ? "Recent-weighted shuffle"
        : "Shuffle pass";
  const playbackContextLabel =
    slideshowMode === "similar"
      ? "similar trail"
      : slideshowMode === "weighted"
        ? "weighted shuffle"
        : "shuffle pass";

  // Keep the cadence timer's advance pointing at the latest goNext (the hook
  // calls it through advanceFromCadence -> goNextRef.current).
  useSafeLayoutEffect(() => {
    goNextRef.current = goNext;
  });

  // A broken image schedules a one-second retry-advance so a kiosk never sticks
  // on a 404. Track its timer so a slide change, unmount, or manual navigation
  // can cancel it — otherwise it fires late and double-advances past a photo the
  // user just navigated to.
  const imageErrorRetryTimerRef = React.useRef<number | null>(null);
  const clearImageErrorRetry = useCallback(() => {
    if (imageErrorRetryTimerRef.current !== null) {
      window.clearTimeout(imageErrorRetryTimerRef.current);
      imageErrorRetryTimerRef.current = null;
    }
  }, []);

  // Keep the timer and gesture callbacks on one entry point. Read the current
  // advance from its ref so those callbacks never keep old catalogue renders alive.
  const advanceCurrentSlide = useCallback(
    (source: SlideChangeSource, forced = false) => {
      clearImageErrorRetry();
      goNextRef.current(source, forced);
    },
    [clearImageErrorRetry],
  );
  const advanceCurrentSlideRef = React.useRef(advanceCurrentSlide);
  useSafeLayoutEffect(() => {
    advanceCurrentSlideRef.current = advanceCurrentSlide;
  }, [advanceCurrentSlide]);

  // The manual next handler (keyboard / toolbar / gesture / click / remix): a
  // fresh user intent that supersedes an in-flight topic seed.
  const advanceToNextPhoto = useCallback(() => {
    advanceCurrentSlide("user");
  }, [advanceCurrentSlide]);

  const scheduleImageErrorRetry = useCallback(() => {
    // navigator.onLine can remain true through a broken Wi-Fi connection.
    // Briefly replay the bounded cache, then probe the normal queue again.
    photoOutageUntilRef.current = Date.now() + 15_000;
    clearImageErrorRetry();
    imageErrorRetryTimerRef.current = window.setTimeout(() => {
      imageErrorRetryTimerRef.current = null;
      // A 404 auto-skip is app-driven, not a user gesture.
      advanceCurrentSlide("app");
    }, 1000);
  }, [advanceCurrentSlide, clearImageErrorRetry]);

  // Cancel any pending image-error retry on unmount.
  useEffect(() => clearImageErrorRetry, [clearImageErrorRetry]);

  // Auto-dismiss a transient error surfaced while a slide is on screen so its
  // toast doesn't pin over the photo forever. Only while a photo is showing —
  // on the boot screen the error IS the content (see the boot branch) and must
  // persist until the user acts.
  useEffect(() => {
    if (!slideshowError || currentPhotoPath === null) {
      return;
    }
    const id = window.setTimeout(() => setSlideshowError(null), 6000);
    return () => window.clearTimeout(id);
  }, [slideshowError, currentPhotoPath]);

  useEffect(() => {
    const nextSrc = getSlideshowPhotoSrc(getUpcomingPhoto());

    setBufferedPhotoSrc(nextSrc);
    setPreviousPhotoSrc(getSlideshowPhotoSrc(previousSeed(historyStateRef.current)));
  }, [currentPhotoPath?.path, getUpcomingPhoto, historyPosition.index, historyPosition.total]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      handleSlideshowKeyboardShortcut(e, {
        goNext: advanceToNextPhoto,
        goPrevious,
        togglePaused,
        exit: exitSlideshow,
        toggleMute: () => toggleClipSoundRef.current(),
        toggleLoop: () => setClipLoop((loop) => !loop),
      });
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [advanceToNextPhoto, exitSlideshow, goPrevious, togglePaused, setClipLoop]);

  useEffect(() => {
    const fullscreenDocument = document as FullscreenDocument;
    const fullscreenRoot = document.documentElement as FullscreenElement;

    setIsFullscreenSupported(
      typeof fullscreenRoot.requestFullscreen === "function" ||
        typeof fullscreenRoot.webkitRequestFullscreen === "function",
    );

    const syncFullscreenState = () => {
      const isActive = Boolean(
        document.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement,
      );
      isFullscreenActiveRef.current = isActive;
      setIsFullscreenActive(isActive);
    };

    syncFullscreenState();
    document.addEventListener("fullscreenchange", syncFullscreenState);
    document.addEventListener("webkitfullscreenchange", syncFullscreenState);

    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreenState);
      document.removeEventListener("webkitfullscreenchange", syncFullscreenState);
    };
  }, []);

  const handleFullscreenToggle = useCallback(async () => {
    const fullscreenDocument = document as FullscreenDocument;
    const fullscreenRoot = document.documentElement as FullscreenElement;

    try {
      if (document.fullscreenElement || fullscreenDocument.webkitFullscreenElement) {
        if (typeof document.exitFullscreen === "function") {
          await document.exitFullscreen();
          return;
        }
        if (typeof fullscreenDocument.webkitExitFullscreen === "function") {
          await fullscreenDocument.webkitExitFullscreen();
          return;
        }
      }

      if (typeof fullscreenRoot.requestFullscreen === "function") {
        await fullscreenRoot.requestFullscreen();
        return;
      }

      if (typeof fullscreenRoot.webkitRequestFullscreen === "function") {
        await fullscreenRoot.webkitRequestFullscreen();
        return;
      }

      setSlideshowError(
        "Fullscreen is not available on this browser. Use the browser's own full-screen controls on iPad.",
      );
    } catch (error) {
      console.error(error);
      setSlideshowError(
        "Couldn't enter fullscreen on this device. Safari on iPad can be limited here.",
      );
    }
  }, []);

  // Any touch interaction anywhere in the slideshow is a fresh user gesture —
  // use it to (re)acquire the screen wake lock, which Safari PWAs require to
  // happen inside a gesture handler. Capture-phase so taps on buttons or
  // overlays that stop propagation still trigger it.
  const handleAnyTouchStartCapture = useCallback(() => {
    if (props.disabled || isSessionWakeLockActive) {
      return;
    }
    requestSessionWakeLock().catch(console.error);
  }, [isSessionWakeLockActive, props.disabled, requestSessionWakeLock]);

  const handleImagePointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }

      event.currentTarget.setPointerCapture(event.pointerId);

      // Use the gesture to silently acquire a wake lock if not already held.
      // This is the most reliable path in Safari PWAs which block gesturer-free acquisition.
      if (!isSessionWakeLockActive && !props.disabled) {
        requestSessionWakeLock().catch(console.error);
      }

      pointerGestureRef.current = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        controlsWereVisible: controlsVisible,
      };
      setPressedLayerKey(layersRef.current[layersRef.current.length - 1]?.key ?? null);
      // Defensive reset: under normal flow the prior gesture's synthetic click
      // consumes (and self-clears) the suppress flag, but if that click never
      // reached this element (e.g. focus shift, navigation, browser quirk) the
      // flag could linger and eat the next legitimate click. Clear it on every
      // new gesture so a fresh tap always lands.
      suppressImageClickRef.current = false;
      setTouchGestureHint(null);
      liveDragRef.current = { x: 0, peekProgress: 0, pull: 0, swipe: 0, hint: null, shape: null };
      writeLiveDrag();
      setTouchArmed(false);
      // A fresh gesture takes over any leftover settle animation.
      setLayerDrag(null);
      if (isTouchOrPen(event.pointerType)) {
        setTouchPointerActive(true);
        // Arm hold-to-pause: a still touch that rests becomes a hold, pausing
        // the cadence until release. The timer is cancelled by drift (move
        // handler) and by release/cancel (clearImagePointerGesture).
        const gesture = pointerGestureRef.current;
        if (gesture && bindings.hold !== "none") {
          gesture.holdTimerId = window.setTimeout(() => {
            const current = pointerGestureRef.current;
            if (
              current !== gesture ||
              !current ||
              current.committedHorizontalDirection ||
              current.committedVerticalDirection
            ) {
              return;
            }
            current.holdTimerId = undefined;
            current.held = true;
            if (bindings.hold !== "pause") {
              actOnTouchRef.current(
                bindings.hold === "controls"
                  ? current.controlsWereVisible
                    ? "hide-controls"
                    : "show-controls"
                  : bindings.hold,
              );
            } else {
              if (!isPausedRef.current) {
                current.holdPausedCadence = true;
                setPaused(true);
              }
              setTouchHoldActive(true);
            }
            // Same tiny pulse as the swipe arm cue (no-op where unsupported).
            if (navigator.vibrate) {
              navigator.vibrate(8);
            }
          }, HOLD_TO_PAUSE_MS);
        }
      }
    },
    [
      bindings.hold,
      controlsVisible,
      isSessionWakeLockActive,
      props.disabled,
      requestSessionWakeLock,
      setPaused,
      writeLiveDrag,
    ],
  );

  const clearImagePointerGesture = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      // The press ends with the contact, however it ends — released, cancelled,
      // or capture lost — so the photograph never stays pushed in.
      setPressedLayerKey(null);
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch (error) {
        console.debug("Ignoring stale slideshow pointer capture", error);
      }

      // End any hold-to-pause: cancel a pending timer, and resume the cadence
      // only if this gesture's hold was what paused it (never undo the toolbar).
      const endingGesture = pointerGestureRef.current;
      if (endingGesture?.holdTimerId !== undefined) {
        window.clearTimeout(endingGesture.holdTimerId);
      }
      if (endingGesture?.held && endingGesture.holdPausedCadence) {
        setPaused(false);
      }
      setTouchHoldActive(false);

      pointerGestureRef.current = null;
      // On pointercancel the gesture ends without a follow-up click, so any
      // suppress flag from a prior pointerup-set commit branch must be cleared
      // — otherwise the next legitimate click could be swallowed. On pointerup
      // this resets to false too, but the up handler immediately re-sets it
      // for touch/pen so suppression still works there.
      suppressImageClickRef.current = false;
      setTouchGestureHint(null);
      // The offset and the neighbour's progress stay put: the settle animates
      // away from where the finger left them.
      const live = liveDragRef.current;
      liveDragRef.current = { ...live, pull: 0, swipe: 0, hint: null, shape: null };
      writeLiveDrag();
      setTouchPointerActive(false);
      setTouchArmed(false);
      // Cancellation has no pointerup to settle the displaced photograph.
      // The normal release handler can replace this spring-back with an exit.
      const key = layersRef.current[layersRef.current.length - 1]?.key;
      setLayerDrag((current) =>
        current && live.x !== 0 && key !== undefined
          ? { ...current, key, x: 0, settling: true }
          : null,
      );
    },
    [setPaused, writeLiveDrag],
  );

  // React attaches this handler directly, so its closure can follow the current preview.
  const handleImagePointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const gesture = pointerGestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId || !isTouchOrPen(gesture.pointerType)) {
        return;
      }

      const deltaX = event.clientX - gesture.startX;
      const deltaY = event.clientY - gesture.startY;

      // While held (paused), the gesture is inert: no hints, no drag, and the
      // release resolves to nothing. The finger resting or drifting must not
      // start navigation out of a pause.
      if (gesture.held) {
        return;
      }

      // Clear drift cancels a pending hold — it is becoming a swipe or pull.
      if (
        gesture.holdTimerId !== undefined &&
        (Math.abs(deltaX) > TAP_MAX_DRIFT_PX || Math.abs(deltaY) > TAP_MAX_DRIFT_PX)
      ) {
        window.clearTimeout(gesture.holdTimerId);
        gesture.holdTimerId = undefined;
      }

      const result = resolvePointerMove({
        deltaX,
        deltaY,
        ...(gesture.committedHorizontalDirection
          ? { committedHorizontal: gesture.committedHorizontalDirection }
          : {}),
        ...(gesture.committedVerticalDirection
          ? { committedVertical: gesture.committedVerticalDirection }
          : {}),
        controlsWereVisible: gesture.controlsWereVisible,
        bindings,
      });

      // The other axis is already committed — leave visuals untouched.
      if (result.kind === "ignore") {
        return;
      }

      // Persist any newly-committed axis direction for the rest of the gesture.
      if (result.committedHorizontal) {
        gesture.committedHorizontalDirection = result.committedHorizontal;
      }
      if (result.committedVertical) {
        gesture.committedVerticalDirection = result.committedVertical;
      }

      // Set only on a change: React renders once more for a repeated value just
      // after an update, which on the moves following each change was a full
      // re-render for nothing.
      const live = liveDragRef.current;
      if (live.hint !== result.hint) setTouchGestureHint(result.hint);
      live.hint = result.hint;
      // The slide's cue and the controls' each follow the finger, whichever way it goes.
      const progress = Math.max(result.pullProgress, result.swipeProgress);
      const turning = result.hint === "next" || result.hint === "previous";
      live.pull = turning ? 0 : progress;
      live.swipe = turning ? progress : 0;

      // Follow horizontal motion before the hint commits an axis. This must
      // not lock navigation: a small diagonal start can still become a pull.
      const dragOffset = !dragTurnsSlide(deltaX, bindings)
        ? 0
        : resolveDragOffset({
            deltaX,
            deltaY,
            dragStarted: gesture.dragStarted === true,
            ...(gesture.committedHorizontalDirection
              ? { committedHorizontal: gesture.committedHorizontalDirection }
              : {}),
            ...(gesture.committedVerticalDirection
              ? { committedVertical: gesture.committedVerticalDirection }
              : {}),
          });
      if (dragOffset !== 0) {
        gesture.dragStarted = true;
      }
      const previewSrc =
        swipeAction(deltaX, bindings) === "next" ? bufferedPhotoSrc : previousPhotoSrc;
      // The commit cue fills after 48px; a photographic reveal needs the breadth
      // of the screen. Keeping these separate avoids a near-opaque flash as soon
      // as the gesture arms.
      const previewProgress = Math.min(
        1,
        Math.abs(dragOffset) / Math.max(1, window.innerWidth * 0.6),
      );
      live.x = dragOffset;
      live.peekProgress = dragOffset === 0 ? 0 : previewProgress;
      const peek =
        dragOffset !== 0 && previewSrc
          ? { src: previewSrc, direction: -Math.sign(dragOffset) }
          : undefined;
      // State changes only when the drag starts or ends, or the neighbour it
      // uncovers changes; the offset itself is written below.
      const keepAtRest =
        gesture.committedHorizontalDirection !== undefined || (deltaX === 0 && deltaY === 0);
      const shape =
        dragOffset !== 0
          ? `${peek?.src ?? ""} ${peek?.direction ?? 0}`
          : keepAtRest
            ? live.shape
            : null;
      if (shape !== live.shape) {
        live.shape = shape;
        setLayerDrag(shape === null ? null : { x: 0, settling: false, ...(peek ? { peek } : {}) });
      }
      const top = topLayerElementRef.current;
      if (top) {
        const keep =
          gesture.dragStarted === true &&
          (gesture.committedHorizontalDirection !== undefined || (deltaX === 0 && deltaY === 0));
        top.style.transform =
          dragOffset !== 0 ? `translateX(${dragOffset}px)` : keep ? "translateX(0px)" : "";
      }
      writeLiveDrag();

      if (result.armed !== (gesture.armed === true)) setTouchArmed(result.armed);
      gesture.armed = result.armed;
      if (result.armed) {
        // Fire the commit haptic exactly once per gesture.
        if (!gesture.hapticFired) {
          gesture.hapticFired = true;
          if (navigator.vibrate) {
            navigator.vibrate(8);
          }
        }
      }
    },
    [bindings, bufferedPhotoSrc, previousPhotoSrc, writeLiveDrag],
  );

  const actOnTouch = useCallback(
    (action: GestureAction) => {
      switch (action) {
        case "next":
          advanceToNextPhoto();
          break;
        case "previous":
          goPrevious();
          break;
        case "show-controls":
          setControlsVisible(true);
          break;
        case "hide-controls":
          dismissControls();
          break;
        case "remix":
          advanceCurrentSlide("user", true);
          break;
        case "toggle-pause":
          setPaused(!isPausedRef.current);
          break;
        case "none":
          break;
      }
    },
    [
      advanceCurrentSlide,
      advanceToNextPhoto,
      dismissControls,
      goPrevious,
      setControlsVisible,
      setPaused,
    ],
  );
  useSafeLayoutEffect(() => {
    actOnTouchRef.current = actOnTouch;
  }, [actOnTouch]);

  const handleImagePointerUp = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const gesture = pointerGestureRef.current;
      clearImagePointerGesture(event);

      if (!gesture || gesture.pointerId !== event.pointerId) {
        return;
      }

      const currentTarget = event.currentTarget;
      const { action, suppressClick } = resolvePointerUpAction({
        deltaX: event.clientX - gesture.startX,
        deltaY: event.clientY - gesture.startY,
        isTouchLike: isTouchOrPen(gesture.pointerType),
        ...(gesture.held ? { held: true } : {}),
        ...(gesture.committedHorizontalDirection
          ? { committedHorizontal: gesture.committedHorizontalDirection }
          : {}),
        ...(gesture.committedVerticalDirection
          ? { committedVertical: gesture.committedVerticalDirection }
          : {}),
        controlsWereVisible: gesture.controlsWereVisible,
        tap: {
          clientX: event.clientX,
          // Deferred: only the sub-12px tap path reads layout, so a swipe or
          // pull no longer forces a reflow on release.
          getBounds: () => {
            const b = currentTarget.getBoundingClientRect();
            return { left: b.left, width: b.width };
          },
          canGoPrevious,
        },
        bindings,
      });

      // The browser synthesises a click after a touch pointerup; the resolver
      // tells us when to swallow it so a jitter or cancelled gesture can't
      // fall through to the image's onClick and silently advance.
      if (suppressClick) {
        suppressImageClickRef.current = true;
      }

      // Settle the drag: freeze the offset onto the layer that was dragged
      // (the still-current top), then transition it to its target — off-screen
      // for a committed swipe (it glides out under the incoming fade), back to
      // rest for anything else.
      const topLayerKey = layersRef.current[layersRef.current.length - 1]?.key;
      const releaseDragOffset = resolveDragOffset({
        deltaX: event.clientX - gesture.startX,
        deltaY: event.clientY - gesture.startY,
        dragStarted: gesture.dragStarted === true,
        ...(gesture.committedHorizontalDirection
          ? { committedHorizontal: gesture.committedHorizontalDirection }
          : {}),
        ...(gesture.committedVerticalDirection
          ? { committedVertical: gesture.committedVerticalDirection }
          : {}),
      });
      if (
        isTouchOrPen(gesture.pointerType) &&
        dragTurnsSlide(event.clientX - gesture.startX, bindings) &&
        releaseDragOffset !== 0 &&
        topLayerKey !== undefined
      ) {
        // Tap jitter now has visual feedback too, but is still a tap: only a
        // committed swipe should send the photograph gliding off-screen.
        const exiting =
          Math.abs(releaseDragOffset) >= DEFAULT_GESTURE_THRESHOLDS.swipeCommitPx &&
          (action === "next" || (action === "previous" && canGoPrevious));
        const exitDistance = Math.max(window.innerWidth * 0.6, Math.abs(releaseDragOffset) + 160);
        setLayerDrag((current) => ({
          ...current,
          key: topLayerKey,
          x: exiting ? Math.sign(releaseDragOffset) * exitDistance : 0,
          settling: true,
        }));
      } else {
        setLayerDrag(null);
      }

      actOnTouch(action);
    },
    [actOnTouch, bindings, canGoPrevious, clearImagePointerGesture],
  );

  const getCurrentPhotoLink = useCallback((): string => {
    const photoPath = currentEntry(historyStateRef.current)!.seed.path;

    return buildSlideshowPermalink({
      origin: window.location.origin,
      mode: slideshowMode,
      photoPath,
      anniversary,
      ...(filter ? { filter } : {}),
      ...(topic ? { topic } : {}),
      // The link reproduces what the sender was watching, clips included.
      clips: playClips,
      muted: clipMuted,
      loop: clipLoop,
      volume: clipVolume,
    });
  }, [anniversary, filter, slideshowMode, topic, playClips, clipMuted, clipLoop, clipVolume]);

  const copyCurrentPhotoLink = useCallback(async () => {
    const photoLink = getCurrentPhotoLink();

    try {
      await copyToClipboard(photoLink);
      if (!catalogueMountedRef.current) return;
      setCopiedPhotoLink(true);
      if (copiedPhotoTimerRef.current !== null) window.clearTimeout(copiedPhotoTimerRef.current);
      copiedPhotoTimerRef.current = window.setTimeout(() => {
        copiedPhotoTimerRef.current = null;
        setCopiedPhotoLink(false);
      }, 1800);
    } catch (err) {
      console.error("Failed to copy slideshow photo link", err);
      setSlideshowError("Could not copy photo link");
    }
  }, [getCurrentPhotoLink]);

  // Hand off the current photo to the iOS / Android system share sheet. Falls
  // back to clipboard copy when Web Share isn't available (desktop Safari,
  // most desktop browsers other than Chrome on macOS).
  const shareCurrentPhoto = useCallback(async () => {
    const photoLink = getCurrentPhotoLink();
    const sharePath = currentEntry(historyStateRef.current)!.seed.path;
    // invariant: album media paths are `../albums/<album>/<photo>`
    const albumName = sharePath.split("/")[2]!;
    const photoName = sharePath.split("/")[3]!;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: photoName,
          text: `From ${albumName}`,
          url: photoLink,
        });
        return;
      } catch (err) {
        // User cancelled, or the platform rejected the share — fall through
        // to clipboard so something still happens.
        console.debug("Web Share cancelled or unavailable", err);
      }
    }
    await copyCurrentPhotoLink();
  }, [copyCurrentPhotoLink, getCurrentPhotoLink]);

  // Long-press the Context icon to dump info about the currently-displayed
  // media — URL, decoded dimensions, byte size. Mostly a debug affordance
  // for verifying the resized-image variant being served on real devices
  // (e.g. confirming whether the iPad PWA is loading @3200 vs @1600). A clip's
  // slide is a <video>, so the same dump has to read a media element of either
  // kind rather than the <img> it used to assume.
  const inspectCurrentImage = useCallback(async () => {
    const element = document.querySelector('[data-media-kind]:not([aria-hidden="true"])') as
      | HTMLImageElement
      | HTMLVideoElement
      | null;
    if (!element) return;
    const src = element.currentSrc || element.src;
    const isVideo = element instanceof HTMLVideoElement;
    const decoded = isVideo
      ? `${element.videoWidth}×${element.videoHeight}`
      : `${element.naturalWidth}×${element.naturalHeight}`;
    const box = element.getBoundingClientRect();
    const displayed = `${Math.round(box.width)}×${Math.round(box.height)}`;
    let sizeKb: string | null = null;
    try {
      const head = await fetchWithDeadline(src, { method: "HEAD", cache: "no-store" });
      const bytes = head.headers.get("content-length");
      if (bytes) {
        sizeKb = `${(parseInt(bytes, 10) / 1024).toFixed(0)} KB`;
      }
    } catch {
      // ignore — HEAD might fail on some hosts; still show what we have.
    }
    const dpr = window.devicePixelRatio;
    const lines = [
      src,
      `decoded ${decoded}`,
      `displayed ${displayed} @ ${dpr.toFixed(2)}× DPR`,
      sizeKb ? `bytes ${sizeKb}` : null,
    ].filter(Boolean);
    if (catalogueMountedRef.current) alert(lines.join("\n"));
  }, []);

  const activePhotoSrc = getSlideshowPhotoSrc(currentPhotoPath);
  const isRemix = remixCompanions.length > 0;

  // Clips this session has given up on: one that errored (a codec the browser
  // lacks, an uncached MP4 offline) or whose first frame never came. Each is
  // shown as its poster frame from then on — the clip's own picture — instead
  // of the slide being skipped, so a clip can never cost the show a slide.
  const [unplayableClips, setUnplayableClips] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const showClipAsPoster = useCallback((path: string) => {
    setUnplayableClips((previous) =>
      previous.has(path) ? previous : new Set([...previous, path]),
    );
  }, []);
  // "For the session" on a kiosk is weeks. A clip that failed while the
  // network was away is given another chance when it comes back, as the photo
  // outage window already is.
  useEffect(() => {
    const online = () => setUnplayableClips((previous) => (previous.size ? new Set() : previous));
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);
  // Under reduced motion a clip is its poster, as a hover thumbnail refuses to
  // arm there: a picture that starts moving by itself is the motion being
  // asked not to happen.
  const [prefersReducedMotion, setPrefersReducedMotion] = React.useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPrefersReducedMotion(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  // A clip that has played its once settles back to its poster for the rest of
  // its slide, through the same cross-fade a failed clip takes. It is the slide
  // that remembers, not the session: the mark goes as soon as the slide moves
  // on, so the next time the clip is on screen — "Previous" back to it, or its
  // turn coming round again — it plays again.
  const [finishedClipRow, setFinishedClipRow] = React.useState<RandomPhotoRow | null>(null);
  useEffect(() => {
    if (finishedClipRow && finishedClipRow !== currentPhotoPath) setFinishedClipRow(null);
  }, [currentPhotoPath, finishedClipRow]);

  // Grid cells always use stills. Changing clip settings must not remount
  // a grid or start a second fade between identical pictures.
  const currentCells = React.useMemo(() => {
    if (!currentPhotoPath || !activePhotoSrc) return [];
    const toCell = (row: RandomPhotoRow, src: string): SlideCell => {
      const cell: SlideCell = { path: row.path, src };
      // An external is indexed as a video but has no transcoded MP4.
      if (
        remixCompanions.length === 0 &&
        playClips &&
        !prefersReducedMotion &&
        row.mediaKind === "video" &&
        isPlayableClipPath(row.path) &&
        !unplayableClips.has(row.path) &&
        row !== finishedClipRow
      ) {
        cell.mediaKind = "video";
      }
      return cell;
    };
    return [
      toCell(currentPhotoPath, activePhotoSrc),
      ...remixCompanions.map((companion) => toCell(companion, getSlideshowPhotoSrc(companion)!)),
    ];
  }, [
    currentPhotoPath,
    activePhotoSrc,
    remixCompanions,
    playClips,
    prefersReducedMotion,
    unplayableClips,
    finishedClipRow,
  ]);

  const currentSnapshot = React.useMemo(() => buildSlideSnapshot(currentCells), [currentCells]);
  // Identity of the slide on screen. Changes on a normal advance AND when a
  // single photo gains async remix companions — both push a fresh layer.
  const slideKey = slideKeyOf(currentSnapshot);

  // Push the current slide as a new top layer whenever its identity changes;
  // the same key just refreshes its snapshot.
  const topLayerElementRef = React.useRef<HTMLElement | null>(null);
  const [decoded, setDecoded] = React.useState<{ key: string; sources: string[] } | null>(null);
  const topLayer = layers.at(-1);
  const paintOrder = React.useMemo(
    () => layers.slice().sort((a, b) => (a.mountOrder ?? 0) - (b.mountOrder ?? 0)),
    [layers],
  );
  const mountedKey = topLayer?.key === slideKey ? slideKey : null;
  const incomingReady = mountedKey !== null && decoded?.key === mountedKey;
  const revealed = incomingReady && topLayer?.loaded === true;

  useEffect(() => {
    if (!slideKey || !currentSnapshot) {
      setLayers([]);
      return;
    }
    // Going back to the swiped slide cancels its pending preview too.
    setLayerDrag((drag) => (drag?.settling && drag.x && drag.key === slideKey ? null : drag));
    setLayers((prev) => pushLayer(prev, slideKey, currentSnapshot));
  }, [slideKey, currentSnapshot]);

  // The route can advance a render before the keyed DOM changes. Never let
  // an outgoing video supply readiness for its replacement.
  useSafeLayoutEffect(() => {
    setDecoded(null);
    clearImageErrorRetry();
    const element = topLayerElementRef.current;
    if (!element || !mountedKey) return;
    return watchSlideMedia(
      element,
      (sources) => setDecoded({ key: mountedKey, sources }),
      scheduleImageErrorRetry,
    );
  }, [mountedKey, clearImageErrorRetry, scheduleImageErrorRetry]);

  // A cancelled transition or reduced motion can suppress transitionend.
  // Bound the wait for a prior pair without blocking an actual reversal.
  const priorFade = waitingForFade(layers);
  // Reveal the top layer once decoded: it fades in while every other layer
  // fades out — the cross-fade. Normally two animation frames paint opacity:0
  // first, so preloaded photos still fade in. A visible iframe whose frames
  // stall can continue through the scheduler's timer fallback.
  useEffect(() => {
    if (!incomingReady || !slideKey || revealed) return;
    if (priorFade) {
      const fallback = window.setTimeout(() => {
        settleLayerOpacity(topLayerElementRef.current, { finishOverdue: true });
        setLayers((prev) => revealLayers(prev, slideKey));
      }, CROSSFADE_MS + 100);
      return () => window.clearTimeout(fallback);
    }
    let cancelInner = () => {};
    const cancelOuter = scheduleSlideshowFrame(() => {
      cancelInner = scheduleSlideshowFrame(() => {
        settleLayerOpacity(topLayerElementRef.current);
        setLayers((prev) => revealLayers(prev, slideKey));
      });
    });
    return () => {
      cancelOuter();
      cancelInner();
    };
  }, [incomingReady, slideKey, priorFade, revealed]);

  useSafeLayoutEffect(() => {
    if (revealed) pairLayerFades(topLayerElementRef.current);
  }, [revealed, slideKey]);

  // Boot/settings messages deliberately do not claim readiness. A new runtime
  // may replace the shell's retained photograph only once actual decode AND
  // the reveal have completed. Checking the rendered opacity also handles
  // reduced motion (which need not emit transitionend) and Safari resumption.
  const reportPresented = useSlideshowRuntimeHealth({
    enabled: Boolean(props.managedCodeReload),
    photo: currentPhotoPath?.path ?? null,
    slideKey,
    paused: isPaused,
    nextAdvanceAt: nextAdvanceAt ?? null,
  });
  useEffect(() => {
    if (!props.managedCodeReload || !revealed || !decoded) return;
    let cancelFrame = () => {};
    const revealStartedAt = performance.now();
    const reportWhenPresented = () => {
      const element = topLayerElementRef.current;
      if (element) finishStalledSlideshowReveal(element, performance.now() - revealStartedAt);
      if (!element || Number(getComputedStyle(element).opacity) < 0.999) {
        cancelFrame = scheduleSlideshowFrame(reportWhenPresented);
        return;
      }
      window.parent.postMessage(
        {
          type: SLIDESHOW_RUNTIME_STATE_MESSAGE,
          buildVersion: BUILD_VERSION,
          presentation: {
            sources: decoded.sources,
            cover: showCover,
          },
        },
        window.location.origin,
      );
      reportPresented(decoded.key);
    };
    cancelFrame = scheduleSlideshowFrame(reportWhenPresented);
    return () => cancelFrame();
  }, [props.managedCodeReload, revealed, decoded, showCover, reportPresented]);

  const {
    registerVideoElement,
    clipShouldPlay,
    effectiveClipMuted,
    soundBlocked,
    volumeAdjustable,
    toggleClipSound,
  } = useClipPlayback({
    mountedKey,
    revealed,
    isPaused,
    playClips,
    clipMuted,
    setClipMuted,
    clipVolume,
    fadeMs: CROSSFADE_MS,
  });
  useSafeLayoutEffect(() => {
    toggleClipSoundRef.current = toggleClipSound;
  });

  // Only send a layer off-screen when a replacement is ready to take its
  // place. A one-photo pool or a pending lookup leaves the same key on top.
  const settleSwipe = React.useEffectEvent((key: string, x: number) => {
    if (slideKey === key) {
      setLayerDrag((drag) => (drag ? { ...drag, x: 0 } : null));
      return;
    }
    // Continue a little beyond the finger while decode catches up. Leave
    // most of the photograph visible even for a long drag on a slow link.
    const pendingX =
      Math.sign(x) * Math.min(window.innerWidth * 0.36, Math.abs(liveDragRef.current.x) + 28);
    setLayers((current) =>
      current.map((layer) =>
        layer.key === key ? { ...layer, exit: { pendingX, targetX: x } } : layer,
      ),
    );
  });
  useSafeLayoutEffect(() => {
    // Decide once on release. Reversing the fade is a new navigation.
    if (layerDrag?.settling && layerDrag.x && layerDrag.key) {
      settleSwipe(layerDrag.key, layerDrag.x);
    }
  }, [layerDrag]);

  // When the drag ends — however it ends — take the neighbour back down too: a
  // preview no longer being uncovered falls back to an opacity drawn from its
  // last progress, and by then it holds the photograph after the new one, which
  // showed through a portrait's letterbox until the next touch.
  useSafeLayoutEffect(() => {
    if (layerDrag && !layerDrag.settling) writeLiveDrag();
    if (!layerDrag && liveDragRef.current.peekProgress !== 0) {
      liveDragRef.current.peekProgress = 0;
      writeLiveDrag();
    }
  }, [layerDrag, writeLiveDrag]);
  // A dragged layer can be removed by its opacity fade before its transform
  // transition reports completion; drop the stale offset so a later layer
  // with a recycled position cannot inherit it.
  useEffect(() => {
    if (
      layerDrag?.settling &&
      layerDrag.key !== undefined &&
      !layers.some((l) => l.key === layerDrag.key)
    ) {
      setLayerDrag(null);
    }
  }, [layers, layerDrag]);
  useEffect(() => {
    if (!slideKey) return;
    if (revealed) return;
    // A clip whose first frame has not come shows its poster instead; the
    // poster is then a slide like any other, with its own deadline. A remix
    // grid is stills whatever its seed is, so a slow grid is never a hung clip.
    const hungClip =
      !isRemix && currentCells[0]?.mediaKind === "video" ? currentCells[0].path : null;
    // The deadline measures a clip that was asked to play. Paused or hidden it
    // was not — and on iOS it fetches nothing until it is — so giving up then
    // retired a clip that had done nothing wrong.
    if (hungClip && !clipShouldPlay) return;
    const t = window.setTimeout(
      () => (hungClip ? showClipAsPoster(hungClip) : advanceCurrentSlideRef.current("app")),
      6000,
    );
    return () => window.clearTimeout(t);
  }, [slideKey, revealed, currentCells, showClipAsPoster, isRemix, clipShouldPlay]);

  const finishFade = useCallback((key: string) => setLayers((prev) => removeLayer(prev, key)), []);
  const finishSettle = useCallback(() => setLayerDrag(null), []);
  const finishClip = useCallback(() => {
    if (mountedKey && !clipLoop && currentPhotoPath) setFinishedClipRow(currentPhotoPath);
  }, [mountedKey, clipLoop, currentPhotoPath]);
  const layerHandlers = React.useMemo(
    () => ({
      onPointerDown: handleImagePointerDown,
      onPointerMove: handleImagePointerMove,
      onPointerCancel: clearImagePointerGesture,
      onPointerUp: handleImagePointerUp,
      onClick: () => {
        if (suppressImageClickRef.current) {
          suppressImageClickRef.current = false;
          return;
        }
        advanceToNextPhoto();
      },
    }),
    [
      handleImagePointerDown,
      handleImagePointerMove,
      clearImagePointerGesture,
      handleImagePointerUp,
      advanceToNextPhoto,
    ],
  );

  const slidePhotos = React.useMemo(
    () => (currentPhotoPath ? [currentPhotoPath, ...remixCompanions] : []),
    [currentPhotoPath, remixCompanions],
  );
  const settings = React.useMemo(
    () => ({
      mode: slideshowMode,
      ...(filter ? { filter } : {}),
      ...(topic ? { topic } : {}),
      delay: timeDelay / 1000,
      shuffle: shuffleHistorySize,
      ...overlayParams(overlay),
      volume: clipVolume,
      cover: showCover,
      time: timeAware,
      remix: remixEnabled,
      align_cadence: alignCadence,
      clips: playClips,
      muted: clipMuted,
      loop: clipLoop,
      anniversary,
    }),
    [
      slideshowMode,
      filter,
      topic,
      timeDelay,
      shuffleHistorySize,
      overlay,
      clipVolume,
      showCover,
      timeAware,
      remixEnabled,
      alignCadence,
      playClips,
      clipMuted,
      clipLoop,
      anniversary,
    ],
  );
  const applyPreset = useCallback(
    (search: string) => {
      const query = new URLSearchParams(search);
      query.delete("shell");
      query.delete("shellVersion");
      if (props.managedCodeReload) navigateFromSlideshow("/slideshow/shell?" + query);
      else window.location.replace("/slideshow?" + query);
    },
    [props.managedCodeReload, navigateFromSlideshow],
  );

  const presets = React.useMemo(
    () => <SlideshowPresets query={presetQuery(settings)} apply={applyPreset} />,
    [settings, applyPreset],
  );
  const filmstrip = React.useMemo(
    () =>
      controlsVisible ? (
        <SlideshowFilmstrip
          state={historyState}
          onSelect={(index) => showHistoryPhoto(index, "user")}
        />
      ) : null,
    [controlsVisible, historyState, showHistoryPhoto],
  );

  // Keep the memoised toolbar independent of drag, decode and fade state.
  const toolbarActions = React.useMemo(
    () => ({
      onToggleAnniversary: () =>
        applyPreset(presetQuery({ ...settings, anniversary: !settings.anniversary })),
      onToggleTimeAware: () => setTimeAware((value) => !value),
      onToggleRemix: () => setRemixEnabled((value) => !value),
      onTogglePlayClips: () => setPlayClips((value) => !value),
      onToggleClipLoop: () => setClipLoop((value) => !value),
      onChangeOverlay: (change: Partial<SlideshowOverlaySettings>) =>
        setOverlay((current) => ({ ...current, ...change })),
      onToggleCover: () => setShowCover((value) => !value),
      onToggleLongTimings: () => setShowLongTimings((value) => !value),
      onRemixNow: () => advanceCurrentSlide("user", true),
      onToggleAlign: () => {
        setAlignCadence(!alignCadence);
        if (!alignCadence) alignNextChangeToCadence();
      },
      onCheckDataVersion: () => {
        void checkForDbUpdates();
      },
      onToggleFullscreen: () => {
        void handleFullscreenToggle().catch(console.error);
      },
      onTryWakeLock: () => {
        void requestSessionWakeLock().catch(console.error);
      },
      onSubmitTopic: (value: string) => {
        void seedTopic(value);
      },
      onInspectImage: () => {
        void inspectCurrentImage();
      },
      onCopyLink: () => {
        void copyCurrentPhotoLink();
      },
      onShare: () => {
        void shareCurrentPhoto();
      },
    }),
    [
      applyPreset,
      settings,
      setTimeAware,
      setRemixEnabled,
      setPlayClips,
      setClipLoop,
      setOverlay,
      setShowCover,
      setShowLongTimings,
      advanceCurrentSlide,
      setAlignCadence,
      alignCadence,
      alignNextChangeToCadence,
      checkForDbUpdates,
      handleFullscreenToggle,
      requestSessionWakeLock,
      seedTopic,
      inspectCurrentImage,
      copyCurrentPhotoLink,
      shareCurrentPhoto,
    ],
  );

  if (currentPhotoPath === null) {
    // Effective download progress for whichever database the current mode is
    // waiting on. The ProgressBar hides itself at 100%, so once the download
    // finishes we keep a "Preparing slideshow…" status visible until the first
    // slide commits (currentPhotoPath stops being null) rather than dropping to
    // a featureless black screen while fetchSlideshowPhotos resolves.
    const bootProgress =
      slideshowMode === "similar" && !embeddingsDatabase ? embeddingsProgress : progress;
    return (
      <div className={styles.progressBarContainer}>
        <div className={styles.hiddenThemeToggle}>
          <ThemeToggle />
        </div>
        {slideshowError ? (
          <div className={commonStyles.toast} role="alert">
            {slideshowError}{" "}
            {databaseError && !database ? (
              <Button size="compact" onClick={() => retryDatabase()}>
                Try again
              </Button>
            ) : null}{" "}
            <Link
              href="/"
              className={styles.bootHomeLink}
              onClick={(event) => {
                if (isModifiedClick(event)) return;
                event.preventDefault();
                exitSlideshow();
              }}
            >
              Back to home
            </Link>
          </div>
        ) : (
          <div className={styles.bootScreen}>
            {/* One persistent bar: while downloading it shows progress, then it
                stays full and its label becomes "Preparing slideshow…". Keeping
                it a single element means nothing swaps, so "Exit to home" never
                shifts. */}
            <ProgressBar
              progress={bootProgress}
              hideIfComplete={false}
              {...(bootProgress >= 100 ? { label: "Preparing slideshow…" } : {})}
            />
            <Link
              href="/"
              className={styles.bootHomeLink}
              onClick={(event) => {
                if (isModifiedClick(event)) return;
                event.preventDefault();
                exitSlideshow();
              }}
            >
              Exit to home
            </Link>
          </div>
        )}
      </div>
    );
  }

  // invariant: album media paths are `../albums/<album>/<photo>`
  const albumName = currentPhotoPath.path.split("/")[2]!;
  const photoName = currentPhotoPath.path.split("/")[3]!;
  const photoBlock: PhotoBlock = {
    kind: "photo",
    id: "",
    data: {
      src: activePhotoSrc!,
    },
    _build: {
      height: 0,
      width: 0,
      exif: {},
      tags: {},
      srcset: [],
    },
  };

  // A clip's slide plays the clip itself — muted by default and with no
  // controls, but with sound when the settings ask for it — so its accessible
  // name is the one place that says plainly which slides are video.
  const photoAltText = getPhotoAltText(
    photoBlock,
    currentPhotoPath?.mediaKind === "video" ? "Slideshow video" : "Slideshow photo",
  );

  // Diagnostics is another document; it is told what to come back to.
  const diagnosticsHref = buildSlideshowDiagnosticsHref(
    new URLSearchParams({
      ...(anniversary ? { anniversary: "1" } : {}),
      ...(filter ? { filter } : {}),
      ...(topic ? { topic } : {}),
    }).toString(),
  );

  return (
    <>
      <Seo
        title={formatPageTitle("Slideshow")}
        description="Play a fullscreen slideshow from the photo archive."
        pathname="/slideshow"
        noindex
        jsonLd={buildCollectionPageJsonLd(
          {
            name: formatPageTitle("Slideshow"),
            description: "Play a fullscreen slideshow from the photo archive.",
            pathname: "/slideshow",
          },
          siteOrigin,
        )}
      />

      <div
        role="main"
        className={styles.container}
        data-controls-visible={String(controlsVisible)}
        data-fullscreen-active={String(isFullscreenActive)}
        data-paused={String(isPaused)}
        data-touch-active={String(touchPointerActive)}
        data-dragging={String(layerDrag !== null && !layerDrag.settling)}
        data-touch-armed={String(touchArmed)}
        data-touch-hold={String(touchHoldActive)}
        ref={stageRef}
        onPointerDownCapture={extendControlsHideDeadline}
        onPointerMoveCapture={(event) => {
          if (event.buttons || (event.pointerType === "mouse" && isRealMouseMove(event))) {
            extendControlsHideDeadline();
          }
        }}
        onTouchStartCapture={handleAnyTouchStartCapture}
      >
        {isFullscreenActive ? (
          <button
            className={styles.fullscreenExitButton}
            type="button"
            aria-label="Exit fullscreen"
            title="Exit fullscreen"
            onClick={() => {
              handleFullscreenToggle().catch(console.error);
            }}
          >
            Exit full
          </button>
        ) : null}

        {slideshowError ? (
          <div className={styles.errorToast} role="status">
            <span className={styles.errorToastMessage}>{slideshowError}</span>
            <button
              className={styles.errorToastDismiss}
              type="button"
              aria-label="Dismiss"
              onClick={() => setSlideshowError(null)}
            >
              <Icon kind="close" />
            </button>
          </div>
        ) : null}

        {!isCoarsePointer ? (
          <>
            {["top", "bottom"].map((edge) => (
              <div
                key={edge}
                className={styles.toolbarTrigger}
                data-edge={edge}
                aria-hidden="true"
                onMouseMove={(event) => {
                  if (isRealMouseMove(event)) showControlsForDesktop();
                }}
              />
            ))}
          </>
        ) : null}
        {showControlsHint && !touchPointerActive ? (
          <div className={styles.toolbarHint} aria-hidden="true">
            {isCoarsePointer
              ? `${CONTROLS_TOUCH[touchForControls(bindings)]} for controls`
              : "Controls are at the top and bottom edges"}
          </div>
        ) : null}
        {isCoarsePointer ? (
          <div
            className={styles.touchAffordances}
            data-touch-hint={touchGestureHint ?? "idle"}
            data-controls-visible={String(controlsVisible)}
            data-touch-active={String(touchPointerActive)}
            data-touch-armed={String(touchArmed)}
            data-touch-hold={String(touchHoldActive)}
            data-tap-turns={bindings.tap === "next" && bindings.tapLeft === "previous"}
            aria-hidden="true"
            ref={touchAffordancesRef}
          >
            {/* Top affordance removed — the toolbar slides down over the
                same area when the user pulls, so the hint is redundant. */}
            <div className={styles.touchBottomAffordance}>
              {touchGestureHint === "hide" || touchGestureHint === bindings.swipeUp ? (
                <span className={styles.touchPullChevron}>
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path
                      d="M5 12l5-5 5 5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              ) : null}
              <span className={styles.touchAffordanceLabel}>
                {touchGestureHint === "hide"
                  ? "Hide controls"
                  : touchGestureHint === "pause"
                    ? isPaused
                      ? "Play"
                      : "Pause"
                    : "◫ Remix now"}
              </span>
            </div>
            <div className={styles.touchSideAffordanceLeft}>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M12 5l-5 5 5 5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className={styles.touchSideAffordanceRight}>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M8 5l5 5-5 5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className={styles.touchHoldPill}>
              <span className={styles.touchHoldPillLabel}>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <rect x="2" y="1.5" width="3" height="9" rx="1" fill="currentColor" />
                  <rect x="7" y="1.5" width="3" height="9" rx="1" fill="currentColor" />
                </svg>
                Paused
              </span>
            </div>
          </div>
        ) : null}
        {isCoarsePointer &&
        isSessionWakeLockSupported &&
        !isSessionWakeLockActive &&
        !controlsVisible &&
        !touchPointerActive ? (
          <div className={styles.wakeLockNudge} aria-hidden="true">
            Tap anywhere to keep the screen awake
          </div>
        ) : null}

        <SlideshowToolbar
          {...(isCoarsePointer ? { bindings, onChangeBindings: setBindings } : {})}
          anniversary={anniversary}
          noAnniversaries={noAnniversaries}
          {...toolbarActions}
          presets={presets}
          filmstrip={filmstrip}
          onFocusCapture={showControlsForDesktop}
          onPointerOverToolbar={setIsPointerOverToolbar}
          poolStats={poolStats}
          dataVersionLabel={searchDbVersion?.label ?? null}
          dataVersionTitle={searchDbVersion?.title ?? null}
          isCheckingDataVersion={isCheckingSearchDbVersion}
          sessionStartedAt={props.shellSessionStart ?? runtimeStartedAt}
          codeBuiltAt={BUILD_METADATA.builtAt}
          {...(filter ? { filter } : {})}
          albumName={albumName}
          photoName={photoName}
          playbackSubtitle={playbackSubtitle}
          playbackContextLabel={playbackContextLabel}
          onExit={exitSlideshow}
          onNavigate={navigateFromSlideshow}
          slideshowMode={slideshowMode}
          onSelectMode={handleSelectMode}
          timeAware={timeAware}
          remixEnabled={remixEnabled}
          playClips={playClips}
          clipMuted={clipMuted}
          onToggleClipMuted={toggleClipSound}
          clipLoop={clipLoop}
          clipVolume={clipVolume}
          onChangeClipVolume={setClipVolume}
          volumeAdjustable={volumeAdjustable}
          isClipSlide={currentPhotoPath.mediaKind === "video"}
          diagnosticsHref={diagnosticsHref}
          onKeyboardFocusChange={setKeyboardFocusInControls}
          isPaused={isPaused}
          onTogglePaused={togglePaused}
          canGoPrevious={canGoPrevious}
          onPrevious={goPrevious}
          onNext={advanceToNextPhoto}
          onHide={hideDesktopControls}
          toolbarRef={toolbarRef}
          overlay={overlay}
          showCover={showCover}
          isFullscreenActive={isFullscreenActive}
          isFullscreenSupported={isFullscreenSupported}
          isWakeLockActive={isSessionWakeLockActive}
          isWakeLockSupported={isSessionWakeLockSupported}
          timeDelay={timeDelay}
          onSelectDelay={setTimeDelayAndUrl}
          showLongTimings={showLongTimings}
          pausedRemainingMs={pausedRemainingMs}
          nextAdvanceAt={nextAdvanceAt}
          controlsVisible={controlsVisible}
          alignCadence={alignCadence}
          topic={topic}
          topicBusy={topicBusy}
          topicBusyLabel={
            topicAwaitingEmbeddings
              ? "Loading embeddings…"
              : topicProgress !== null && topicProgress < 100
                ? `Seeding… ${Math.round(topicProgress)}%`
                : "Seeding…"
          }
          topicError={topicError}
          onClearTopic={clearTopic}
          copiedPhotoLink={copiedPhotoLink}
        />

        {/* A clip slide's own mark: sound state, length, and the press that
            changes the first. Outside the layer stack, so pressing it is not
            the tap that advances. */}
        {!isRemix && currentCells[0]?.mediaKind === "video" ? (
          <SlideshowClipChip
            muted={effectiveClipMuted || soundBlocked}
            soundBlocked={soundBlocked}
            durationSeconds={currentPhotoPath.durationSeconds}
            controlsVisible={controlsVisible}
            onToggle={toggleClipSound}
          />
        ) : null}

        <SlideshowBottomBar
          slidePhotos={slidePhotos}
          overlay={overlay}
          timeAware={timeAware}
          remixStrategy={remixStrategy}
          remixVectorScore={remixVectorScore}
        />

        {/* What the drag uncovers: the photograph it is heading towards, coming
            up from under the stack as the finger travels. Without it a swipe
            revealed the page behind the slide, which is a black void. Which way
            the gesture is going is the sign of its offset — left for the next
            photograph, right for the previous — and a remix slide peeks with its
            seed frame, since one image is the hint and the real layout arrives a
            moment later. */}
        <SlideshowDragPreview
          nextSrc={bufferedPhotoSrc === photoBlock.data.src ? null : bufferedPhotoSrc}
          previousSrc={previousPhotoSrc}
          peek={dragPeek}
          settling={layerDrag?.settling === true && !waitingForSwipe}
          cover={showCover}
        />

        {/* Keep mounted nodes in insertion order through a reversal. Only
            the logical top receives input, regardless of its DOM position. */}
        {paintOrder.map((layer) => (
          <SlideshowLayer
            key={layer.key}
            layer={layer}
            isTop={layer === topLayer}
            pressed={pressedLayerKey === layer.key}
            cover={showCover}
            muted={effectiveClipMuted}
            loop={clipLoop}
            alt={photoAltText}
            drag={layerDrag}
            waitingForSwipe={waitingForSwipe}
            topRef={topLayerElementRef}
            registerVideo={registerVideoElement}
            onClipError={showClipAsPoster}
            onClipEnd={finishClip}
            onFadeEnd={finishFade}
            onSettle={finishSettle}
            handlers={layerHandlers}
          />
        ))}
      </div>
    </>
  );
};

export default SlideshowScreen;
