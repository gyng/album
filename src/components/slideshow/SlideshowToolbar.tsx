import {
  DEFAULT_BINDINGS,
  isOnlyWayToControls,
  type Touch,
  type TouchAction,
  type TouchBindings,
  TOUCHES,
} from "../../util/slideshowBindings";
import { OverlayArranger } from "./OverlayArranger";
import { useDisplayTime } from "./useDisplayTime";
import { isRealMouseMove } from "../../util/slideshowBoot";
import { Icon } from "../ui/Icon";
import { mergeCssModuleStyles } from "../../util/mergeCssModuleStyles";
import React from "react";
import { flushSync } from "react-dom";
import { AppLink as Link } from "../platform";
import sharedStyles from "./SlideshowShared.module.css";
import localStyles from "./SlideshowToolbar.module.css";
import commonStyles from "../../styles/common.module.css";
import { Button, Input } from "../ui";
import { SlideshowMode } from "../../util/slideshowUrl";
import type {
  ClockFont,
  ClockFormat,
  ClockKind,
  ClockNotches,
  DetailsKind,
  MapLook,
  MapShape,
  OverlayPosition,
  SlideshowOverlaySettings,
  TextFont,
} from "../../util/slideshowOverlay";
import { PoolStats, formatNewestPhotoDate } from "../../util/slideshowQueue";
import { getRelativeTimeString } from "../../util/time";
import { isModifiedClick, SLIDESHOW_DIAGNOSTICS_HREF } from "../../util/slideshowShell";
import { SITE_NAME } from "../../lib/seo";

