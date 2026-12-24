/** Movement on a map is a flourish: thirty pictures a second is all it is worth. */
const FRAME_MS = 1000 / 30;
/** A device that cannot hold half that is spared it. */
const SLOW_FRAME_MS = 66;
const FRAMES_JUDGED = 60;

/** A slow minute is not a slow device, but a third one is. */
const ATTEMPTS = 3;

export type Motion = {
  now: () => number;
  /** Starts again after giving up, a few times over. */
  retry: () => void;
  stop: () => void;
};

type Host = {
  draw: () => void;
  /** Called when the moving starts, and when it is given up. */
  setMoving: (moving: boolean) => void;
  /** A map being moved or loaded has its own reasons to be slow. */
  isBusy: () => boolean;
  request: (tick: (at: number) => void) => number;
  cancel: (frame: number) => void;
  prefersStill: Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener">;
};

/**
 * Keeps a style moving, and knows when not to.
 *
 * A reader who asks for less motion gets the map without it, and so does a
 * device too slow for it. A hidden page is given no frames, so it stops there by
 * itself.
 */
export const startMotion = (host: Host): Motion => {
  const { draw, setMoving, isBusy, request, cancel, prefersStill } = host;
  let frame = 0;
  let last: number | null = null;
  let clock = 0;
  let average = FRAME_MS;
  let judged = 0;
  let failures = 0;
  let gaveUp = false;

  const tick = (at: number) => {
    const passed = last === null ? FRAME_MS : at - last;
    if (passed < FRAME_MS - 4) {
      frame = request(tick);
      return;
    }
    last = at;
    // Coming back to the page is not one very slow frame.
    clock += Math.min(passed, 100) / 1000;
    if (isBusy() || passed > 1000) {
      judged = 0;
      average = FRAME_MS;
    } else {
      judged += 1;
      average += (passed - average) * 0.05;
    }
    if (judged > FRAMES_JUDGED && average > SLOW_FRAME_MS) {
      failures += 1;
      gaveUp = true;
      setMoving(false);
      return;
    }
    draw();
    frame = request(tick);
  };
  const settle = () => {
    cancel(frame);
    last = null;
    judged = 0;
    average = FRAME_MS;
    gaveUp = false;
    setMoving(!prefersStill.matches);
    if (!prefersStill.matches) frame = request(tick);
  };

  prefersStill.addEventListener("change", settle);
  settle();

  return {
    now: () => clock,
    retry: () => {
      if (gaveUp && failures < ATTEMPTS) settle();
    },
    stop: () => {
      cancel(frame);
      prefersStill.removeEventListener("change", settle);
    },
  };
};
