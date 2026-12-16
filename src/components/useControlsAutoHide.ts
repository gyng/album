import React, { useCallback, useEffect } from "react";

// Desktop controls auto-hide after a short idle; touch/coarse pointers get a
// much longer dwell since the user can't mouse-out to dismiss.
const CONTROLS_AUTO_HIDE_MS = 3000;
const TOUCH_CONTROLS_AUTO_HIDE_MS = 30000;

export type UseControlsAutoHide = {
  controlsVisible: boolean;
  setControlsVisible: React.Dispatch<React.SetStateAction<boolean>>;
  toolbarRef: React.RefObject<HTMLDivElement | null>;
  isCoarsePointer: boolean;
  setIsPointerOverToolbar: React.Dispatch<React.SetStateAction<boolean>>;
  // Keyboard focus entered or left the controls. While it is inside, they stay
  // up on any pointer type, and focus landing in hidden controls reveals them:
  // the toolbar is hidden by opacity, so its buttons remain in the tab order,
  // and that is the keyboard's way in.
  setKeyboardFocusInControls: (within: boolean) => void;
  // Bump the auto-hide deadline forward (touch only) so interactions keep the
  // toolbar awake; desktop gets this via the pointer-over-toolbar branch.
  extendControlsHideDeadline: () => void;
  // Desktop mouse-to-top reveal (no-op on coarse pointers, and during the
  // post-Hide suppression window).
  showControlsForDesktop: () => void;
  // Desktop "Hide" button: hide and suppress an immediate re-open from the
  // cursor still sitting over the top-edge trigger.
  hideDesktopControls: () => void;
  // Touch drag-up dismiss: hide WITHOUT the desktop re-show suppression.
  dismissControls: () => void;
};

