/**
 * @jest-environment jsdom
 */

import { useLayoutEffect } from "react";
import { act, renderHook } from "@testing-library/react";
import { useControlsAutoHide } from "./useControlsAutoHide";

const mockMatchMedia = (matches: boolean) => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
};

function renderControls() {
  const toolbar = document.createElement("div");
  return renderHook(() => {
    const controls = useControlsAutoHide();
    const { toolbarRef } = controls;
    useLayoutEffect(() => {
      toolbarRef.current = toolbar;
    }, [toolbarRef]);
    return {
      ...controls,
      get controlsHideProgress() {
        return Number.parseFloat(toolbar.style.getPropertyValue("--hide-progress"));
      },
    };
  });
}

describe("useControlsAutoHide", () => {
  beforeEach(() => {
    // Fake timers keep the hide deadline and desktop reveal suppression deterministic.
    jest.useFakeTimers();
    mockMatchMedia(false); // desktop / fine pointer by default
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("starts with controls visible and a full progress ring", () => {
    const { result } = renderControls();
    expect(result.current.controlsVisible).toBe(true);
    expect(result.current.controlsHideProgress).toBe(1);
    expect(result.current.isCoarsePointer).toBe(false);

    act(() => result.current.extendControlsHideDeadline());
    expect(result.current.controlsHideProgress).toBe(1);
  });

  it("reflects a coarse pointer from matchMedia", () => {
    mockMatchMedia(true);
    const { result } = renderControls();
    expect(result.current.isCoarsePointer).toBe(true);
  });

  it("dismissControls hides without suppressing a subsequent desktop reveal", () => {
    const { result } = renderControls();
    act(() => result.current.dismissControls());
    expect(result.current.controlsVisible).toBe(false);
    // No suppression window → the top-edge reveal works immediately.
    act(() => result.current.showControlsForDesktop());
    expect(result.current.controlsVisible).toBe(true);
  });

  it("hideDesktopControls suppresses an immediate re-open, then allows it after 700ms", () => {
    const { result } = renderControls();
    act(() => result.current.hideDesktopControls());
    expect(result.current.controlsVisible).toBe(false);

    // Within the 700ms suppression window the cursor-on-trigger reveal is ignored.
    act(() => result.current.showControlsForDesktop());
    expect(result.current.controlsVisible).toBe(false);

    // After the window elapses, the reveal works.
    act(() => {
      jest.advanceTimersByTime(701);
    });
    act(() => result.current.showControlsForDesktop());
    expect(result.current.controlsVisible).toBe(true);
  });

  it("showControlsForDesktop is a no-op on a coarse pointer", () => {
    mockMatchMedia(true);
    const { result } = renderControls();
    act(() => result.current.dismissControls());
    expect(result.current.controlsVisible).toBe(false);
    act(() => result.current.showControlsForDesktop());
    // Coarse pointers drive visibility via touch gestures, not mouse-to-top.
    expect(result.current.controlsVisible).toBe(false);

    act(() => result.current.extendControlsHideDeadline());
    expect(result.current.controlsHideProgress).toBe(0);
  });

  it("counts down and hides desktop controls after the idle deadline", () => {
    const { result } = renderControls();

    act(() => {
      jest.advanceTimersByTime(1500);
    });
    expect(result.current.controlsHideProgress).toBeGreaterThan(0);
    expect(result.current.controlsHideProgress).toBeLessThan(1);

    act(() => {
      jest.advanceTimersByTime(1600);
    });
    expect(result.current.controlsVisible).toBe(false);
    expect(result.current.controlsHideProgress).toBe(0);
  });

  it("hides touch controls after reload even when animation frames stop arriving", () => {
    mockMatchMedia(true);
    jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    jest.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const { result } = renderControls();
    const initial = result.current;
    act(() => {
      jest.advanceTimersByTime(15000);
    });
    expect(result.current.controlsHideProgress).toBeCloseTo(0.5);
    expect(result.current).toBe(initial);
    act(() => {
      jest.advanceTimersByTime(16000);
    });
    expect(result.current.controlsVisible).toBe(false);
    expect(result.current.controlsHideProgress).toBe(0);
    jest.restoreAllMocks();
  });

  it("checks an expired touch deadline when the document resumes without timer delivery", () => {
    mockMatchMedia(true);
    jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    jest.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const { result } = renderControls();
    act(() => {
      jest.setSystemTime(Date.now() + 31000);
      window.dispatchEvent(new Event("pageshow"));
    });
    expect(result.current.controlsVisible).toBe(false);
    expect(result.current.controlsHideProgress).toBe(0);
    jest.restoreAllMocks();
  });

  it("keeps the extended touch deadline when animation frames have stalled", () => {
    mockMatchMedia(true);
    jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    jest.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const { result } = renderControls();
    act(() => {
      jest.advanceTimersByTime(20000);
    });
    act(() => {
      result.current.extendControlsHideDeadline();
    });
    act(() => {
      jest.advanceTimersByTime(29000);
    });
    expect(result.current.controlsVisible).toBe(true);
    act(() => {
      jest.advanceTimersByTime(1100);
    });
    expect(result.current.controlsVisible).toBe(false);
    jest.restoreAllMocks();
  });

  it("pauses the countdown while the pointer is over the toolbar", () => {
    const { result } = renderControls();

    act(() => result.current.setIsPointerOverToolbar(true));
    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(result.current.controlsVisible).toBe(true);
    expect(result.current.controlsHideProgress).toBe(1);
  });

  // A keyboard reader tabbing through the toolbar had it vanish from under the
  // focus after three seconds: only a resting cursor held it open.
  it("holds the controls open while keyboard focus is inside them, on any pointer", () => {
    mockMatchMedia(true);
    const { result } = renderControls();

    act(() => result.current.setKeyboardFocusInControls(true));
    act(() => {
      jest.advanceTimersByTime(60000);
    });
    expect(result.current.controlsVisible).toBe(true);
    expect(result.current.controlsHideProgress).toBe(1);

    act(() => result.current.setKeyboardFocusInControls(false));
    act(() => {
      jest.advanceTimersByTime(31000);
    });
    expect(result.current.controlsVisible).toBe(false);
  });

  it("reveals hidden controls when keyboard focus lands in them", () => {
    mockMatchMedia(true);
    const { result } = renderControls();
    act(() => result.current.dismissControls());

    act(() => result.current.setKeyboardFocusInControls(true));

    expect(result.current.controlsVisible).toBe(true);
  });

  it("keeps counting down on a coarse pointer, which cannot leave the toolbar", () => {
    // iPadOS synthesises a mouse enter on the tap that presses a toolbar
    // button, and nothing sends the matching leave until a tap lands somewhere
    // else. Holding the controls open for that latch left the toolbar on screen
    // for the rest of the session after "Keep screen awake" was tapped.
    mockMatchMedia(true);
    const { result } = renderControls();

    act(() => result.current.setIsPointerOverToolbar(true));
    act(() => {
      jest.advanceTimersByTime(31000);
    });

    expect(result.current.controlsVisible).toBe(false);
  });

  it("extends the longer touch deadline after an interaction", () => {
    mockMatchMedia(true);
    const { result } = renderControls();

    act(() => {
      jest.advanceTimersByTime(20000);
    });
    expect(result.current.controlsVisible).toBe(true);

    act(() => result.current.extendControlsHideDeadline());
    act(() => {
      jest.advanceTimersByTime(29000);
    });
    expect(result.current.controlsVisible).toBe(true);

    act(() => {
      jest.advanceTimersByTime(1100);
    });
    expect(result.current.controlsVisible).toBe(false);
  });

  it("cancels the countdown after an explicit hide and on unmount", () => {
    const { result, unmount } = renderControls();
    act(() => result.current.hideDesktopControls());
    expect(jest.getTimerCount()).toBe(0);
    expect(result.current.controlsHideProgress).toBe(0);
    act(() => result.current.setControlsVisible(true));
    expect(jest.getTimerCount()).toBe(1);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});
