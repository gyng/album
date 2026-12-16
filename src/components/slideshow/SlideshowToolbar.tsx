import { useDisplayTime } from "./useDisplayTime";
import { Icon } from "../ui/Icon";
import { mergeCssModuleStyles } from "../../util/mergeCssModuleStyles";
import React from "react";
import { AppLink as Link } from "../platform";
import sharedStyles from "./SlideshowShared.module.css";
import localStyles from "./SlideshowToolbar.module.css";
import commonStyles from "../../styles/common.module.css";
import { buttonStyles, Input } from "../ui";
import { SlideshowMode, DetailsAlignment } from "../../util/slideshowUrl";
import { PoolStats, formatNewestPhotoDate } from "../../util/slideshowQueue";
import { getRelativeTimeString } from "../../util/time";
import { isModifiedClick, SLIDESHOW_DIAGNOSTICS_HREF } from "../../util/slideshowShell";
import { SITE_NAME } from "../../lib/seo";

const styles = mergeCssModuleStyles(
  sharedStyles,
  localStyles,
  [
    "brandCopy",
    "brandLink",
    "brandLogo",
    "brandSubtitle",
    "brandTitle",
    "controlButtons",
    "controlCopy",
    "controlGroup",
    "controlHeader",
    "controlLogo",
    "controlMeta",
    "controlTitle",
    "countdown",
    "countdownTime",
    "hideProgress",
    "hideProgressRing",
    "moreSettings",
    "moreSettingsOpen",
    "moreToggle",
    "playbackButtons",
    "playbackCluster",
    "playbackCopy",
    "playbackDivider",
    "playbackGroup",
    "playbackHeader",
    "playbackHideGroup",
    "playbackLogo",
    "playbackModifier",
    "playbackSubtitle",
    "playbackTitle",
    "poolStats",
    "poolStatsCheck",
    "poolStatsCount",
    "poolStatsLink",
    "poolStatsNewest",
    "poolStatsSpan",
    "secondarySessionControl",
    "sessionActionCopy",
    "sessionActionIcon",
    "sessionAwakeButton",
    "sessionAwakeButtonActive",
    "sessionAwakeIndicator",
    "sessionDock",
    "sessionProgress",
    "toolbar",
    "toolbarCloseButton",
    "toolbarCloseGrip",
    "topicForm",
    "topicInput",
    "topicSeedButton",
    "topicChip",
    "topicChipLabel",
    "topicDismiss",
    "topicError",
    "volumeControl",
    "volumeLabel",
    "volumeSlider",
    "volumeValue",
  ],
  ["toolbar"],
);

// The slideshow's control panel. Presentational: every value and action is
// supplied by the page, which owns the state and the imperative side effects
// (promises, refs). Lifted out of pages/slideshow/index.tsx to keep that file
// focused on orchestration.
export type SlideshowToolbarProps = {
  anniversary?: boolean;
  noAnniversaries?: boolean;
  onToggleAnniversary?: () => void;
  presets?: React.ReactNode;
  filmstrip?: React.ReactNode;
  // Container interaction
  onFocusCapture: () => void;
  onPointerOverToolbar: (over: boolean) => void;
  // Keyboard focus (`:focus-visible`) entered or left the toolbar. A press with
  // a finger or mouse focuses a button too, and must not hold the panel open.
  onKeyboardFocusChange?: (within: boolean) => void;

  // Pool / context
  poolStats: PoolStats;
  dataVersionLabel: string | null;
  dataVersionTitle: string | null;
  isCheckingDataVersion: boolean;
  onCheckDataVersion: () => void;
  // When this viewing session began — the PWA shell's own start when one is
  // hosting the slideshow, otherwise this document's. Null until known.
  sessionStartedAt: number | null;
  // ISO build timestamp of the running code, so a kiosk shows how stale it is.
  codeBuiltAt: string | null;
  filter?: string;
  albumName: string;
  photoName: string;
  playbackSubtitle: string;
  playbackContextLabel: string;
  onExit: () => void;
  onNavigate: (href: string) => void;
  // Where the diagnostics report lives, with the slideshow's query to return to.
  diagnosticsHref?: string;

  // Playback
  slideshowMode: SlideshowMode;
  onSelectMode: (mode: SlideshowMode) => void;
  timeAware: boolean;
  onToggleTimeAware: () => void;
  remixEnabled: boolean;
  onToggleRemix: () => void;
  onRemixNow: () => void;

  // Clips. A clip's slide is its poster frame unless clips are playing. Mute is
  // the persisted setting; the effective mute (clips off ⇒ silent) is the page's
  // to compute, not the panel's.
  playClips: boolean;
  onTogglePlayClips: () => void;
  clipMuted: boolean;
  onToggleClipMuted: () => void;
  // Loop a clip for its whole slide rather than playing it once.
  clipLoop: boolean;
  onToggleClipLoop: () => void;
  // Clip playback volume, 0..1. The control is a percentage.
  clipVolume: number;
  onChangeClipVolume: (volume: number) => void;
  // False where the browser ignores a page-set volume (iOS): no slider then.
  volumeAdjustable?: boolean;
  // The slide on screen is a clip, for the wording of the copied link.
  isClipSlide?: boolean;
  isPaused: boolean;
  onTogglePaused: () => void;
  canGoPrevious: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onHide: () => void;
  toolbarRef: React.RefObject<HTMLDivElement | null>;

  // Display
  showClock: boolean;
  onToggleClock: () => void;
  showDetails: boolean;
  onToggleDetails: () => void;
  showMap: boolean;
  onToggleMap: () => void;
  detailsAlignment: DetailsAlignment;
  onCycleAlignment: () => void;

  // View
  showCover: boolean;
  onToggleCover: () => void;
  isFullscreenActive: boolean;
  isFullscreenSupported: boolean;
  onToggleFullscreen: () => void;
  isWakeLockActive: boolean;
  isWakeLockSupported: boolean;
  onTryWakeLock: () => void;

  // Timing
  timeDelay: number;
  onSelectDelay: (delayMs: number) => void;
  showLongTimings: boolean;
  onToggleLongTimings: () => void;
  controlsVisible: boolean;
  nextAdvanceAt: number | null;
  pausedRemainingMs: number | null;
  alignCadence: boolean;
  onToggleAlign: () => void;

  // Topic seeding — encode a free-text topic with the EmbeddingGemma 2 text tower and
  // seed the similar-mode flow from the top matches. `topic` is the active
  // topic (null when off); busy covers model load + query encode; error is a
  // short message shown when the model is unavailable (e.g. offline first use).
  topic: string | null;
  topicBusy: boolean;
  // Label for the busy Seed button — reflects cold-model download progress
  // ("Seeding… 42%") or a wait on the embeddings DB ("Loading embeddings…").
  // Defaults to "Seeding…" when omitted.
  topicBusyLabel?: string;
  topicError: string | null;
  onSubmitTopic: (topic: string) => void;
  onClearTopic: () => void;

  // Context actions
  onInspectImage: () => void;
  onCopyLink: () => void;
  copiedPhotoLink: boolean;
  onShare: () => void;
};

