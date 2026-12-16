/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { useDisplayTime } from "./useDisplayTime";

describe("slideshow display clocks", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 0, 2, 12, 13, 59, 750) });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("shares one timer across copies and rolls over at the minute boundary", () => {
    const a = renderHook(() => useDisplayTime("minute"));
    const b = renderHook(() => useDisplayTime("minute"));
    const before = a.result.current!;
    expect(jest.getTimerCount()).toBe(1);
    act(() => {
      jest.advanceTimersByTime(249);
    });
    expect(a.result.current).toBe(before);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(a.result.current).toBe(before + 60000);
    expect(b.result.current).toBe(a.result.current);
    a.unmount();
    expect(jest.getTimerCount()).toBe(1);
    b.unmount();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("suspends while hidden and catches up immediately on return", () => {
    const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(false);
    const { result, rerender } = renderHook(
      (active: boolean) => useDisplayTime(active ? "second" : null),
      { initialProps: true },
    );
    const before = result.current!;
    hidden.mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      jest.advanceTimersByTime(7000);
    });
    expect(jest.getTimerCount()).toBe(0);
    expect(result.current).toBe(before);
    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(before + 7000);
    rerender(false);
    expect(jest.getTimerCount()).toBe(0);
  });
});
