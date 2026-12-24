import { startMotion } from "./styleMotion";

const harness = ({ still = false } = {}) => {
  let tick: ((at: number) => void) | null = null;
  let changed = () => {};
  const prefersStill = {
    matches: still,
    addEventListener: ((_: string, listener: () => void) => {
      changed = listener;
    }) as MediaQueryList["addEventListener"],
    removeEventListener: jest.fn() as MediaQueryList["removeEventListener"],
  };
  const host = {
    draw: jest.fn(),
    setMoving: jest.fn(),
    isBusy: jest.fn(() => false),
    request: (next: (at: number) => void) => {
      tick = next;
      return 1;
    },
    cancel: () => {
      tick = null;
    },
    prefersStill,
  };
  let at = 0;
  const motion = startMotion(host);

  return {
    host,
    motion,
    run: (frames: number, every: number) => {
      for (let index = 0; index < frames; index += 1) {
        at += every;
        const next = tick;
        tick = null;
        next?.(at);
      }
    },
    isRunning: () => tick !== null,
    prefer: (matches: boolean) => {
      prefersStill.matches = matches;
      changed();
    },
  };
};

describe("startMotion", () => {
  it("draws at most thirty pictures a second however fast the screen is", () => {
    const { host, run } = harness();
    run(120, 1000 / 120);

    expect(host.draw.mock.calls.length).toBeLessThanOrEqual(31);
    expect(host.draw.mock.calls.length).toBeGreaterThan(20);
  });

  it("is still for a reader who asks for less motion, and follows a change of mind", () => {
    const { host, isRunning, prefer } = harness({ still: true });
    expect(isRunning()).toBe(false);
    expect(host.setMoving).toHaveBeenLastCalledWith(false);

    prefer(false);
    expect(isRunning()).toBe(true);
    prefer(true);
    expect(isRunning()).toBe(false);
  });

  it("gives up on a device too slow for it, and tries again when asked", () => {
    const { host, motion, run, isRunning } = harness();
    run(200, 120);
    expect(isRunning()).toBe(false);
    expect(host.setMoving).toHaveBeenLastCalledWith(false);

    motion.retry();
    expect(isRunning()).toBe(true);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      run(200, 120);
      motion.retry();
    }
    expect(isRunning()).toBe(false);
  });

  it("does not hold a busy map against the device", () => {
    const { host, run, isRunning } = harness();
    host.isBusy.mockReturnValue(true);
    run(200, 120);

    expect(isRunning()).toBe(true);
  });

  it("does not leap ahead after the page has been hidden", () => {
    const { motion, run } = harness();
    run(2, 40);
    const before = motion.now();
    run(1, 60_000);

    expect(motion.now() - before).toBeLessThanOrEqual(0.1);
  });
});
