import { useSyncExternalStore } from "react";

// Both copies of the overlay and the toolbar share at most one timer per
// resolution. Only the labels subscribe. Never wake a hidden document.
function createClock(period: number) {
  const listeners = new Set<() => void>();
  let timer: number | undefined;
  const snapshot = () => Math.floor(Date.now() / period) * period;
  const refresh = () => {
    window.clearTimeout(timer);
    if (document.hidden) return;
    timer = window.setTimeout(refresh, period - (Date.now() % period));
    listeners.forEach((listener) => listener());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (listeners.size === 1) {
      document.addEventListener("visibilitychange", refresh);
      refresh();
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        window.clearTimeout(timer);
        document.removeEventListener("visibilitychange", refresh);
      }
    };
  };
  return { subscribe, snapshot };
}

const second = createClock(1000);
const minute = createClock(60000);
const noTime = () => null;
const stopped = { subscribe: () => () => {}, snapshot: noTime };

export function useDisplayTime(resolution: "second" | "minute" | null) {
  const clock = resolution === "second" ? second : resolution === "minute" ? minute : stopped;
  return useSyncExternalStore<number | null>(clock.subscribe, clock.snapshot, noTime);
}