// Stable id linking the topic input to its error message via aria-describedby.
const TOPIC_ERROR_ID = "slideshow-topic-error";

// Ties the phone-only disclosure button to the region it collapses.
const MORE_SETTINGS_ID = "slideshow-more-settings";

const SHORT_TIMINGS = [10000, 30000, 60000, 900000, 3600000];
const LONG_TIMINGS = [10800000, 43200000, 86400000];

// "14 hr ago" → "14 hr": the surrounding label already says what the span is
// measuring, and the toolbar has no room for the redundant suffix.
const spanSince = (at: number | string | null): string | null => {
  if (at === null) return null;
  const ms = typeof at === "number" ? at : Date.parse(at);
  if (!Number.isFinite(ms)) return null;
  return getRelativeTimeString(ms, { short: true })?.replace(/\s*ago$/, "") ?? null;
};

/**
 * The cadence countdown, at a width that does not move.
 *
 * It sits in a flex row with a button after it, so every second it changed
 * length it shoved that button sideways — "9m 45s" to "9m 5s" and back. Two
 * halves to holding it still: the smaller unit is padded so counting within a
 * minute cannot change the string's length, and the element it renders into is
 * given a floor in `ch` with tabular figures, so crossing between formats
 * ("59s" → "1m 00s") cannot either.
 */
export const formatCountdown = (secondsLeft: number): string => {
  const pad = (value: number) => String(Math.floor(value)).padStart(2, "0");

  if (secondsLeft >= 3600) {
    return `${Math.floor(secondsLeft / 3600)}h ${pad((secondsLeft % 3600) / 60)}m`;
  }
  if (secondsLeft >= 60) {
    return `${Math.floor(secondsLeft / 60)}m ${pad(secondsLeft % 60)}s`;
  }
  return `${Math.floor(secondsLeft)}s`;
};

// Focus that came from the keyboard. A browser without `:focus-visible` throws
// on the selector; treating its focus as keyboard focus errs towards keeping
// the controls up.
const isKeyboardFocus = (target: EventTarget): boolean => {
  if (!(target instanceof Element)) return false;
  try {
    return target.matches(":focus-visible");
  } catch {
    return true;
  }
};

function SessionAge(
  props: Pick<SlideshowToolbarProps, "sessionStartedAt" | "codeBuiltAt"> & { visible: boolean },
) {
  useDisplayTime(
    props.visible && (props.sessionStartedAt !== null || props.codeBuiltAt !== null)
      ? "second"
      : null,
  );
  const sessionStarted = spanSince(props.sessionStartedAt);
  const codeBuilt = spanSince(props.codeBuiltAt);
  return (
    <span className={styles.poolStatsNewest}>
      {sessionStarted === null && codeBuilt === null ? "session age unknown" : null}
      {sessionStarted !== null ? (
        <>
          running <span className={styles.poolStatsSpan}>{sessionStarted}</span>
        </>
      ) : null}
      {sessionStarted !== null && codeBuilt !== null ? " · " : null}
      {codeBuilt !== null ? (
        <>
          code <span className={styles.poolStatsSpan}>{codeBuilt}</span> old
        </>
      ) : null}
    </span>
  );
}

