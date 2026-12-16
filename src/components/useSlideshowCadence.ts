import React, { useCallback, useEffect } from "react";
import { getNextAlignedSlideshowChange } from "../util/slideshowTiming";

export type UseSlideshowCadence = {
  nextAdvanceAt: number | null;
  pausedRemainingMs: number | null;
  isPaused: boolean;
  togglePaused: () => void;
  // Explicit form for gesture-driven pausing (hold-to-pause), where a toggle
  // could race the toolbar button and end up inverted.
  setPaused: (paused: boolean) => void;
  // Reschedule the next change to now + delay (honouring the alignment toggle).
  // Called on every new slide (forward advance + history navigation).
  scheduleNextChange: () => void;
  // Snap the next change to the cadence boundary right now (the Align button,
  // and the auto-align on first photo load).
  alignNextChangeToCadence: () => void;
};

// Only scheduling, pausing or resuming changes the cadence state. Display
// clocks subscribe independently, so ticks never render the slideshow.
type Schedule = { deadline: number | null } | { remaining: number };

export const useSlideshowCadence = (input: {
  timeDelay: number;
  alignCadence: boolean;
  hasCurrentPhoto: boolean;
  onAdvance: () => void;
}): UseSlideshowCadence => {
  const { timeDelay, alignCadence, hasCurrentPhoto, onAdvance } = input;

  const [schedule, setSchedule] = React.useState<Schedule>({ deadline: null });
  const isPaused = "remaining" in schedule;
  const nextAdvanceAt = hasCurrentPhoto && !isPaused ? schedule.deadline : null;

  const scheduleChange = useCallback(
    (align: boolean) => {
      const now = Date.now();
      const deadline = align
        ? getNextAlignedSlideshowChange({ now: new Date(now), delayMs: timeDelay }).getTime()
        : now + timeDelay;
      setSchedule((current) =>
        "remaining" in current ? { remaining: Math.max(0, deadline - now) } : { deadline },
      );
    },
    [timeDelay],
  );
  const scheduleNextChange = useCallback(
    () => scheduleChange(alignCadence),
    [scheduleChange, alignCadence],
  );
  const alignNextChangeToCadence = useCallback(() => scheduleChange(true), [scheduleChange]);

  const changePause = useCallback((paused?: boolean) => {
    const now = Date.now();
    setSchedule((current) => {
      if ("remaining" in current)
        return paused === true ? current : { deadline: now + current.remaining };
      return paused === false
        ? current
        : { remaining: Math.max(0, (current.deadline ?? now) - now) };
    });
  }, []);
  const togglePaused = useCallback(() => changePause(), [changePause]);

  // Schedule the first slide's cadence on photo load. Honours the alignCadence
  // toggle: snap to the wall-clock boundary
  // when on, otherwise schedule the raw delay from now. Aligning unconditionally
  // made the first slide end at the next boundary even with alignment off (e.g.
  // opening at 10:29:58 with a 15-minute delay gave a 2-second first slide).
  const hasAutoAlignedRef = React.useRef(false);
  useEffect(() => {
    if (!hasCurrentPhoto || hasAutoAlignedRef.current) {
      return;
    }
    hasAutoAlignedRef.current = true;
    // oxlint-disable-next-line react/set-state-in-effect -- start timing when the first photograph arrives
    scheduleNextChange();
  }, [hasCurrentPhoto, scheduleNextChange]);

  useEffect(() => {
    if (nextAdvanceAt === null) return;
    const id = window.setTimeout(onAdvance, Math.max(0, nextAdvanceAt - Date.now()));
    return () => window.clearTimeout(id);
  }, [nextAdvanceAt, onAdvance]);

  return {
    nextAdvanceAt,
    pausedRemainingMs: isPaused ? schedule.remaining : null,
    isPaused,
    togglePaused,
    setPaused: changePause,
    scheduleNextChange,
    alignNextChangeToCadence,
  };
};
