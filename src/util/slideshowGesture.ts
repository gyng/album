import { DEFAULT_BINDINGS, type TouchAction, type TouchBindings } from "./slideshowBindings";
import { getSlideshowTouchTapAction } from "./slideshowTouch";

// Pure decision cores for the slideshow's pointer-gesture machine. The
// imperative shell (pointer capture, setState, haptics, refs, and the
// synthetic-click suppression ref) stays in the page; these encode the
// branching so the densest part of the gesture logic is unit-tested.

/** What a release would do. `hide` is the controls going away again. */
export type GestureHint = Exclude<TouchAction, "none"> | "hide";
export type HorizontalDirection = "next" | "previous";
export type VerticalDirection = "down" | "up";

export type GestureThresholds = {
  swipeCommitPx: number;
  swipeHintPx: number;
  pullCommitPx: number;
  pullHintPx: number;
};

export const DEFAULT_GESTURE_THRESHOLDS: GestureThresholds = {
  swipeCommitPx: 48,
  // Hint fades in from half the commit distance for swipes, a third for pulls.
  swipeHintPx: 24,
  pullCommitPx: 72,
  pullHintPx: 24,
};

// Below this drift a touch release counts as a tap (tap-zone navigation)
// rather than a swipe. Exported so the page can cancel a pending
// hold-to-pause timer once the finger has clearly started moving.
export const TAP_MAX_DRIFT_PX = 12;

// How long a still touch must rest before it becomes a hold-to-pause.
export const HOLD_TO_PAUSE_MS = 450;

// Ignore resting-finger wobble only until a drag starts. Reapplying this at
// the centre of an active drag would make reversals feel stuck again.
const DRAG_START_PX = 8;

// Finger-following is visual feedback, not a navigation decision. The 24px
// hint and 48px release thresholds still decide the gesture. Before an axis
// commits, vertical intent can win even after visual following has started.
export const resolveDragOffset = (input: {
  deltaX: number;
  deltaY: number;
  dragStarted?: boolean;
  committedHorizontal?: HorizontalDirection;
  committedVertical?: VerticalDirection;
}): number => {
  if (input.committedVertical) return 0;
  if (!input.dragStarted && !input.committedHorizontal && Math.abs(input.deltaX) < DRAG_START_PX) {
    return 0;
  }
  return input.committedHorizontal || Math.abs(input.deltaX) > Math.abs(input.deltaY)
    ? input.deltaX
    : 0;
};

const progressFromDistance = (distance: number, hintPx: number, commitPx: number): number =>
  Math.max(0, Math.min(1, (distance - hintPx) / (commitPx - hintPx)));

// What the move handler should do with the current pointer delta. "ignore"
// means leave all visuals untouched (the other axis is already committed); an
// "update" carries the fresh visual state plus any newly-committed axis
// direction the caller should persist on the gesture.
export type PointerMoveResolution =
  | { kind: "ignore" }
  | {
      kind: "update";
      committedHorizontal?: HorizontalDirection;
      committedVertical?: VerticalDirection;
      hint: GestureHint | null;
      pullProgress: number;
      swipeProgress: number;
      armed: boolean;
    };

const IDLE: PointerMoveResolution = {
  kind: "update",
  hint: null,
  pullProgress: 0,
  swipeProgress: 0,
  armed: false,
};

const hintFor = (
  action: TouchAction,
  { controlsWereVisible }: { controlsWereVisible: boolean },
): GestureHint | null =>
  action === "none" ? null : action === "controls" && controlsWereVisible ? "hide" : action;

/** What a sideways drag does. Only turning the slide carries the photograph along. */
export const swipeAction = (deltaX: number, bindings: TouchBindings): TouchAction =>
  deltaX < 0 ? bindings.swipeLeft : bindings.swipeRight;
export const dragTurnsSlide = (deltaX: number, bindings: TouchBindings): boolean => {
  const action = swipeAction(deltaX, bindings);
  return action === "next" || action === "previous";
};

