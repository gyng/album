/**
 * @jest-environment jsdom
 */
import { holdScroll } from "./holdScroll";

describe("holdScroll", () => {
  let resized: () => void;
  let height: number;
  const scrollTo = jest.fn((_x: number, y: number) => {
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: Math.min(y, height - 800),
    });
  });

  beforeEach(() => {
    jest.useFakeTimers();
    scrollTo.mockClear();
    height = 1000;
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    Object.defineProperty(window, "scrollY", { configurable: true, value: 200 });
    window.ResizeObserver = class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {
        resized = () => {};
      }
    } as unknown as typeof ResizeObserver;
  });
  afterEach(() => jest.useRealTimers());

  it("returns to the place once the page is tall enough to hold it", () => {
    holdScroll(1500);
    resized();
    expect(window.scrollY).toBe(200);
    height = 5000;
    resized();
    expect(window.scrollY).toBe(1500);
  });

  it("undoes the move that growth above the reader makes", () => {
    height = 5000;
    holdScroll(1500);
    Object.defineProperty(window, "scrollY", { configurable: true, value: 4000 });
    resized();
    expect(window.scrollY).toBe(1500);
  });

  it.each(["wheel", "touchstart", "pointerdown", "keydown"])("lets go on %s", (type) => {
    holdScroll(1500);
    window.dispatchEvent(new Event(type));
    scrollTo.mockClear();
    height = 5000;
    resized();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("leaves a scroll alone while the page is not growing", () => {
    height = 5000;
    holdScroll(1500);
    scrollTo.mockClear();
    Object.defineProperty(window, "scrollY", { configurable: true, value: 2500 });
    window.dispatchEvent(new Event("scroll"));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("lets go in the end", () => {
    holdScroll(1500);
    jest.advanceTimersByTime(5000);
    scrollTo.mockClear();
    height = 5000;
    resized();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
