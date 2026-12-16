import { useMemo } from "react";
import { exifWallClockTimestamp } from "../util/exifTime";
import type { MapWorldEntry, TimeRange } from "../util/pageDataTypes";

// A thumb can travel across months without crossing a single capture.
// Keep the same predicate until the first or last included instant changes,
// so the map can reuse its markers, routes and tour during that travel.
export function useMapDateFilter(photos: MapWorldEntry[], range?: TimeRange | null) {
  const active = !!range;
  const times = useMemo(() => {
    if (!active) return null;
    const index = new Map<string, number>();
    for (const { date } of photos) {
      if (!date || index.has(date)) continue;
      const ms = exifWallClockTimestamp(date);
      if (ms !== null) index.set(date, ms);
    }
    return index;
  }, [photos, active]);

  const [first, last] = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    if (times && range) {
      for (const ms of times.values()) {
        if (ms >= range.fromMs && ms <= range.toMs) {
          min = Math.min(min, ms);
          max = Math.max(max, ms);
        }
      }
    }
    return [min, max] as const;
  }, [times, range]);

  return useMemo(() => {
    if (!times) return null;
    return ({ date }: Pick<MapWorldEntry, "date">) => {
      const ms = date && times.get(date);
      return typeof ms === "number" && ms >= first && ms <= last;
    };
  }, [first, last, times]);
}