export const resolvePointerMove = (
  input: {
    deltaX: number;
    deltaY: number;
    committedHorizontal?: HorizontalDirection;
    committedVertical?: VerticalDirection;
    controlsWereVisible: boolean;
    bindings?: TouchBindings;
  },
  thresholds: GestureThresholds = DEFAULT_GESTURE_THRESHOLDS,
): PointerMoveResolution => {
  const bindings = input.bindings ?? DEFAULT_BINDINGS;
  const horizontalDistance = Math.abs(input.deltaX);
  const verticalDistance = Math.abs(input.deltaY);

  const isVertical =
    verticalDistance >= thresholds.pullHintPx && verticalDistance > horizontalDistance;
  const isHorizontal =
    horizontalDistance >= thresholds.swipeHintPx && horizontalDistance > verticalDistance;

  if (isVertical) {
    // Once horizontal is committed, ignore vertical drift (and vice versa).
    if (input.committedHorizontal) {
      return { kind: "ignore" };
    }

    const direction: VerticalDirection = input.deltaY > 0 ? "down" : "up";

    // A downward pull from a controls-visible state has no action.
    if (direction === "down" && input.controlsWereVisible) {
      return IDLE;
    }

    // Reversed past the committed direction → cancel the visual.
    if (input.committedVertical && input.committedVertical !== direction) {
      return IDLE;
    }

    const hint =
      direction === "up" && input.controlsWereVisible
        ? "hide"
        : hintFor(direction === "down" ? bindings.swipeDown : bindings.swipeUp, input);
    const pullProgress = progressFromDistance(
      verticalDistance,
      thresholds.pullHintPx,
      thresholds.pullCommitPx,
    );
    return {
      kind: "update",
      committedVertical: input.committedVertical ?? direction,
      hint,
      pullProgress,
      swipeProgress: 0,
      // A vertical release commits at swipeCommitPx (see resolvePointerUpAction),
      // so the armed cue/haptic must fire at that same distance — not at the
      // larger pullCommitPx the pull visual fills to, which left 48–72px pulls
      // committing while the indicator still read "un-armed".
      armed: hint !== null && verticalDistance >= thresholds.swipeCommitPx,
    };
  }

  if (isHorizontal) {
    if (input.committedVertical) {
      return { kind: "ignore" };
    }

    const direction: HorizontalDirection = input.deltaX < 0 ? "next" : "previous";

    if (input.committedHorizontal && input.committedHorizontal !== direction) {
      return IDLE;
    }

    const committedHorizontal = input.committedHorizontal ?? direction;
    const hint = hintFor(
      committedHorizontal === "next" ? bindings.swipeLeft : bindings.swipeRight,
      input,
    );
    const swipeProgress = progressFromDistance(
      horizontalDistance,
      thresholds.swipeHintPx,
      thresholds.swipeCommitPx,
    );
    return {
      kind: "update",
      committedHorizontal,
      hint,
      pullProgress: 0,
      swipeProgress,
      armed: hint !== null && swipeProgress >= 1,
    };
  }

  return IDLE;
};

export type GestureAction =
  | "next"
  | "previous"
  | "show-controls"
  | "hide-controls"
  | "remix"
  | "toggle-pause"
  | "none";

const actionFor = (action: TouchAction, controlsWereVisible: boolean): GestureAction =>
  action === "controls"
    ? controlsWereVisible
      ? "hide-controls"
      : "show-controls"
    : action === "pause"
      ? "toggle-pause"
      : action;