function Countdown({
  controlsVisible,
  nextAdvanceAt,
  pausedRemainingMs,
}: Pick<SlideshowToolbarProps, "controlsVisible" | "nextAdvanceAt" | "pausedRemainingMs">) {
  const now = useDisplayTime(controlsVisible && nextAdvanceAt != null ? "second" : null);
  const remaining =
    pausedRemainingMs ??
    (nextAdvanceAt != null && now !== null ? Math.max(0, nextAdvanceAt - now) : 0);
  return <span className={styles.countdownTime}>{formatCountdown(remaining / 1000)}</span>;
}

export const SlideshowToolbar = React.memo(function SlideshowToolbar(props: SlideshowToolbarProps) {
  const diagnosticsHref = props.diagnosticsHref ?? SLIDESHOW_DIAGNOSTICS_HREF;
  const linkNoun = props.isClipSlide ? "clip" : "photo";
  // Only consulted by the phone layout; wider ones render the region regardless.
  const [moreSettingsOpen, setMoreSettingsOpen] = React.useState(false);

  // Long-press the Context icon to inspect the current image — local to the
  // toolbar, so the timer/fired refs live here.
  const contextLongPressTimerRef = React.useRef<number | null>(null);
  const contextLongPressFiredRef = React.useRef(false);

  // Draft text for the topic input. Owned here so the parent only hears about a
  // deliberate submit; cleared once a topic becomes active (the input is then
  // replaced by the chip).
  const [topicDraft, setTopicDraft] = React.useState("");
  const { topic: activeTopic } = props;
  const topicInputRef = React.useRef<HTMLInputElement | null>(null);
  // Set when the user dismisses the chip so focus returns to the reappearing
  // input instead of dropping to the document body.
  const topicDismissedRef = React.useRef(false);
  const [draftFor, setDraftFor] = React.useState(activeTopic);
  if (draftFor !== activeTopic) {
    setDraftFor(activeTopic);
    if (activeTopic) setTopicDraft("");
  }
  React.useEffect(() => {
    if (activeTopic) return;
    if (topicDismissedRef.current) {
      topicDismissedRef.current = false;
      topicInputRef.current?.focus();
    }
  }, [activeTopic]);

  // Clear a pending long-press timer on unmount so its inspect `alert` can't
  // fire after the toolbar (or the whole slideshow) has gone.
  React.useEffect(() => {
    return () => {
      if (contextLongPressTimerRef.current !== null) {
        window.clearTimeout(contextLongPressTimerRef.current);
      }
    };
  }, []);

  const activeIsLong = LONG_TIMINGS.includes(props.timeDelay);
  const visibleTimings =
    props.showLongTimings || activeIsLong ? [...SHORT_TIMINGS, ...LONG_TIMINGS] : SHORT_TIMINGS;

  // Swipe-to-dismiss on the sticky close handle. The toolbar is taller than a
  // phone viewport, so a "swipe up anywhere to close" gesture can't coexist
  // with scrolling the panel body — the handle owns the dismiss instead (the
  // standard sheet-grabber pattern). Dragging it up drives the existing
  // retract preview (--touch-toolbar-hide-preview-progress) and commits past a
  // threshold; a plain tap still closes via onClick.
  const { toolbarRef } = props;
  const closeDragStartYRef = React.useRef<number | null>(null);
  const suppressCloseClickRef = React.useRef(false);
  const CLOSE_DISMISS_PX = 56;
  const CLOSE_DRAG_RANGE_PX = 120;
  const CLOSE_TAP_SLOP_PX = 10;

  const setHidePreview = (progress: number) => {
    toolbarRef.current?.style.setProperty(
      "--touch-toolbar-hide-preview-progress",
      String(progress),
    );
  };
  const clearHidePreview = () => {
    toolbarRef.current?.style.removeProperty("--touch-toolbar-hide-preview-progress");
  };

  const handleCloseHandlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse") return;
    closeDragStartYRef.current = event.clientY;
    // Fresh gesture: drop any stale suppression from a prior touch whose
    // synthesised click never arrived (self-correcting).
    suppressCloseClickRef.current = false;
    // setPointerCapture throws if the pointer is already gone; capture is a
    // nicety (keeps move events flowing off the element), not load-bearing.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore — the gesture still resolves on pointerup
    }
  };
  const handleCloseHandlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (closeDragStartYRef.current === null) return;
    const delta = event.clientY - closeDragStartYRef.current;
    // Only an upward drag reveals the retract; downward does nothing.
    const progress = Math.max(0, Math.min(1, -delta / CLOSE_DRAG_RANGE_PX));
    setHidePreview(progress);
  };
  const handleCloseHandlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (closeDragStartYRef.current === null) return;
    const delta = event.clientY - closeDragStartYRef.current;
    closeDragStartYRef.current = null;
    clearHidePreview();
    // Touch resolves entirely here — a synthesised click is unreliable under
    // pointer capture + touch-action: none, so we always swallow it and decide
    // ourselves. Tap or committed upward swipe closes; a downward drag doesn't.
    suppressCloseClickRef.current = true;
    if (delta <= -CLOSE_DISMISS_PX || Math.abs(delta) < CLOSE_TAP_SLOP_PX) {
      props.onHide();
    }
  };
  const handleCloseHandlePointerCancel = () => {
    closeDragStartYRef.current = null;
    clearHidePreview();
  };

  return (
    <div
      ref={toolbarRef}
      className={styles.toolbar}
      onFocusCapture={(event) => {
        props.onFocusCapture();
        if (isKeyboardFocus(event.target)) props.onKeyboardFocusChange?.(true);
      }}
      onBlur={(event) => {
        props.onPointerOverToolbar(false);
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          props.onKeyboardFocusChange?.(false);
        }
      }}
      onMouseEnter={() => props.onPointerOverToolbar(true)}
      onMouseLeave={() => props.onPointerOverToolbar(false)}
    >
      {/* The two actions used to begin an iPad viewing session stay together
          at the top of the touch sheet. The first button also remains the
          swipe-up grabber, while the second makes wake-lock status visible
          without requiring a hunt through the View section. */}
      <div className={styles.sessionDock} role="group" aria-label="Slideshow session">
        <button
          type="button"
          className={styles.toolbarCloseButton}
          onPointerDown={handleCloseHandlePointerDown}
          onPointerMove={handleCloseHandlePointerMove}
          onPointerUp={handleCloseHandlePointerUp}
          onPointerCancel={handleCloseHandlePointerCancel}
          onClick={() => {
            if (suppressCloseClickRef.current) {
              suppressCloseClickRef.current = false;
              return;
            }
            props.onHide();
          }}
          aria-label="Hide controls"
        >
          <span className={styles.toolbarCloseGrip} aria-hidden="true" />
          <span className={styles.sessionActionIcon} aria-hidden="true">
            ↓
          </span>
          <span className={styles.sessionActionCopy}>
            <strong>Hide controls</strong>
            <span>Return to photos</span>
          </span>
          <span className={styles.sessionProgress} aria-hidden="true">
            <span className={styles.hideProgressRing} />
          </span>
        </button>

        <button
          type="button"
          className={[
            styles.sessionAwakeButton,
            props.isWakeLockActive ? styles.sessionAwakeButtonActive : "",
          ]
            .filter(Boolean)
            .join(" ")}
          disabled={!props.isWakeLockSupported}
          aria-disabled={!props.isWakeLockSupported}
          aria-pressed={props.isWakeLockActive}
          aria-label={props.isWakeLockActive ? "Screen stays awake" : "Keep screen awake"}
          onClick={props.onTryWakeLock}
        >
          <span className={styles.sessionAwakeIndicator} aria-hidden="true" />
          <span className={styles.sessionActionCopy}>
            <strong>
              {props.isWakeLockActive
                ? "Screen stays awake"
                : props.isWakeLockSupported
                  ? "Keep screen awake"
                  : "Awake unavailable"}
            </strong>
            <span>
              {props.isWakeLockActive
                ? "Active for this session"
                : props.isWakeLockSupported
                  ? "Recommended on iPad"
                  : "Not supported here"}
            </span>
          </span>
        </button>
      </div>

      {/* Home link / escape hatch back to the gallery. On desktop it's the
          top-left nav element; on touch it lives inside this toolbar, which
          only appears after a deliberate pull gesture — so an iPad still has a
          way home without it being a one-tap accident on a kiosk. */}
      <Link
        className={styles.brandLink}
        href="/"
        onClick={(event) => {
          if (isModifiedClick(event)) return;
          event.preventDefault();
          props.onExit();
        }}
      >
        <span className={styles.brandLogo} aria-hidden="true">
          <Icon kind="image" />
        </span>
        <span className={styles.brandCopy}>
          <span className={styles.brandTitle}>{SITE_NAME}</span>
          <span className={styles.brandSubtitle}>Slideshow</span>
        </span>
      </Link>

      {/* The provenance block: where the photos came from, how old the data is,
          and how long this session and its code have been running. It is also
          the way in to the full diagnostics report — the session's state is
          what this panel is already about, so it needs no control of its own.
          The data check keeps its own small button because a link cannot carry
          a second action. */}
      <div className={styles.poolStats}>
        <Link
          className={styles.poolStatsLink}
          href={diagnosticsHref}
          aria-label={`Diagnostics · ${props.poolStats.count.toLocaleString("en-GB")} photos`}
          onClick={(event) => {
            if (isModifiedClick(event)) return;
            event.preventDefault();
            props.onNavigate(diagnosticsHref);
          }}
        >
          {props.noAnniversaries && (
            <span className={styles.poolStatsNewest}>
              No anniversaries today · showing full selection
            </span>
          )}
          <span className={styles.poolStatsCount}>
            {props.poolStats.count.toLocaleString("en-GB")} photos
          </span>
          {props.poolStats.newestDate ? (
            <span className={styles.poolStatsNewest}>
              newest {formatNewestPhotoDate(props.poolStats.newestDate)}
            </span>
          ) : null}
          <span className={styles.poolStatsNewest}>
            {props.isCheckingDataVersion
              ? "checking data"
              : (props.dataVersionLabel ?? "data unknown")}
          </span>
          {/* Both spans count, and the card is as wide as its longest line, so
              each tick used to resize the card and move the refresh button. The
              floor goes on the values themselves — a floor on the card does not
              bind, since its natural width already exceeds any sensible one. */}
          <SessionAge
            visible={props.controlsVisible}
            sessionStartedAt={props.sessionStartedAt}
            codeBuiltAt={props.codeBuiltAt}
          />
        </Link>

        <button
          type="button"
          className={styles.poolStatsCheck}
          aria-label="Check for the latest photo data"
          title={props.dataVersionTitle ?? "Check for the latest photo data"}
          onClick={props.onCheckDataVersion}
        >
          <span aria-hidden="true">↻</span>
        </button>
      </div>

      {props.filmstrip}
      <div className={styles.playbackGroup} role="group" aria-label="Playback mode">
        <div className={styles.playbackHeader}>
          <span className={styles.playbackLogo} aria-hidden="true">
            ⟲
          </span>
          <span className={styles.playbackCopy}>
            <span className={styles.playbackTitle}>Playback</span>
            <span className={styles.playbackSubtitle}>{props.playbackSubtitle}</span>
          </span>
        </div>

        {/* Three clusters — modes, modifiers, transport. They are `display:
            contents` on a wide toolbar, so this reads as one row there; on a
            tablet each cluster becomes its own equal-width row, which is what
            keeps the controls from wrapping raggedly mid-cluster. */}
        <div className={styles.playbackButtons}>
          <div className={styles.playbackCluster}>
            <button
              type="button"
              className={[
                props.slideshowMode === "random" ? buttonStyles.active : "",
                buttonStyles.base,
              ].join(" ")}
              aria-pressed={props.slideshowMode === "random"}
              onClick={() => props.onSelectMode("random")}
            >
              <Icon kind="shuffle" /> Shuffle
            </button>

            <button
              type="button"
              className={[
                props.slideshowMode === "weighted" ? buttonStyles.active : "",
                buttonStyles.base,
              ].join(" ")}
              aria-pressed={props.slideshowMode === "weighted"}
              onClick={() => props.onSelectMode("weighted")}
            >
              <Icon kind="clock" /> Recent
            </button>

            <button
              type="button"
              className={[
                props.slideshowMode === "similar" ? buttonStyles.active : "",
                buttonStyles.base,
              ].join(" ")}
              aria-pressed={props.slideshowMode === "similar"}
              onClick={() => props.onSelectMode("similar")}
            >
              <Icon kind="compass" /> Similar
            </button>
          </div>

          <span className={styles.playbackDivider} aria-hidden="true" />

          <div className={styles.playbackCluster}>
            <button
              type="button"
              className={[
                props.timeAware ? buttonStyles.active : "",
                styles.playbackModifier,
                buttonStyles.base,
              ].join(" ")}
              aria-pressed={props.timeAware}
              title="Bias the shuffle toward photos taken near the current hour and month"
              onClick={props.onToggleTimeAware}
            >
              <Icon kind="sunrise" /> Time-of-day
            </button>
            {props.onToggleAnniversary && (
              <button
                type="button"
                aria-pressed={props.anniversary}
                className={[
                  props.anniversary ? buttonStyles.active : "",
                  styles.playbackModifier,
                  buttonStyles.base,
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={props.onToggleAnniversary}
              >
                On this day
              </button>
            )}

            <button
              type="button"
              className={[
                props.remixEnabled ? buttonStyles.active : "",
                styles.playbackModifier,
                buttonStyles.base,
              ].join(" ")}
              aria-pressed={props.remixEnabled}
              title="Occasionally show two or three photos side by side at random"
              onClick={props.onToggleRemix}
            >
              ◫ Remix
            </button>
          </div>

          <span className={styles.playbackDivider} aria-hidden="true" />

          <div className={styles.playbackCluster}>
            <button
              type="button"
              className={buttonStyles.base}
              title="Make the next slide a remix"
              onClick={props.onRemixNow}
            >
              ◫ Remix now
            </button>

            <button
              type="button"
              className={[props.isPaused ? buttonStyles.active : "", buttonStyles.base].join(" ")}
              aria-pressed={props.isPaused}
              onClick={props.onTogglePaused}
            >
              {props.isPaused ? "▶ Resume" : "⏸ Pause"}
            </button>

            <button
              type="button"
              className={buttonStyles.base}
              disabled={!props.canGoPrevious}
              aria-disabled={!props.canGoPrevious}
              onClick={props.onPrevious}
            >
              Previous
            </button>

            <button type="button" className={buttonStyles.base} onClick={props.onNext}>
              Next
            </button>

            <span className={[styles.playbackHideGroup, styles.secondarySessionControl].join(" ")}>
              <button type="button" className={buttonStyles.base} onClick={props.onHide}>
                Hide
              </button>

              <div className={styles.hideProgress} aria-hidden="true">
                <div className={styles.hideProgressRing} />
              </div>
            </span>
          </div>
        </div>
      </div>

      <div className={styles.controlGroup} role="group" aria-label="Timing controls">
        <div className={styles.controlHeader}>
          <span className={styles.controlLogo} aria-hidden="true">
            ⏱
          </span>
          <span className={styles.controlCopy}>
            <span className={styles.controlTitle}>Timing</span>
          </span>
        </div>

        <div className={styles.controlButtons}>
          {visibleTimings.map((delay) => {
            const delayMin = delay / 1000 / 60;
            const delaySec = delay / 1000;
            return (
              <button
                type="button"
                key={delay}
                className={[
                  buttonStyles.base,
                  delay === props.timeDelay ? buttonStyles.active : "",
                ].join(" ")}
                aria-pressed={delay === props.timeDelay}
                onClick={() => props.onSelectDelay(delay)}
              >
                {delayMin >= 60
                  ? `${delayMin / 60}h`
                  : delayMin < 1
                    ? `${delaySec}s`
                    : `${delayMin}m`}
              </button>
            );
          })}
          {!activeIsLong ? (
            <button
              type="button"
              className={[buttonStyles.base, props.showLongTimings ? buttonStyles.active : ""].join(
                " ",
              )}
              aria-pressed={props.showLongTimings}
              aria-label={
                props.showLongTimings
                  ? "Hide longer cadences"
                  : "Show longer cadences (3h, 12h, 24h)"
              }
              title={
                props.showLongTimings
                  ? "Hide longer cadences"
                  : "Show longer cadences (3h, 12h, 24h)"
              }
              onClick={props.onToggleLongTimings}
            >
              {props.showLongTimings ? "Less" : "More…"}
            </button>
          ) : null}
        </div>

        <div className={styles.controlMeta}>
          <div className={[commonStyles.toast, styles.countdown].join(" ")}>
            <span aria-hidden="true">
              <Icon kind="repeat" />
            </span>
            {/* The digits get the fixed width, not the whole pill: a floor on the
                pill does nothing, because the emoji and the padding already make
                it wider than any floor worth setting. */}
            <Countdown
              controlsVisible={props.controlsVisible}
              nextAdvanceAt={props.nextAdvanceAt}
              pausedRemainingMs={props.pausedRemainingMs}
            />
          </div>
          <button
            className={[props.alignCadence ? buttonStyles.active : "", buttonStyles.base].join(" ")}
            type="button"
            aria-pressed={props.alignCadence}
            title="When on, advances snap to wall-clock boundaries (e.g. :00 / :15 / :30 / :45 for a 15-minute cadence) instead of drifting from the moment you opened the app"
            onClick={props.onToggleAlign}
          >
            {props.alignCadence ? "Aligned" : "Align"}
          </button>
        </div>
      </div>

      {/* A phone cannot show twenty-five controls at once: the sheet runs to
          about a screen and a half. The four groups below are the ones a
          running frame rarely needs, so on a phone they collapse behind this
          one control and the essentials — session, pool, playback, timing —
          fit a single screen. Wider layouts ignore both the button and the
          collapse entirely (see the phone media query).  */}
      <button
        type="button"
        className={styles.moreToggle}
        aria-expanded={moreSettingsOpen}
        aria-controls={MORE_SETTINGS_ID}
        onClick={() => setMoreSettingsOpen((open) => !open)}
      >
        {moreSettingsOpen ? "Fewer settings" : "More settings"}
      </button>

      <div
        id={MORE_SETTINGS_ID}
        className={[styles.moreSettings, moreSettingsOpen ? styles.moreSettingsOpen : ""]
          .filter(Boolean)
          .join(" ")}
      >
        <div className={styles.controlGroup} role="group" aria-label="View controls">
          <div className={styles.controlHeader}>
            <span className={styles.controlLogo} aria-hidden="true">
              <Icon kind="expand" />
            </span>
            <span className={styles.controlCopy}>
              <span className={styles.controlTitle}>View</span>
            </span>
          </div>

          <div className={styles.controlButtons}>
            <button
              type="button"
              className={[props.showCover ? buttonStyles.active : "", buttonStyles.base].join(" ")}
              aria-pressed={props.showCover}
              title={
                props.showCover
                  ? "Photos fill the screen (cropping). Tap to switch to fit."
                  : "Photos fit the screen (letterboxed). Tap to switch to fill."
              }
              onClick={props.onToggleCover}
            >
              <Icon kind="expand" /> Fill screen
            </button>

            {!props.isFullscreenActive ? (
              <button
                type="button"
                className={buttonStyles.base}
                disabled={!props.isFullscreenSupported}
                aria-disabled={!props.isFullscreenSupported}
                onClick={props.onToggleFullscreen}
              >
                ⇱ Fullscreen
              </button>
            ) : null}

            <button
              type="button"
              className={[
                props.isWakeLockActive ? buttonStyles.active : "",
                styles.secondarySessionControl,
                buttonStyles.base,
              ].join(" ")}
              disabled={!props.isWakeLockSupported}
              aria-disabled={!props.isWakeLockSupported}
              aria-pressed={props.isWakeLockActive}
              title={
                props.isWakeLockSupported
                  ? "Try to acquire a wake lock for this slideshow session"
                  : "Screen wake lock is not available in this browser"
              }
              onClick={props.onTryWakeLock}
            >
              {props.isWakeLockActive ? "Screen stays awake" : "Keep screen awake"}
            </button>
          </div>
        </div>

        <div className={styles.controlGroup} role="group" aria-label="Topic">
          <div className={styles.controlHeader}>
            <span className={styles.controlLogo} aria-hidden="true">
              <Icon kind="search" />
            </span>
            <span className={styles.controlCopy}>
              <span className={styles.controlTitle}>Topic</span>
            </span>
          </div>

          <div className={styles.controlMeta}>
            {props.topic ? (
              <span className={styles.topicChip}>
                <span className={styles.topicChipLabel}>
                  <i>{props.topic}</i>
                </span>
                <button
                  type="button"
                  className={styles.topicDismiss}
                  aria-label="Clear topic"
                  title="Stop topic mode and restore the previous playback"
                  onClick={() => {
                    topicDismissedRef.current = true;
                    props.onClearTopic();
                  }}
                >
                  ×
                </button>
              </span>
            ) : (
              <form
                className={styles.topicForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  const value = topicDraft.trim();
                  if (value) {
                    props.onSubmitTopic(value);
                  }
                }}
              >
                <Input
                  ref={topicInputRef}
                  className={styles.topicInput}
                  type="text"
                  value={topicDraft}
                  onChange={(event) => setTopicDraft(event.target.value)}
                  placeholder="Seed by topic, e.g. cat"
                  aria-label="Slideshow topic"
                  disabled={props.topicBusy}
                  aria-busy={props.topicBusy}
                  {...(props.topicError ? { "aria-describedby": TOPIC_ERROR_ID } : {})}
                />
                <button
                  type="submit"
                  className={[buttonStyles.base, styles.topicSeedButton].join(" ")}
                  disabled={props.topicBusy || topicDraft.trim().length === 0}
                >
                  {props.topicBusy ? (props.topicBusyLabel ?? "Seeding…") : "Seed"}
                </button>
              </form>
            )}
            {props.topicError ? (
              <span className={styles.topicError} id={TOPIC_ERROR_ID} role="alert">
                {props.topicError}
              </span>
            ) : null}
          </div>
        </div>

        <div className={styles.controlGroup} role="group" aria-label="Display controls">
          <div className={styles.controlHeader}>
            <span className={styles.controlLogo} aria-hidden="true">
              <Icon kind="sparkles" />
            </span>
            <span className={styles.controlCopy}>
              <span className={styles.controlTitle}>Display</span>
            </span>
          </div>

          <div className={styles.controlButtons}>
            <button
              type="button"
              className={[props.showClock ? buttonStyles.active : "", buttonStyles.base].join(" ")}
              aria-pressed={props.showClock}
              aria-label="Show clock"
              title="Show clock"
              onClick={props.onToggleClock}
            >
              <span aria-hidden="true">
                <Icon kind="clock" />
              </span>
            </button>

            <button
              type="button"
              className={[props.showDetails ? buttonStyles.active : "", buttonStyles.base].join(
                " ",
              )}
              aria-pressed={props.showDetails}
              onClick={props.onToggleDetails}
            >
              Details
            </button>

            <button
              type="button"
              className={[props.showMap ? buttonStyles.active : "", buttonStyles.base].join(" ")}
              aria-pressed={props.showMap}
              onClick={props.onToggleMap}
            >
              Map
            </button>

            <button
              type="button"
              className={[
                props.detailsAlignment !== "center" ? buttonStyles.active : "",
                buttonStyles.base,
              ].join(" ")}
              onClick={props.onCycleAlignment}
              aria-label="Cycle details alignment"
            >
              <Icon kind="pin" />{" "}
              {props.detailsAlignment.charAt(0).toUpperCase() + props.detailsAlignment.slice(1)}
            </button>
          </div>
        </div>

        <div className={styles.controlGroup} role="group" aria-label="Clips">
          <div className={styles.controlHeader}>
            <span className={styles.controlLogo} aria-hidden="true">
              <Icon kind="image" />
            </span>
            <span className={styles.controlCopy}>
              <span className={styles.controlTitle}>Clips</span>
            </span>
          </div>

          <div className={styles.controlButtons}>
            <button
              type="button"
              className={[
                props.playClips ? buttonStyles.active : "",
                styles.playbackModifier,
                buttonStyles.base,
              ].join(" ")}
              aria-pressed={props.playClips}
              title="Play a video clip in place of its still frame"
              onClick={props.onTogglePlayClips}
            >
              Play clips
            </button>

            <button
              type="button"
              className={[
                props.clipMuted ? buttonStyles.active : "",
                styles.playbackModifier,
                buttonStyles.base,
              ].join(" ")}
              aria-pressed={props.clipMuted}
              disabled={!props.playClips}
              title={
                props.clipMuted
                  ? "Clips play silently. Press to play them with sound."
                  : "Clips play with sound. Press to play them silently."
              }
              onClick={props.onToggleClipMuted}
            >
              Mute
            </button>

            <button
              type="button"
              className={[
                props.clipLoop ? buttonStyles.active : "",
                styles.playbackModifier,
                buttonStyles.base,
              ].join(" ")}
              aria-pressed={props.clipLoop}
              disabled={!props.playClips}
              title={
                props.clipLoop
                  ? "Clips repeat for as long as their slide lasts"
                  : "Clips play once, then rest on their still frame"
              }
              onClick={props.onToggleClipLoop}
            >
              Loop
            </button>
          </div>

          {/* Where the browser ignores a page-set volume (iOS keeps it for the
              hardware buttons) the slider would move and change nothing. */}
          {props.volumeAdjustable === false ? null : (
            <div className={styles.controlMeta}>
              {/* There is no slider component in the repo, and a native range
                  input brings its own keyboard and screen-reader behaviour for
                  free. The value is a percentage because that is what a person
                  sets; the page turns it back into 0..1. */}
              <label className={styles.volumeControl}>
                <span className={styles.volumeLabel}>Volume</span>
                <input
                  className={styles.volumeSlider}
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(props.clipVolume * 100)}
                  aria-label="Clip volume"
                  disabled={!props.playClips}
                  onChange={(event) => {
                    const volume = Number(event.target.value) / 100;
                    props.onChangeClipVolume(volume);
                    // Clips start muted, so turning the volume up is the way to
                    // hear one; a slider that waited for Mute first looked dead.
                    if (props.clipMuted && volume > 0) props.onToggleClipMuted();
                  }}
                />
                <span className={styles.volumeValue}>{Math.round(props.clipVolume * 100)}%</span>
              </label>
            </div>
          )}
        </div>

        {props.presets && (
          <div className={styles.controlGroup} role="group" aria-label="Slideshow presets">
            <div className={styles.controlHeader}>
              <span className={styles.controlTitle}>Presets</span>
            </div>
            {props.presets}
          </div>
        )}
        <div className={styles.controlGroup} role="group" aria-label="Current photo context">
          <div className={styles.controlHeader}>
            <span
              className={styles.controlLogo}
              role="button"
              aria-label="Long-press to inspect the current image"
              title="Long-press to inspect the current image"
              onPointerDown={(event) => {
                if (event.pointerType === "mouse" && event.button !== 0) return;
                contextLongPressFiredRef.current = false;
                if (contextLongPressTimerRef.current !== null) {
                  window.clearTimeout(contextLongPressTimerRef.current);
                }
                contextLongPressTimerRef.current = window.setTimeout(() => {
                  contextLongPressFiredRef.current = true;
                  contextLongPressTimerRef.current = null;
                  props.onInspectImage();
                }, 500);
              }}
              onPointerUp={() => {
                if (contextLongPressTimerRef.current !== null) {
                  window.clearTimeout(contextLongPressTimerRef.current);
                  contextLongPressTimerRef.current = null;
                }
              }}
              onPointerCancel={() => {
                if (contextLongPressTimerRef.current !== null) {
                  window.clearTimeout(contextLongPressTimerRef.current);
                  contextLongPressTimerRef.current = null;
                }
              }}
            >
              <Icon kind="paperclip" />
            </span>
            <span className={styles.controlCopy}>
              <span className={styles.controlTitle}>Context</span>
            </span>
          </div>

          <div className={styles.controlMeta}>
            {props.filter ? (
              <div className={commonStyles.toast}>
                Showing only photos from{" "}
                <Link
                  href={`/album/${props.filter}`}
                  onClick={(event) => {
                    if (isModifiedClick(event)) return;
                    event.preventDefault();
                    props.onNavigate(`/album/${props.filter}`);
                  }}
                >
                  <i>{props.filter}</i>
                </Link>
              </div>
            ) : null}

            <Link
              href={`/album/${props.albumName}#${props.photoName}`}
              className={commonStyles.toast}
              onClick={(event) => {
                if (isModifiedClick(event)) return;
                event.preventDefault();
                props.onNavigate(`/album/${props.albumName}#${props.photoName}`);
              }}
            >
              {props.playbackContextLabel} in <i>{props.albumName}</i>
            </Link>

            <button className={buttonStyles.base} type="button" onClick={props.onCopyLink}>
              {props.copiedPhotoLink ? `copied ${linkNoun} link` : `copy ${linkNoun} link`}
            </button>

            <button
              className={buttonStyles.base}
              type="button"
              title="Send the current photo to a system app via the share sheet"
              onClick={props.onShare}
            >
              ⤴ Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
