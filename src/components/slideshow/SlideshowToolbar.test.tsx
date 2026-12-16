/**
 * @jest-environment jsdom
 */

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { SlideshowToolbar, SlideshowToolbarProps, formatCountdown } from "./SlideshowToolbar";
import { EMPTY_POOL_STATS } from "../../util/slideshowQueue";

const noop = () => {};

const makeProps = (overrides: Partial<SlideshowToolbarProps> = {}): SlideshowToolbarProps => ({
  onFocusCapture: noop,
  onPointerOverToolbar: noop,
  poolStats: EMPTY_POOL_STATS,
  dataVersionLabel: null,
  dataVersionTitle: null,
  isCheckingDataVersion: false,
  onCheckDataVersion: noop,
  sessionStartedAt: null,
  codeBuiltAt: null,
  albumName: "Album",
  photoName: "Photo",
  playbackSubtitle: "Sub",
  playbackContextLabel: "Context",
  onExit: noop,
  onNavigate: noop,
  slideshowMode: "random",
  onSelectMode: noop,
  timeAware: false,
  onToggleTimeAware: noop,
  remixEnabled: false,
  onToggleRemix: noop,
  playClips: true,
  onTogglePlayClips: noop,
  clipMuted: true,
  onToggleClipMuted: noop,
  clipLoop: false,
  onToggleClipLoop: noop,
  clipVolume: 0.5,
  onChangeClipVolume: noop,
  onRemixNow: noop,
  isPaused: false,
  onTogglePaused: noop,
  canGoPrevious: false,
  onPrevious: noop,
  onNext: noop,
  onHide: noop,
  toolbarRef: { current: null },
  showClock: false,
  onToggleClock: noop,
  showDetails: false,
  onToggleDetails: noop,
  showMap: false,
  onToggleMap: noop,
  detailsAlignment: "left",
  onCycleAlignment: noop,
  showCover: false,
  onToggleCover: noop,
  isFullscreenActive: false,
  isFullscreenSupported: true,
  onToggleFullscreen: noop,
  isWakeLockActive: false,
  isWakeLockSupported: true,
  onTryWakeLock: noop,
  timeDelay: 10000,
  onSelectDelay: noop,
  showLongTimings: false,
  onToggleLongTimings: noop,
  controlsVisible: true,
  nextAdvanceAt: null,
  pausedRemainingMs: 10000,
  alignCadence: false,
  onToggleAlign: noop,
  topic: null,
  topicBusy: false,
  topicError: null,
  onSubmitTopic: noop,
  onClearTopic: noop,
  onInspectImage: noop,
  onCopyLink: noop,
  copiedPhotoLink: false,
  onShare: noop,
  ...overrides,
});