// What the release handler should do, plus whether the synthetic click the
// browser fires after a touch pointerup must be swallowed. The cancel branches
// deliberately return suppressClick:false to preserve the original behaviour.
export const resolvePointerUpAction = (
  input: {
    deltaX: number;
    deltaY: number;
    isTouchLike: boolean;
    // A hold-to-pause fired during this gesture: the release only resumes the
    // cadence, so it must never navigate regardless of drift.
    held?: boolean;
    committedHorizontal?: HorizontalDirection;
    committedVertical?: VerticalDirection;
    controlsWereVisible: boolean;
    tap: {
      clientX: number;
      // Lazy so the layout read (getBoundingClientRect → reflow) only happens
      // on the tap path, not on every swipe/pull/cancel release.
      getBounds: () => { left: number; width: number };
      canGoPrevious: boolean;
    };
    bindings?: TouchBindings;
  },
  thresholds: GestureThresholds = DEFAULT_GESTURE_THRESHOLDS,
): { action: GestureAction; suppressClick: boolean } => {
  const bindings = input.bindings ?? DEFAULT_BINDINGS;
  const bound = (action: TouchAction) => actionFor(action, input.controlsWereVisible);
  if (input.held) {
    return { action: "none", suppressClick: true };
  }

  const horizontalDistance = Math.abs(input.deltaX);
  const verticalDistance = Math.abs(input.deltaY);
  const horizontalCommitted = !!input.committedHorizontal;
  const verticalCommitted = !!input.committedVertical;
  const swipe = thresholds.swipeCommitPx;

  // Horizontal commits are un-gated by pointer type: a mouse drag past the
  // threshold still navigates. Vertical commits are touch-first and gated on
  // touch/pen so a mouse drag-up never silently triggers a remix.
  const treatAsHorizontal = horizontalCommitted
    ? horizontalDistance >= swipe
    : !verticalCommitted && horizontalDistance >= swipe && horizontalDistance > verticalDistance;
  const treatAsVertical =
    input.isTouchLike &&
    (verticalCommitted
      ? verticalDistance >= swipe
      : !horizontalCommitted && verticalDistance >= swipe && verticalDistance > horizontalDistance);

  if (treatAsHorizontal) {
    const finalDirection: HorizontalDirection = input.deltaX < 0 ? "next" : "previous";
    // Dragged back past the start in the opposite direction → cancelled.
    if (input.committedHorizontal && finalDirection !== input.committedHorizontal) {
      return { action: "none", suppressClick: false };
    }
    return {
      // A mouse drags the slides whatever the fingers do.
      action: input.isTouchLike ? bound(swipeAction(input.deltaX, bindings)) : finalDirection,
      suppressClick: true,
    };
  }

  if (treatAsVertical) {
    const finalDirection: VerticalDirection = input.deltaY > 0 ? "down" : "up";
    if (input.committedVertical && finalDirection !== input.committedVertical) {
      return { action: "none", suppressClick: false };
    }

    const effective = input.committedVertical ?? finalDirection;
    if (effective === "down") {
      if (!input.controlsWereVisible) {
        return { action: bound(bindings.swipeDown), suppressClick: true };
      }
      return { action: "none", suppressClick: false };
    }

    // Upward pull: hide visible controls, whatever else it is bound to.
    if (input.controlsWereVisible) {
      return { action: "hide-controls", suppressClick: true };
    }
    return { action: bound(bindings.swipeUp), suppressClick: true };
  }

  if (input.isTouchLike) {
    // The browser synthesises a click after every touch pointerup; swallow it
    // for any touch release that reached here so a jitter or cancelled gesture
    // can't fall through to the image's onClick and silently advance.
    if (horizontalDistance < TAP_MAX_DRIFT_PX && verticalDistance < TAP_MAX_DRIFT_PX) {
      const onLeft =
        getSlideshowTouchTapAction({
          clientX: input.tap.clientX,
          bounds: input.tap.getBounds(),
          canGoPrevious: true,
        }) === "previous";
      const tapped = onLeft ? bindings.tapLeft : bindings.tap;
      return {
        // Nothing behind the first photograph: a tap goes on instead.
        action: tapped === "previous" && !input.tap.canGoPrevious ? "next" : bound(tapped),
        suppressClick: true,
      };
    }
    return { action: "none", suppressClick: true };
  }

  return { action: "none", suppressClick: false };
};