const styles = mergeCssModuleStyles(
  sharedStyles,
  localStyles,
  [
    "action",
    "advanceRing",
    "advanceTrack",
    "choice",
    "controlLogo",
    "controlMeta",
    "countdownTime",
    "dock",
    "dockPlace",
    "group",
    "aside",
    "groupTitle",
    "hideButton",
    "hideProgress",
    "hideProgressRing",
    "label",
    "modes",
    "note",
    "pause",
    "playbackGroup",
    "poolStats",
    "poolStatsCheck",
    "poolStatsCount",
    "poolStatsLink",
    "poolStatsNewest",
    "poolStatsSpan",
    "press",
    "row",
    "rows",
    "sessionActions",
    "sessionDock",
    "settings",
    "settingsHead",
    "settingsOpen",
    "settingsTitle",
    "switch",
    "timing",
    "timingNext",
    "timingOpen",
    "timingToggle",
    "timings",
    "toolbar",
    "topicChip",
    "topicChipLabel",
    "topicDismiss",
    "topicError",
    "topicForm",
    "topicInput",
    "topicSeedButton",
    "transport",
    "spoken",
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
  overlay: SlideshowOverlaySettings;
  /** Given where there are fingers to bind. */
  bindings?: TouchBindings;
  onChangeBindings?: (bindings: TouchBindings) => void;
  onChangeOverlay: (change: Partial<SlideshowOverlaySettings>) => void;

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

// Tie each button to the region it opens.
const SETTINGS_ID = "slideshow-settings";
const TIMING_ID = "slideshow-timing";

const MAP_SHAPE_LABEL: Record<MapShape, string> = {
  off: "Off",
  round: "Round",
  fade: "Faded edge",
  square: "Square",
};
const MAP_LOOK_LABEL: Record<MapLook, string> = {
  glass: "Smoked glass",
  line: "Lines",
  water: "Lines and water",
  region: "Land and sea",
};
const CLOCK_LABEL: Record<ClockKind, string> = {
  off: "Off",
  dial: "Around the map",
  digital: "Digital",
  analog: "Analogue",
  taken: "Now and then",
};
const DETAILS_LABEL: Record<DetailsKind, string> = {
  off: "Off",
  place: "Place",
  date: "Date",
  full: "Place and date",
};
const TEXT_FONT_LABEL: Record<TextFont, string> = {
  site: "As the site",
  system: "This device's",
  geist: "Geist",
  serif: "Geist Serif",
  pixel: "Geist Pixel",
};
const CLOCK_FONT_LABEL: Record<ClockFont, string> = {
  site: "As the site",
  system: "This device's",
  geist: "Geist",
  serif: "Geist Serif",
  "serif-square": "Geist Serif, squares",
  "serif-triangle": "Geist Serif, triangles",
  "serif-heart": "Geist Serif, hearts",
  pixel: "Geist Pixel",
  "pixel-circle": "Geist Pixel, circles",
  "pixel-grid": "Geist Pixel, grid",
  "pixel-triangle": "Geist Pixel, triangles",
  "pixel-line": "Geist Pixel, lines",
};
const CLOCK_NOTCHES_LABEL: Record<ClockNotches, string> = {
  all: "Every minute",
  hours: "Hours",
  quarters: "Quarters",
  none: "None",
};
const CLOCK_FORMAT_LABEL: Record<ClockFormat, string> = {
  colon: "18:42",
  space: "18 42",
  none: "1842",
  dot: "18.42",
  "12h": "6:42 pm",
};
const POSITION_LABEL: Record<OverlayPosition, string> = {
  "top-left": "Top left",
  top: "Top",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  bottom: "Bottom",
  "bottom-right": "Bottom right",
};

const SHORT_TIMINGS = [10000, 30000, 60000, 900000, 3600000];
const LONG_TIMINGS = [10800000, 43200000, 86400000];

const formatDelay = (delayMs: number): string => {
  if (delayMs % 3600000 === 0) return `${delayMs / 3600000} hr`;
  if (delayMs % 60000 === 0) return `${delayMs / 60000} min`;
  return `${Math.round(delayMs / 1000)} sec`;
};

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

/** How far through its time the photograph is, drawn round the pause button. */
function AdvanceRing({
  controlsVisible,
  nextAdvanceAt,
  pausedRemainingMs,
  timeDelay,
}: Pick<
  SlideshowToolbarProps,
  "controlsVisible" | "nextAdvanceAt" | "pausedRemainingMs" | "timeDelay"
>) {
  const now = useDisplayTime(controlsVisible && nextAdvanceAt != null ? "second" : null);
  const remaining =
    pausedRemainingMs ?? (nextAdvanceAt != null && now !== null ? nextAdvanceAt - now : timeDelay);
  const elapsed = Math.max(0, Math.min(1, 1 - remaining / timeDelay));
  return (
    <svg className={styles.advanceRing} viewBox="0 0 100 100" aria-hidden="true">
      <circle className={styles.advanceTrack} cx="50" cy="50" r="47" />
      <circle cx="50" cy="50" r="47" pathLength={1} strokeDashoffset={1 - elapsed} />
    </svg>
  );
}

/** A setting that is on or off, as a row with a switch at its end. */
function SwitchRow({
  on,
  children,
  ...button
}: {
  on: boolean;
  children: React.ReactNode;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  return (
    <button type="button" className={styles.row} aria-pressed={on} {...button}>
      {children}
      <span className={styles.switch} aria-hidden="true" />
    </button>
  );
}

function ChoiceRow<T extends string>({
  name,
  value,
  labels,
  fixed = false,
  onChange,
}: {
  name: string;
  value: T;
  labels: Record<T, string>;
  /** Shows its value and the others, and keeps to its value. */
  fixed?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <label className={styles.row}>
      {name}
      <select
        className={styles.choice}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {(Object.keys(labels) as T[]).map((option) => (
          <option key={option} value={option} disabled={fixed && option !== value}>
            {labels[option]}
          </option>
        ))}
      </select>
    </label>
  );
}

const TOUCH_LABEL: Record<Touch, string> = {
  tap: "Tap",
  tapLeft: "Tap on the left",
  hold: "Press and hold",
  swipeLeft: "Swipe left",
  swipeRight: "Swipe right",
  swipeUp: "Swipe up",
  swipeDown: "Swipe down",
};
const TOUCH_ACTION_LABEL: Record<TouchAction, string> = {
  next: "Next",
  previous: "Previous",
  controls: "Controls",
  pause: "Pause or play",
  remix: "Remix now",
  none: "Nothing",
};
const HOLD_ACTION_LABEL = { ...TOUCH_ACTION_LABEL, pause: "Pause while held" };

function TouchSettings({
  bindings,
  onChange,
}: {
  bindings: TouchBindings;
  onChange: (bindings: TouchBindings) => void;
}) {
  const changed = TOUCHES.some((touch) => bindings[touch] !== DEFAULT_BINDINGS[touch]);
  return (
    <section className={styles.group} role="group" aria-label="Touch">
      <h3 className={styles.groupTitle}>Touch</h3>
      <div className={styles.rows}>
        {TOUCHES.map((touch) => (
          <ChoiceRow
            key={touch}
            name={TOUCH_LABEL[touch]}
            value={bindings[touch]}
            labels={touch === "hold" ? HOLD_ACTION_LABEL : TOUCH_ACTION_LABEL}
            fixed={isOnlyWayToControls(bindings, touch)}
            onChange={(action) => onChange({ ...bindings, [touch]: action })}
          />
        ))}
        {changed ? (
          <button type="button" className={styles.row} onClick={() => onChange(DEFAULT_BINDINGS)}>
            Reset
          </button>
        ) : null}
      </div>
      <p className={styles.aside}>One of these always opens the controls.</p>
    </section>
  );
}

export const SlideshowToolbar = React.memo(function SlideshowToolbar(props: SlideshowToolbarProps) {
  const diagnosticsHref = props.diagnosticsHref ?? SLIDESHOW_DIAGNOSTICS_HREF;
  const { overlay, onChangeOverlay } = props;
  // On the map, the clock is wherever the map is.
  const clockHasPlace =
    overlay.clock !== "off" && !(overlay.clock === "dial" && overlay.map !== "off");
  const linkNoun = props.isClipSlide ? "clip" : "photo";
  // Each opening of the controls starts from the short panel. Reset on the way
  // in, not out, so the settings do not collapse while the panel is fading.
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [timingOpen, setTimingOpen] = React.useState(false);
  const [wasVisible, setWasVisible] = React.useState(props.controlsVisible);
  if (wasVisible !== props.controlsVisible) {
    setWasVisible(props.controlsVisible);
    if (props.controlsVisible) {
      setSettingsOpen(false);
      setTimingOpen(false);
    }
  }

  // The sheet covers the button that opened it, so focus goes in and comes back.
  const settingsButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const closeSettingsRef = React.useRef<HTMLButtonElement | null>(null);
  const timingButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const openSettings = () => {
    flushSync(() => {
      setSettingsOpen(true);
      setTimingOpen(false);
    });
    closeSettingsRef.current?.focus({ preventScroll: true });
  };
  const closeSettings = () => {
    flushSync(() => setSettingsOpen(false));
    settingsButtonRef.current?.focus({ preventScroll: true });
  };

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

  // Swipe-to-dismiss on the Hide button. Dragging it up drives the existing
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
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape bubbles here from the controls inside
    <div
      ref={toolbarRef}
      className={styles.toolbar}
      data-dark-glass
      data-settings-open={String(settingsOpen)}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || (!settingsOpen && !timingOpen)) return;
        event.stopPropagation();
        if (timingOpen) {
          setTimingOpen(false);
          timingButtonRef.current?.focus({ preventScroll: true });
        } else {
          closeSettings();
        }
      }}
      onFocusCapture={(event) => {
        props.onFocusCapture();
        if (isKeyboardFocus(event.target)) props.onKeyboardFocusChange?.(true);
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          props.onPointerOverToolbar(false);
          props.onKeyboardFocusChange?.(false);
        }
      }}
      // Not on enter: a toolbar that appears beneath a resting cursor is entered
      // without anyone moving, and would then never count down. Nor for a touch,
      // which has no leave to undo it.
      onPointerMove={(event) => {
        if (event.pointerType === "mouse" && isRealMouseMove(event)) {
          props.onPointerOverToolbar(true);
        }
      }}
      onPointerLeave={() => props.onPointerOverToolbar(false)}
    >
      <div className={styles.sessionDock} role="group" aria-label="Slideshow session">
        {/* The pull-up handle as well as a button: see the drag handlers. */}
        <button
          type="button"
          className={styles.hideButton}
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
          <span className={styles.hideProgress} aria-hidden="true">
            <span className={styles.hideProgressRing} />
            <Icon kind="close" />
          </span>
          <span className={styles.label}>Hide</span>
        </button>

        <div className={styles.sessionActions}>
          <button
            type="button"
            className={styles.press}
            disabled={!props.isWakeLockSupported}
            aria-pressed={props.isWakeLockActive}
            onClick={props.onTryWakeLock}
          >
            <Icon kind="sunrise" />
            <span className={styles.label}>
              {props.isWakeLockActive
                ? "Staying awake"
                : props.isWakeLockSupported
                  ? "Stay awake"
                  : "Awake unavailable"}
            </span>
          </button>

          <button
            ref={settingsButtonRef}
            type="button"
            className={styles.press}
            aria-expanded={settingsOpen}
            aria-controls={SETTINGS_ID}
            onClick={settingsOpen ? closeSettings : openSettings}
          >
            <Icon kind="settings" />
            <span className={styles.label}>Settings</span>
          </button>

          {/* The only way back to the gallery on touch. It is among controls
            that open on a deliberate pull, so a kiosk cannot be sent home by
            one stray tap. */}
          <Link
            href="/"
            className={styles.press}
            onClick={(event) => {
              if (isModifiedClick(event)) return;
              event.preventDefault();
              props.onExit();
            }}
          >
            <Icon kind="image" />
            <span className={styles.label}>{SITE_NAME}</span>
          </Link>
        </div>
      </div>

      <div className={styles.dockPlace}>
        {props.noAnniversaries ? (
          <p className={styles.note}>No anniversaries today · showing full selection</p>
        ) : null}

        <div
          id={TIMING_ID}
          className={[styles.timing, timingOpen ? styles.timingOpen : ""].filter(Boolean).join(" ")}
          role="group"
          aria-label="Timing controls"
        >
          <p className={styles.timingNext}>
            Next in{" "}
            <Countdown
              controlsVisible={props.controlsVisible}
              nextAdvanceAt={props.nextAdvanceAt}
              pausedRemainingMs={props.pausedRemainingMs}
            />
          </p>
          <div className={styles.timings}>
            {visibleTimings.map((delay) => {
              const delayMin = delay / 1000 / 60;
              const delaySec = delay / 1000;
              return (
                <button
                  type="button"
                  className={styles.press}
                  key={delay}
                  aria-pressed={delay === props.timeDelay}
                  onClick={() => {
                    props.onSelectDelay(delay);
                    setTimingOpen(false);
                    timingButtonRef.current?.focus({ preventScroll: true });
                  }}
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
                className={styles.press}
                aria-expanded={props.showLongTimings}
                aria-label={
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
        </div>

        <div className={styles.dock}>
          <div className={styles.playbackGroup} role="group" aria-label="Playback mode">
            <div className={styles.modes}>
              <button
                type="button"
                className={styles.press}
                aria-pressed={props.slideshowMode === "random"}
                onClick={() => props.onSelectMode("random")}
              >
                <Icon kind="shuffle" /> Shuffle
              </button>
              <button
                type="button"
                className={styles.press}
                aria-pressed={props.slideshowMode === "weighted"}
                onClick={() => props.onSelectMode("weighted")}
              >
                <Icon kind="clock" /> Recent
              </button>
              <button
                type="button"
                className={styles.press}
                aria-pressed={props.slideshowMode === "similar"}
                onClick={() => props.onSelectMode("similar")}
              >
                <Icon kind="compass" /> Similar
              </button>
            </div>
            <div className={styles.transport}>
              <button
                type="button"
                className={styles.press}
                title="Previous"
                disabled={!props.canGoPrevious}
                aria-disabled={!props.canGoPrevious}
                onClick={props.onPrevious}
              >
                <Icon kind="previous" />
                <span className={styles.spoken}>Previous</span>
              </button>
              <button
                type="button"
                className={[styles.press, styles.pause].join(" ")}
                title={props.isPaused ? "Resume" : "Pause"}
                aria-pressed={props.isPaused}
                onClick={props.onTogglePaused}
              >
                <AdvanceRing
                  controlsVisible={props.controlsVisible}
                  nextAdvanceAt={props.nextAdvanceAt}
                  pausedRemainingMs={props.pausedRemainingMs}
                  timeDelay={props.timeDelay}
                />
                <Icon kind={props.isPaused ? "play" : "pause"} />
                <span className={styles.spoken}>{props.isPaused ? "Resume" : "Pause"}</span>
              </button>
              <button type="button" className={styles.press} title="Next" onClick={props.onNext}>
                <Icon kind="next" />
                <span className={styles.spoken}>Next</span>
              </button>
            </div>
          </div>
          <button
            ref={timingButtonRef}
            type="button"
            className={[styles.press, styles.timingToggle].join(" ")}
            aria-expanded={timingOpen}
            aria-controls={TIMING_ID}
            onClick={() => setTimingOpen((open) => !open)}
          >
            <Icon kind="repeat" /> Every {formatDelay(props.timeDelay)}
          </button>
        </div>
      </div>

      <div
        id={SETTINGS_ID}
        className={[styles.settings, settingsOpen ? styles.settingsOpen : ""]
          .filter(Boolean)
          .join(" ")}
      >
        <header className={styles.settingsHead}>
          <h2 className={styles.settingsTitle}>Settings</h2>
          <button
            ref={closeSettingsRef}
            type="button"
            className={styles.press}
            aria-label="Close settings"
            onClick={closeSettings}
          >
            <Icon kind="close" />
          </button>
        </header>
        {settingsOpen && props.filmstrip ? (
          <section className={styles.group}>
            <h3 className={styles.groupTitle}>Shown so far</h3>
            {props.filmstrip}
          </section>
        ) : null}
        <section className={styles.group} role="group" aria-label="Playback options">
          <h3 className={styles.groupTitle}>Playback</h3>
          <div className={styles.rows}>
            <SwitchRow
              on={props.timeAware}
              title="Bias the shuffle toward photos taken near the current hour and month"
              onClick={props.onToggleTimeAware}
            >
              Time-of-day
            </SwitchRow>
            {props.onToggleAnniversary && (
              <SwitchRow on={Boolean(props.anniversary)} onClick={props.onToggleAnniversary}>
                On this day
              </SwitchRow>
            )}

            <SwitchRow
              on={props.remixEnabled}
              title="Occasionally show two or three photos side by side at random"
              onClick={props.onToggleRemix}
            >
              Remix
            </SwitchRow>
            <button
              type="button"
              className={styles.row}
              title="Make the next slide a remix"
              onClick={props.onRemixNow}
            >
              Remix now
            </button>
            <SwitchRow
              on={props.alignCadence}
              title="Advance on the clock (:00, :15, :30, :45 for 15 minutes) instead of counting from when the slideshow opened"
              onClick={props.onToggleAlign}
            >
              Align to the clock
            </SwitchRow>
          </div>
        </section>
        <section className={styles.group} role="group" aria-label="Display controls">
          <h3 className={styles.groupTitle}>Display</h3>
          <div className={styles.rows}>
            <SwitchRow
              on={props.showCover}
              title={
                props.showCover
                  ? "Photos fill the screen (cropping). Tap to switch to fit."
                  : "Photos fit the screen (letterboxed). Tap to switch to fill."
              }
              onClick={props.onToggleCover}
            >
              Fill screen
            </SwitchRow>

            {!props.isFullscreenActive ? (
              <button
                type="button"
                className={styles.row}
                disabled={!props.isFullscreenSupported}
                aria-disabled={!props.isFullscreenSupported}
                onClick={props.onToggleFullscreen}
              >
                Fullscreen
              </button>
            ) : null}
          </div>
        </section>
        <section className={styles.group} role="group" aria-label="On the photo">
          <h3 className={styles.groupTitle}>On the photo</h3>
          <OverlayArranger overlay={overlay} names={POSITION_LABEL} onChange={onChangeOverlay} />
          <div className={styles.rows}>
            <ChoiceRow
              name="Map"
              value={overlay.map}
              labels={MAP_SHAPE_LABEL}
              onChange={(map) => onChangeOverlay({ map })}
            />
            {overlay.map !== "off" ? (
              <>
                <ChoiceRow
                  name="Map style"
                  value={overlay.mapStyle}
                  labels={MAP_LOOK_LABEL}
                  onChange={(mapStyle) => onChangeOverlay({ mapStyle })}
                />
                <ChoiceRow
                  name="Map position"
                  value={overlay.mapPosition}
                  labels={POSITION_LABEL}
                  onChange={(mapPosition) => onChangeOverlay({ mapPosition })}
                />
              </>
            ) : null}
          </div>
          <div className={styles.rows}>
            <ChoiceRow
              name="Clock"
              value={overlay.clock}
              labels={CLOCK_LABEL}
              onChange={(clock) =>
                onChangeOverlay({
                  clock,
                  // A clock around the map brings the map with it.
                  ...(clock === "dial" && overlay.map === "off" ? { map: "round" } : {}),
                })
              }
            />
            {clockHasPlace ? (
              <ChoiceRow
                name="Clock position"
                value={overlay.clockPosition}
                labels={POSITION_LABEL}
                onChange={(clockPosition) => onChangeOverlay({ clockPosition })}
              />
            ) : null}
            {overlay.clock === "digital" || overlay.clock === "taken" ? (
              <ChoiceRow
                name="Clock font"
                value={overlay.clockFont}
                labels={CLOCK_FONT_LABEL}
                onChange={(clockFont) => onChangeOverlay({ clockFont })}
              />
            ) : null}
            {overlay.clock === "digital" || overlay.clock === "taken" ? (
              <ChoiceRow
                name="Clock format"
                value={overlay.clockFormat}
                labels={CLOCK_FORMAT_LABEL}
                onChange={(clockFormat) => onChangeOverlay({ clockFormat })}
              />
            ) : null}
            {overlay.clock === "dial" || overlay.clock === "analog" ? (
              <ChoiceRow
                name="Notches"
                value={overlay.clockNotches}
                labels={CLOCK_NOTCHES_LABEL}
                onChange={(clockNotches) => onChangeOverlay({ clockNotches })}
              />
            ) : null}
            {overlay.clock !== "off" ? (
              <SwitchRow
                on={overlay.clockSeconds === "on"}
                onClick={() =>
                  onChangeOverlay({ clockSeconds: overlay.clockSeconds === "on" ? "off" : "on" })
                }
              >
                Seconds
              </SwitchRow>
            ) : null}
          </div>
          <div className={styles.rows}>
            <ChoiceRow
              name="Details"
              value={overlay.details}
              labels={DETAILS_LABEL}
              onChange={(details) => onChangeOverlay({ details })}
            />
            {overlay.details !== "off" ? (
              <ChoiceRow
                name="Details position"
                value={overlay.detailsPosition}
                labels={POSITION_LABEL}
                onChange={(detailsPosition) => onChangeOverlay({ detailsPosition })}
              />
            ) : null}
          </div>
          {overlay.details !== "off" || overlay.clock !== "off" ? (
            <div className={styles.rows}>
              <ChoiceRow
                name="Text font"
                value={overlay.textFont}
                labels={TEXT_FONT_LABEL}
                onChange={(textFont) => onChangeOverlay({ textFont })}
              />
            </div>
          ) : null}
        </section>
        <section className={styles.group} role="group" aria-label="Clips">
          <h3 className={styles.groupTitle}>Clips</h3>
          <div className={styles.rows}>
            <SwitchRow
              on={props.playClips}
              title="Play a video clip in place of its still frame"
              onClick={props.onTogglePlayClips}
            >
              Play clips
            </SwitchRow>

            <SwitchRow
              on={props.clipMuted}
              title={
                props.clipMuted
                  ? "Clips play silently. Press to play them with sound."
                  : "Clips play with sound. Press to play them silently."
              }
              disabled={!props.playClips}
              onClick={props.onToggleClipMuted}
            >
              Mute
            </SwitchRow>

            <SwitchRow
              on={props.clipLoop}
              title={
                props.clipLoop
                  ? "Clips repeat for as long as their slide lasts"
                  : "Clips play once, then rest on their still frame"
              }
              disabled={!props.playClips}
              onClick={props.onToggleClipLoop}
            >
              Loop
            </SwitchRow>
          </div>
          {/* iOS ignores a page-set volume, so the slider would change nothing. */}
          {props.volumeAdjustable === false ? null : (
            <div className={styles.rows}>
              {/* There is no slider component in the repo, and a native range
                  input brings its own keyboard and screen-reader behaviour for
                  free. The value is a percentage because that is what a person
                  sets; the page turns it back into 0..1. */}
              <label className={styles.row}>
                Volume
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
        </section>
        {props.bindings && props.onChangeBindings ? (
          <TouchSettings bindings={props.bindings} onChange={props.onChangeBindings} />
        ) : null}
        <section className={styles.group} role="group" aria-label="Topic">
          <h3 className={styles.groupTitle}>Topic</h3>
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
                <Button
                  type="submit"
                  className={styles.topicSeedButton}
                  disabled={props.topicBusy || topicDraft.trim().length === 0}
                >
                  {props.topicBusy ? (props.topicBusyLabel ?? "Seeding…") : "Seed"}
                </Button>
              </form>
            )}
            {props.topicError ? (
              <span className={styles.topicError} id={TOPIC_ERROR_ID} role="alert">
                {props.topicError}
              </span>
            ) : null}
          </div>
        </section>
        {props.presets ? (
          <section className={styles.group} role="group" aria-label="Slideshow presets">
            <h3 className={styles.groupTitle}>Presets</h3>
            {props.presets}
          </section>
        ) : null}
        <section className={styles.group} role="group" aria-label="Current photo context">
          <h3 className={styles.groupTitle}>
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
            </span>{" "}
            This photo
          </h3>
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

            <Button className={styles.action} onClick={props.onCopyLink}>
              {props.copiedPhotoLink ? `Copied ${linkNoun} link` : `Copy ${linkNoun} link`}
            </Button>

            <Button
              className={styles.action}
              title="Send the current photo to a system app via the share sheet"
              onClick={props.onShare}
            >
              Share
            </Button>
          </div>
        </section>
        <section className={styles.group} role="group" aria-label="Archive">
          <h3 className={styles.groupTitle}>Archive</h3>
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
        </section>
      </div>
    </div>
  );
});