// Owns the slideshow controls' visibility lifecycle: coarse-pointer detection,
// an independent hide deadline, the animated progress ring, and
// the desktop show/hide + post-Hide suppression.
export const useControlsAutoHide = (): UseControlsAutoHide => {
  const [controlsVisible, setControlsVisible] = React.useState(true);
  // Both rings inherit this property. Updating the toolbar directly keeps
  // countdown ticks out of the slideshow's render and media lifecycle.
  const toolbarRef = React.useRef<HTMLDivElement>(null);
  const setControlsHideProgress = useCallback((progress: number) => {
    toolbarRef.current?.style.setProperty(
      "--hide-progress",
      String(Math.max(0, Math.min(1, progress))),
    );
  }, []);
  const [isCoarsePointer, setIsCoarsePointer] = React.useState(false);
  const [isPointerOverToolbar, setIsPointerOverToolbar] = React.useState(false);
  const hoverHeld = isPointerOverToolbar && !isCoarsePointer;
  const [isKeyboardFocusInControls, setIsKeyboardFocusInControls] = React.useState(false);
  const controlsHideDeadlineRef = React.useRef<number | null>(null);
  const suppressDesktopShowUntilRef = React.useRef(0);

  const extendControlsHideDeadline = useCallback(() => {
    if (!isCoarsePointer || !controlsVisible) {
      return;
    }
    controlsHideDeadlineRef.current = Date.now() + TOUCH_CONTROLS_AUTO_HIDE_MS;
    setControlsHideProgress(1);
  }, [controlsVisible, isCoarsePointer, setControlsHideProgress]);

  useEffect(() => {
    const coarsePointerQuery = window.matchMedia("(hover: none), (pointer: coarse)");
    const syncCoarsePointer = () => {
      setIsCoarsePointer(coarsePointerQuery.matches);
    };

    // Subscribe to the media query and seed the initial value (client-only).
    syncCoarsePointer();
    coarsePointerQuery.addEventListener("change", syncCoarsePointer);
    return () => {
      coarsePointerQuery.removeEventListener("change", syncCoarsePointer);
    };
  }, []);

  useEffect(() => {
    if (!controlsVisible) {
      controlsHideDeadlineRef.current = null;
      setControlsHideProgress(0);
      return;
    }

    // A cursor resting on the toolbar is someone reading it, so the countdown
    // waits. A finger cannot rest anywhere: iPadOS synthesises a mouse enter on
    // the tap that presses a toolbar button and sends no leave until a tap
    // lands elsewhere, so honouring the latch there stopped the clock for the
    // rest of the session — tapping "Keep screen awake" left the controls up.
    // Touch keeps the toolbar awake by extending the deadline instead.
    //
    // Keyboard focus is different: it only arrives from a key press, and it
    // does leave, so it holds the controls on any pointer type. Without it the
    // toolbar vanished three seconds into tabbing through it.
    if (hoverHeld || isKeyboardFocusInControls) {
      controlsHideDeadlineRef.current = null;
      setControlsHideProgress(1);
      return;
    }

    // Touch/coarse-pointer gets a much longer dwell since the user can't
    // mouse-out to dismiss. The ring still renders to make the impending
    // auto-hide discoverable.
    const autoHideMs = isCoarsePointer ? TOUCH_CONTROLS_AUTO_HIDE_MS : CONTROLS_AUTO_HIDE_MS;
    controlsHideDeadlineRef.current = Date.now() + autoHideMs;
    // WebKit can stop delivering animation frames after a locked iPad swaps
    // runtime iframes. Sample wall time even then, and catch up on resume if
    // the browser suspended timers too. About 120 steps suffice for the ring.
    const step = autoHideMs / 120;
    let hideTimerId = 0;
    let active = true;
    const checkDeadline = () => {
      const deadline = controlsHideDeadlineRef.current;
      if (!active || deadline === null) return;
      window.clearTimeout(hideTimerId);
      const remaining = deadline - Date.now();
      setControlsHideProgress(remaining / autoHideMs);
      if (remaining <= 0) {
        controlsHideDeadlineRef.current = null;
        setControlsVisible(false);
        return;
      }
      hideTimerId = window.setTimeout(checkDeadline, Math.min(step, remaining));
    };

    const checkOnResume = () => {
      if (document.visibilityState !== "hidden") checkDeadline();
    };

    checkDeadline();
    window.addEventListener("pageshow", checkOnResume);
    window.addEventListener("focus", checkOnResume);
    document.addEventListener("visibilitychange", checkOnResume);

    return () => {
      active = false;
      window.clearTimeout(hideTimerId);
      window.removeEventListener("pageshow", checkOnResume);
      window.removeEventListener("focus", checkOnResume);
      document.removeEventListener("visibilitychange", checkOnResume);
    };
  }, [
    controlsVisible,
    isCoarsePointer,
    hoverHeld,
    isKeyboardFocusInControls,
    setControlsHideProgress,
  ]);

  const setKeyboardFocusInControls = useCallback((within: boolean) => {
    setIsKeyboardFocusInControls(within);
    if (within) setControlsVisible(true);
  }, []);

  const showControlsForDesktop = useCallback(() => {
    if (isCoarsePointer) {
      return;
    }
    if (Date.now() < suppressDesktopShowUntilRef.current) {
      return;
    }
    setControlsVisible(true);
  }, [isCoarsePointer]);

  const hideDesktopControls = useCallback(() => {
    controlsHideDeadlineRef.current = null;
    suppressDesktopShowUntilRef.current = Date.now() + 700;
    // Hide pressed from the keyboard leaves focus on the Hide button; that
    // focus must not pin the toolbar open the next time it is shown.
    setIsKeyboardFocusInControls(false);
    setControlsVisible(false);
  }, []);

  const dismissControls = useCallback(() => {
    controlsHideDeadlineRef.current = null;
    setIsKeyboardFocusInControls(false);
    setControlsVisible(false);
  }, []);

  return {
    controlsVisible,
    setControlsVisible,
    toolbarRef,
    isCoarsePointer,
    setIsPointerOverToolbar,
    setKeyboardFocusInControls,
    extendControlsHideDeadline,
    showControlsForDesktop,
    hideDesktopControls,
    dismissControls,
  };
};