describe("SlideshowToolbar", () => {
  const firePointer = (
    node: Element,
    type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
    values: Record<string, string | number>,
  ) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.entries(values).forEach(([key, value]) => {
      Object.defineProperty(event, key, { configurable: true, value });
    });
    fireEvent(node, event);
  };

  it("updates the countdown independently and freezes it on pause", () => {
    jest.useFakeTimers({ now: new Date(2026, 1, 1, 12, 0, 0) });
    try {
      const props = makeProps({ nextAdvanceAt: Date.now() + 61000, pausedRemainingMs: null });
      const view = render(<SlideshowToolbar {...props} />);
      expect(screen.getByText("1m 01s")).toBeTruthy();
      act(() => {
        jest.advanceTimersByTime(2000);
      });
      expect(screen.getByText("59s")).toBeTruthy();
      view.rerender(
        <SlideshowToolbar {...props} nextAdvanceAt={null} pausedRemainingMs={59000} isPaused />,
      );
      act(() => {
        jest.advanceTimersByTime(30000);
      });
      expect(screen.getByText("59s")).toBeTruthy();
      view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps the primary iPad session actions together and easy to identify", () => {
    const onHide = jest.fn();
    const onTryWakeLock = jest.fn();

    render(<SlideshowToolbar {...makeProps({ onHide, onTryWakeLock })} />);

    const session = screen.getByRole("group", { name: "Slideshow session" });
    const hide = within(session).getByRole("button", { name: "Hide controls" });
    const awake = within(session).getByRole("button", { name: "Keep screen awake" });

    expect(session.contains(hide)).toBe(true);
    expect(session.contains(awake)).toBe(true);
    expect(awake.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(hide);
    fireEvent.click(awake);

    expect(onHide).toHaveBeenCalledTimes(1);
    expect(onTryWakeLock).toHaveBeenCalledTimes(1);
  });

  it("delegates gallery exit so an embedded slideshow can leave its outer shell", () => {
    const onExit = jest.fn();
    render(<SlideshowToolbar {...makeProps({ onExit })} />);

    fireEvent.click(screen.getByRole("link", { name: /Snapshots Slideshow/ }));

    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("delegates album navigation so an embedded slideshow does not navigate inside its frame", () => {
    const onNavigate = jest.fn();
    render(<SlideshowToolbar {...makeProps({ onNavigate })} />);

    fireEvent.click(screen.getByRole("link", { name: /Context in Album/ }));

    expect(onNavigate).toHaveBeenCalledWith("/album/Album#Photo");
  });

  it("lets the browser open links in a new tab on modifier and middle-clicks", () => {
    const onExit = jest.fn();
    const onNavigate = jest.fn();
    render(<SlideshowToolbar {...makeProps({ onExit, onNavigate })} />);

    const home = screen.getByRole("link", { name: /Snapshots Slideshow/ });
    const context = screen.getByRole("link", { name: /Context in Album/ });

    // A meta/ctrl/shift-click, or a middle-click, must fall through to the
    // native navigation instead of being hijacked into a same-tab handler.
    const metaClick = fireEvent.click(home, { metaKey: true });
    const middleClick = fireEvent.click(context, { button: 1 });

    expect(onExit).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
    // Not prevented: fireEvent returns false only when preventDefault was called.
    expect(metaClick).toBe(true);
    expect(middleClick).toBe(true);

    // A plain primary click is still handled in-shell.
    fireEvent.click(home);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("opens the diagnostics report from the pool stats", () => {
    // The pool stats already report where the photos came from and how old the
    // data is, so they carry the way in to the rest of the session's state
    // rather than a control of their own.
    const onNavigate = jest.fn();
    render(<SlideshowToolbar {...makeProps({ onNavigate })} />);

    const diagnostics = screen.getByRole("link", { name: /diagnostics/i });
    expect(diagnostics).toHaveAttribute("href", "/slideshow/diagnostics");

    fireEvent.click(diagnostics);
    expect(onNavigate).toHaveBeenCalledWith("/slideshow/diagnostics");
  });

  it("reports how long the session has run and how old the running code is", () => {
    const hourMs = 3600000;
    render(
      <SlideshowToolbar
        {...makeProps({
          sessionStartedAt: Date.now() - 14 * hourMs,
          codeBuiltAt: new Date(Date.now() - 3 * 24 * hourMs).toISOString(),
        })}
      />,
    );

    const diagnostics = screen.getByRole("link", { name: /diagnostics/i });
    expect(diagnostics.textContent).toMatch(/running 14 hr/i);
    expect(diagnostics.textContent).toMatch(/code 3 days/i);
  });

  it("still offers diagnostics before any photos have loaded", () => {
    render(<SlideshowToolbar {...makeProps({ poolStats: EMPTY_POOL_STATS })} />);

    expect(screen.getByRole("link", { name: /diagnostics/i })).toBeInTheDocument();
  });

  it("collapses the rarely-used groups behind one disclosure", () => {
    // Phone-only in effect (the collapse itself is a media query), but the
    // control and the region it owns are the part a screen reader and a test
    // can hold on to.
    render(<SlideshowToolbar {...makeProps()} />);

    const toggle = screen.getByRole("button", { name: /more settings/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    const region = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(region).not.toBeNull();
    expect(region?.contains(screen.getByRole("group", { name: "Display controls" }))).toBe(true);
    expect(region?.contains(screen.getByRole("group", { name: "Playback mode" }))).toBe(false);

    fireEvent.click(toggle);

    expect(screen.getByRole("button", { name: /fewer settings/i })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("shows an unambiguous active screen-awake status", () => {
    render(<SlideshowToolbar {...makeProps({ isWakeLockActive: true })} />);

    const session = screen.getByRole("group", { name: "Slideshow session" });
    const awake = within(session).getByRole("button", { name: "Screen stays awake" });
    expect(awake.getAttribute("aria-pressed")).toBe("true");
    expect(awake.textContent).toContain("Active for this session");
  });

  it("renders a home link to the gallery root (the pull-up toolbar is the only way back on touch)", () => {
    render(<SlideshowToolbar {...makeProps()} />);

    const home = screen.getByRole("link", { name: /snapshots/i });
    expect(home.getAttribute("href")).toBe("/");
  });

  it("shows the data version badge and checks for updates on click", () => {
    const onCheckDataVersion = jest.fn();

    render(
      <SlideshowToolbar
        {...makeProps({
          poolStats: {
            count: 1234,
            newestDate: new Date("2026-06-29T12:00:00Z"),
          },
          dataVersionLabel: "data 29 Jun 20:00",
          dataVersionTitle: "Photo database last modified 29/06/2026, 20:00:00.",
          onCheckDataVersion,
        })}
      />,
    );

    const badge = screen.getByRole("link", { name: /1,234 photos/i });
    expect(badge.textContent).toContain("data 29 Jun 20:00");

    fireEvent.click(screen.getByRole("button", { name: /check for the latest photo data/i }));

    expect(onCheckDataVersion).toHaveBeenCalledTimes(1);
  });

  it("shows fallback and checking states for a pool without a newest date", () => {
    const { rerender } = render(
      <SlideshowToolbar
        {...makeProps({
          poolStats: { count: 2, newestDate: null },
          isCheckingDataVersion: true,
        })}
      />,
    );
    const checking = screen.getByRole("link", { name: /2 photos/i });
    expect(checking.textContent).toContain("checking data");
    expect(
      screen
        .getByRole("button", { name: /check for the latest photo data/i })
        .getAttribute("title"),
    ).toContain("photo data");

    rerender(<SlideshowToolbar {...makeProps({ poolStats: { count: 2, newestDate: null } })} />);
    expect(screen.getByRole("link", { name: /2 photos/i }).textContent).toContain("data unknown");
  });

  it("supports close-handle taps, swipes, cancellation, and click suppression", () => {
    const onHide = jest.fn();
    const onFocusCapture = jest.fn();
    const onPointerOverToolbar = jest.fn();
    const { container } = render(
      <SlideshowToolbar {...makeProps({ onHide, onFocusCapture, onPointerOverToolbar })} />,
    );
    const hide = screen.getByRole("button", { name: "Hide controls" });
    const root = container.firstElementChild as HTMLElement;
    const capture = jest.fn();
    Object.defineProperty(hide, "setPointerCapture", { configurable: true, value: capture });

    firePointer(hide, "pointermove", { pointerType: "touch", clientY: 50, pointerId: 1 });
    firePointer(hide, "pointerup", { pointerType: "touch", clientY: 50, pointerId: 1 });
    firePointer(hide, "pointerdown", { pointerType: "mouse", clientY: 100, pointerId: 1 });
    expect(capture).not.toHaveBeenCalled();

    firePointer(hide, "pointerdown", { pointerType: "touch", clientY: 100, pointerId: 2 });
    firePointer(hide, "pointermove", { pointerType: "touch", clientY: -40, pointerId: 2 });
    expect(root.style.getPropertyValue("--touch-toolbar-hide-preview-progress")).toBe("1");
    firePointer(hide, "pointerup", { pointerType: "touch", clientY: 40, pointerId: 2 });
    expect(onHide).toHaveBeenCalledTimes(1);
    expect(root.style.getPropertyValue("--touch-toolbar-hide-preview-progress")).toBe("");
    fireEvent.click(hide);
    expect(onHide).toHaveBeenCalledTimes(1);
    fireEvent.click(hide);
    expect(onHide).toHaveBeenCalledTimes(2);

    firePointer(hide, "pointerdown", { pointerType: "touch", clientY: 100, pointerId: 3 });
    firePointer(hide, "pointermove", { pointerType: "touch", clientY: 140, pointerId: 3 });
    expect(root.style.getPropertyValue("--touch-toolbar-hide-preview-progress")).toBe("0");
    firePointer(hide, "pointerup", { pointerType: "touch", clientY: 140, pointerId: 3 });
    expect(onHide).toHaveBeenCalledTimes(2);

    firePointer(hide, "pointerdown", { pointerType: "touch", clientY: 100, pointerId: 4 });
    firePointer(hide, "pointerup", { pointerType: "touch", clientY: 105, pointerId: 4 });
    expect(onHide).toHaveBeenCalledTimes(3);

    firePointer(hide, "pointerdown", { pointerType: "touch", clientY: 100, pointerId: 5 });
    firePointer(hide, "pointercancel", { pointerType: "touch", clientY: 100, pointerId: 5 });
    firePointer(hide, "pointerup", { pointerType: "touch", clientY: 0, pointerId: 5 });

    fireEvent.focus(root);
    fireEvent.mouseEnter(root);
    fireEvent.mouseLeave(root);
    fireEvent.blur(root);
    expect(onFocusCapture).toHaveBeenCalled();
    expect(onPointerOverToolbar.mock.calls).toEqual(expect.arrayContaining([[true], [false]]));
  });

  it("continues the close gesture when pointer capture is unavailable", () => {
    const onHide = jest.fn();
    render(<SlideshowToolbar {...makeProps({ onHide })} />);
    const hide = screen.getByRole("button", { name: "Hide controls" });
    Object.defineProperty(hide, "setPointerCapture", {
      configurable: true,
      value: () => {
        throw new Error("capture lost");
      },
    });

    firePointer(hide, "pointerdown", { pointerType: "touch", clientY: 100, pointerId: 6 });
    firePointer(hide, "pointerup", { pointerType: "touch", clientY: 20, pointerId: 6 });
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it("wires every playback, display, view, timing, and context action", () => {
    const callbacks = {
      onSelectMode: jest.fn(),
      onToggleTimeAware: jest.fn(),
      onToggleRemix: jest.fn(),
      onRemixNow: jest.fn(),
      onTogglePaused: jest.fn(),
      onPrevious: jest.fn(),
      onNext: jest.fn(),
      onToggleClock: jest.fn(),
      onToggleDetails: jest.fn(),
      onToggleMap: jest.fn(),
      onCycleAlignment: jest.fn(),
      onToggleCover: jest.fn(),
      onToggleFullscreen: jest.fn(),
      onSelectDelay: jest.fn(),
      onToggleLongTimings: jest.fn(),
      onToggleAlign: jest.fn(),
      onCopyLink: jest.fn(),
      onShare: jest.fn(),
    };
    render(
      <SlideshowToolbar
        {...makeProps({
          ...callbacks,
          slideshowMode: "similar",
          timeAware: true,
          remixEnabled: true,
          isPaused: true,
          canGoPrevious: true,
          showClock: true,
          showDetails: true,
          showMap: true,
          detailsAlignment: "center",
          showCover: true,
          alignCadence: true,
          filter: "japan",
          copiedPhotoLink: true,
          pausedRemainingMs: 3661000,
        })}
      />,
    );

    const playback = screen.getByRole("group", { name: "Playback mode" });
    for (const name of [
      /Shuffle/,
      /Recent/,
      /Similar/,
      /Time-of-day/,
      /^◫ Remix$/,
      /Remix now/,
      /Resume/,
      /Previous/,
      /Next/,
    ]) {
      fireEvent.click(within(playback).getByRole("button", { name }));
    }
    expect(callbacks.onSelectMode.mock.calls).toEqual([["random"], ["weighted"], ["similar"]]);
    expect(callbacks.onToggleTimeAware).toHaveBeenCalled();
    expect(callbacks.onToggleRemix).toHaveBeenCalled();
    expect(callbacks.onRemixNow).toHaveBeenCalled();
    expect(callbacks.onTogglePaused).toHaveBeenCalled();
    expect(callbacks.onPrevious).toHaveBeenCalled();
    expect(callbacks.onNext).toHaveBeenCalled();

    const display = screen.getByRole("group", { name: "Display controls" });
    within(display)
      .getAllByRole("button")
      .forEach((button) => fireEvent.click(button));
    expect(callbacks.onToggleClock).toHaveBeenCalled();
    expect(callbacks.onToggleDetails).toHaveBeenCalled();
    expect(callbacks.onToggleMap).toHaveBeenCalled();
    expect(callbacks.onCycleAlignment).toHaveBeenCalled();

    const view = screen.getByRole("group", { name: "View controls" });
    fireEvent.click(within(view).getByRole("button", { name: /Fill screen/ }));
    fireEvent.click(within(view).getByRole("button", { name: /Fullscreen/ }));
    expect(callbacks.onToggleCover).toHaveBeenCalled();
    expect(callbacks.onToggleFullscreen).toHaveBeenCalled();

    const timing = screen.getByRole("group", { name: "Timing controls" });
    fireEvent.click(within(timing).getByRole("button", { name: "10s" }));
    fireEvent.click(within(timing).getByRole("button", { name: /Show longer cadences/ }));
    fireEvent.click(within(timing).getByRole("button", { name: "Aligned" }));
    expect(callbacks.onSelectDelay).toHaveBeenCalledWith(10000);
    expect(callbacks.onToggleLongTimings).toHaveBeenCalled();
    expect(callbacks.onToggleAlign).toHaveBeenCalled();
    expect(screen.getByText("1h 01m")).toBeTruthy();

    const context = screen.getByRole("group", { name: "Current photo context" });
    expect(within(context).getByRole("link", { name: "japan" }).getAttribute("href")).toBe(
      "/album/japan",
    );
    fireEvent.click(within(context).getByRole("button", { name: "copied photo link" }));
    fireEvent.click(within(context).getByRole("button", { name: /Share/ }));
    expect(callbacks.onCopyLink).toHaveBeenCalled();
    expect(callbacks.onShare).toHaveBeenCalled();
  });

  it("renders unsupported and active view states plus all cadence labels", () => {
    const { rerender } = render(
      <SlideshowToolbar
        {...makeProps({
          isWakeLockSupported: false,
          isFullscreenSupported: false,
          showLongTimings: true,
          pausedRemainingMs: 61000,
        })}
      />,
    );
    expect(screen.getByText("Awake unavailable")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Fullscreen/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Hide longer cadences" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "3h" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "15m" })).toBeTruthy();
    expect(screen.getByText("1m 01s")).toBeTruthy();

    rerender(
      <SlideshowToolbar
        {...makeProps({
          isFullscreenActive: true,
          isWakeLockActive: true,
          timeDelay: 10800000,
          detailsAlignment: "right",
          slideshowMode: "weighted",
        })}
      />,
    );
    expect(screen.queryByRole("button", { name: /Fullscreen/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /longer cadences/i })).toBeNull();
    expect(screen.getByRole("button", { name: "3h" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Cycle details alignment" })).toHaveTextContent(
      "Right",
    );
  });

  it("offers the clip controls in the More settings disclosure and reports every change", () => {
    const onTogglePlayClips = jest.fn();
    const onToggleClipMuted = jest.fn();
    const onChangeClipVolume = jest.fn();
    const { rerender } = render(
      <SlideshowToolbar
        {...makeProps({
          playClips: true,
          clipMuted: false,
          clipVolume: 0.25,
          onTogglePlayClips,
          onToggleClipMuted,
          onChangeClipVolume,
        })}
      />,
    );

    const clips = screen.getByRole("group", { name: "Clips" });
    // The panel's rarely-used groups live behind the disclosure; the clip
    // controls belong with them.
    const more = screen.getByRole("button", { name: /more settings/i });
    const region = document.getElementById(more.getAttribute("aria-controls") ?? "");
    expect(region?.contains(clips)).toBe(true);

    const play = within(clips).getByRole("button", { name: "Play clips" });
    const mute = within(clips).getByRole("button", { name: "Mute" });
    expect(play.getAttribute("aria-pressed")).toBe("true");
    expect(play.getAttribute("title")).toMatch(/still frame/i);
    expect(mute.getAttribute("aria-pressed")).toBe("false");
    expect(mute.getAttribute("title")).toMatch(/with sound/i);

    const volume = within(clips).getByRole("slider", { name: "Clip volume" });
    expect((volume as HTMLInputElement).value).toBe("25");
    // The readout says the same thing as the slider.
    expect(within(clips).getByText("25%")).toBeTruthy();

    fireEvent.click(play);
    fireEvent.click(mute);
    fireEvent.change(volume, { target: { value: "80" } });
    expect(onTogglePlayClips).toHaveBeenCalledTimes(1);
    expect(onToggleClipMuted).toHaveBeenCalledTimes(1);
    expect(onChangeClipVolume).toHaveBeenCalledWith(0.8);

    const offSettings = { playClips: false, clipMuted: true, clipVolume: 0.8 };
    rerender(<SlideshowToolbar {...makeProps(offSettings)} />);
    const off = within(clips);
    expect(off.getByRole("button", { name: "Play clips" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(off.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "true");
    expect(off.getByRole("button", { name: "Mute" }).getAttribute("title")).toMatch(/silently/i);
    expect(off.getByRole("slider", { name: "Clip volume" })).toHaveValue("80");
    expect(off.getByText("80%")).toBeTruthy();
  });

  // Clips start muted, so a slider that only worked unmuted was a dead control
  // on every fresh kiosk. Turning it up is asking to hear the clip.
  it("lets the volume be set while muted, and unmutes when it is raised", () => {
    const onToggleClipMuted = jest.fn();
    const onChangeClipVolume = jest.fn();
    render(
      <SlideshowToolbar
        {...makeProps({ clipMuted: true, clipVolume: 0.5, onToggleClipMuted, onChangeClipVolume })}
      />,
    );
    const volume = within(screen.getByRole("group", { name: "Clips" })).getByRole("slider", {
      name: "Clip volume",
    });
    expect(volume).toBeEnabled();
    fireEvent.change(volume, { target: { value: "70" } });
    expect(onChangeClipVolume).toHaveBeenCalledWith(0.7);
    expect(onToggleClipMuted).toHaveBeenCalledTimes(1);
  });

  it("offers looping clips beside the mute and reports a change", () => {
    const onToggleClipLoop = jest.fn();
    const { rerender } = render(<SlideshowToolbar {...makeProps({ onToggleClipLoop })} />);
    const loop = within(screen.getByRole("group", { name: "Clips" })).getByRole("button", {
      name: "Loop",
    });
    expect(loop).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(loop);
    expect(onToggleClipLoop).toHaveBeenCalledTimes(1);

    rerender(<SlideshowToolbar {...makeProps({ clipLoop: true })} />);
    expect(
      within(screen.getByRole("group", { name: "Clips" })).getByRole("button", { name: "Loop" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("disables the volume only while clips are not playing", () => {
    const { rerender } = render(
      <SlideshowToolbar {...makeProps({ playClips: false, clipMuted: false })} />,
    );
    const slider = () =>
      within(screen.getByRole("group", { name: "Clips" })).getByRole("slider", {
        name: "Clip volume",
      });
    expect(slider()).toBeDisabled();

    rerender(<SlideshowToolbar {...makeProps({ playClips: true, clipMuted: true })} />);
    expect(slider()).toBeEnabled();
  });

  // With clips off there is nothing for Mute or Loop to act on.
  it("disables Mute and Loop while clips are not playing", () => {
    const { rerender } = render(<SlideshowToolbar {...makeProps({ playClips: false })} />);
    const clips = () => within(screen.getByRole("group", { name: "Clips" }));
    expect(clips().getByRole("button", { name: "Mute" })).toBeDisabled();
    expect(clips().getByRole("button", { name: "Loop" })).toBeDisabled();
    expect(clips().getByRole("button", { name: "Play clips" })).toBeEnabled();

    rerender(<SlideshowToolbar {...makeProps({ playClips: true })} />);
    expect(clips().getByRole("button", { name: "Mute" })).toBeEnabled();
    expect(clips().getByRole("button", { name: "Loop" })).toBeEnabled();
  });

  // iOS does not let a page set a media element's volume: the slider moved and
  // nothing changed.
  it("leaves out the volume slider where the browser ignores it, keeping Mute", () => {
    render(<SlideshowToolbar {...makeProps({ volumeAdjustable: false })} />);
    const clips = within(screen.getByRole("group", { name: "Clips" }));
    expect(clips.queryByRole("slider", { name: "Clip volume" })).toBeNull();
    expect(clips.getByRole("button", { name: "Mute" })).toBeInTheDocument();
  });

  it("names the link it copies after what is on the slide", () => {
    const { rerender } = render(<SlideshowToolbar {...makeProps()} />);
    expect(screen.getByRole("button", { name: "copy photo link" })).toBeInTheDocument();
    rerender(<SlideshowToolbar {...makeProps({ isClipSlide: true })} />);
    expect(screen.getByRole("button", { name: "copy clip link" })).toBeInTheDocument();
    rerender(<SlideshowToolbar {...makeProps({ isClipSlide: true, copiedPhotoLink: true })} />);
    expect(screen.getByRole("button", { name: "copied clip link" })).toBeInTheDocument();
  });

  it("opens diagnostics at the address it is given, which carries the way back", () => {
    const onNavigate = jest.fn();
    const href = "/slideshow/diagnostics?return=filter%3Djapan";
    render(<SlideshowToolbar {...makeProps({ onNavigate, diagnosticsHref: href })} />);
    const diagnostics = screen.getByRole("link", { name: /diagnostics/i });
    expect(diagnostics).toHaveAttribute("href", href);
    fireEvent.click(diagnostics);
    expect(onNavigate).toHaveBeenCalledWith(href);
  });

  it("reports keyboard focus entering and leaving the toolbar", () => {
    const onKeyboardFocusChange = jest.fn();
    const { container } = render(
      <>
        <SlideshowToolbar {...makeProps({ onKeyboardFocusChange })} />
        <button type="button">outside</button>
      </>,
    );
    const root = container.firstElementChild as HTMLElement;
    const mute = screen.getByRole("button", { name: "Mute" });
    const loop = screen.getByRole("button", { name: "Loop" });

    mute.focus();
    expect(onKeyboardFocusChange).toHaveBeenLastCalledWith(true);
    // Moving between two of its controls is not leaving.
    fireEvent.blur(mute, { relatedTarget: loop });
    expect(onKeyboardFocusChange).not.toHaveBeenCalledWith(false);
    fireEvent.blur(loop, { relatedTarget: screen.getByRole("button", { name: "outside" }) });
    expect(onKeyboardFocusChange).toHaveBeenLastCalledWith(false);
    expect(root).toBeTruthy();
  });

  it("submits a trimmed topic and shows a busy state while it encodes", () => {
    const onSubmitTopic = jest.fn();
    const { rerender } = render(<SlideshowToolbar {...makeProps({ onSubmitTopic })} />);

    const topicGroup = screen.getByRole("group", { name: "Topic" });
    const input = within(topicGroup).getByRole("textbox", { name: "Slideshow topic" });
    const seed = within(topicGroup).getByRole("button", { name: "Seed" });

    // Empty submit does nothing; the button is disabled with no draft.
    expect(seed).toBeDisabled();

    fireEvent.change(input, { target: { value: "  cat " } });
    fireEvent.click(within(topicGroup).getByRole("button", { name: "Seed" }));
    expect(onSubmitTopic).toHaveBeenCalledWith("cat");

    // While busy the field is disabled and the button reflects progress.
    rerender(<SlideshowToolbar {...makeProps({ onSubmitTopic, topicBusy: true })} />);
    expect(within(topicGroup).getByRole("textbox", { name: "Slideshow topic" })).toBeDisabled();
    expect(within(topicGroup).getByRole("button", { name: "Seeding…" })).toBeDisabled();
  });

  it("shows an active topic as a dismissible chip that restores the previous mode", () => {
    const onClearTopic = jest.fn();
    render(<SlideshowToolbar {...makeProps({ topic: "cat", onClearTopic })} />);

    const topicGroup = screen.getByRole("group", { name: "Topic" });
    expect(within(topicGroup).getByText("cat", { selector: "i" })).toBeTruthy();
    // The input is replaced by the chip while a topic is active.
    expect(within(topicGroup).queryByRole("textbox", { name: "Slideshow topic" })).toBeNull();

    fireEvent.click(within(topicGroup).getByRole("button", { name: "Clear topic" }));
    expect(onClearTopic).toHaveBeenCalledTimes(1);
  });

  it("returns focus to the reappearing topic input after the chip is dismissed", () => {
    const { rerender } = render(<SlideshowToolbar {...makeProps({ topic: "cat" })} />);

    fireEvent.click(screen.getByRole("button", { name: "Clear topic" }));
    // The parent clears the topic in response; the input comes back and should
    // take focus rather than dropping it to the document body.
    rerender(<SlideshowToolbar {...makeProps({ topic: null })} />);

    const input = screen.getByRole("textbox", { name: "Slideshow topic" });
    expect(document.activeElement).toBe(input);
  });

  it("reflects seed progress and an embeddings wait in the busy button label", () => {
    const { rerender } = render(
      <SlideshowToolbar {...makeProps({ topicBusy: true, topicBusyLabel: "Seeding… 42%" })} />,
    );
    expect(screen.getByRole("button", { name: "Seeding… 42%" })).toBeDisabled();

    rerender(
      <SlideshowToolbar
        {...makeProps({ topicBusy: true, topicBusyLabel: "Loading embeddings…" })}
      />,
    );
    expect(screen.getByRole("button", { name: "Loading embeddings…" })).toBeDisabled();
  });

  it("surfaces a topic error and keeps the input available for a retry", () => {
    render(
      <SlideshowToolbar {...makeProps({ topicError: "Topic search is unavailable right now." })} />,
    );

    const topicGroup = screen.getByRole("group", { name: "Topic" });
    const alert = within(topicGroup).getByRole("alert");
    expect(alert).toHaveTextContent("Topic search is unavailable right now.");
    // The error is wired to the input for assistive tech.
    const input = within(topicGroup).getByRole("textbox", { name: "Slideshow topic" });
    expect(input).not.toBeDisabled();
    expect(input.getAttribute("aria-describedby")).toBe(alert.id);
  });

  it("handles cancelled, repeated, completed, and unmounted image long-presses", () => {
    jest.useFakeTimers();
    const onInspectImage = jest.fn();
    const { unmount } = render(<SlideshowToolbar {...makeProps({ onInspectImage })} />);
    const inspect = screen.getByRole("button", {
      name: "Long-press to inspect the current image",
    });

    firePointer(inspect, "pointerdown", { pointerType: "mouse", button: 2 });
    jest.advanceTimersByTime(500);
    expect(onInspectImage).not.toHaveBeenCalled();

    firePointer(inspect, "pointerdown", { pointerType: "mouse", button: 0 });
    firePointer(inspect, "pointerup", { pointerType: "mouse", button: 0 });
    jest.advanceTimersByTime(500);
    expect(onInspectImage).not.toHaveBeenCalled();

    firePointer(inspect, "pointerdown", { pointerType: "touch", button: 0 });
    firePointer(inspect, "pointerdown", { pointerType: "touch", button: 0 });
    firePointer(inspect, "pointercancel", { pointerType: "touch", button: 0 });
    jest.advanceTimersByTime(500);
    expect(onInspectImage).not.toHaveBeenCalled();

    firePointer(inspect, "pointerdown", { pointerType: "touch", button: 0 });
    jest.advanceTimersByTime(500);
    expect(onInspectImage).toHaveBeenCalledTimes(1);
    firePointer(inspect, "pointerup", { pointerType: "touch", button: 0 });
    firePointer(inspect, "pointercancel", { pointerType: "touch", button: 0 });

    firePointer(inspect, "pointerdown", { pointerType: "touch", button: 0 });
    unmount();
    jest.runOnlyPendingTimers();
    expect(onInspectImage).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});

// The countdown shares a flex row with a button, so a string that changes length
// every second moves that button every second. Padding the smaller unit is half
// of what holds it still (the other half is a `ch` floor in the stylesheet).
describe("formatCountdown", () => {
  it("keeps one length while it counts down within a unit", () => {
    const withinMinute = [59, 45, 9, 5, 0].map((seconds) => formatCountdown(60 + seconds));
    expect(new Set(withinMinute.map((label) => label.length)).size).toBe(1);
    expect(withinMinute).toContain("1m 05s");

    const withinHour = [59, 9, 0].map((minutes) => formatCountdown(3600 + minutes * 60));
    expect(new Set(withinHour.map((label) => label.length)).size).toBe(1);
    expect(withinHour).toContain("1h 09m");
  });

  it("still says the plain seconds under a minute", () => {
    expect(formatCountdown(45)).toBe("45s");
    expect(formatCountdown(5)).toBe("5s");
  });
});
