/** @jest-environment jsdom */
import { renderHook } from "@testing-library/react";
import type { MapWorldEntry, TimeRange } from "../util/pageDataTypes";
import { useMapDateFilter } from "./useMapDateFilter";

const photos: MapWorldEntry[] = [
  "2024-01-02T03:04:05",
  "2024-01-03T03:04:05",
  "2024-01-04T03:04:05",
  null,
  "bad",
].map((date, index) => ({
  date,
  album: "trip",
  href: String(index),
  decLat: 1,
  decLng: 2,
  src: { src: "/a.jpg", width: 100, height: 100 },
}));

it("keeps the same filter between captures and includes both wall-clock boundaries", () => {
  const fromMs = Date.UTC(2024, 0, 2, 3, 4, 5);
  const toMs = Date.UTC(2024, 0, 3, 3, 4, 5);
  const { result, rerender } = renderHook(
    (range: TimeRange | null) => useMapDateFilter(photos, range),
    { initialProps: { fromMs, toMs } as TimeRange | null },
  );
  const initial = result.current!;
  expect(photos.filter(initial)).toEqual(photos.slice(0, 2));
  rerender({ fromMs: fromMs - 1, toMs: toMs + 1 });
  expect(result.current).toBe(initial);
  rerender({ fromMs: fromMs + 1, toMs });
  expect(photos.filter(result.current!)).toEqual([photos[1]]);
  rerender({ fromMs: fromMs + 1, toMs: toMs - 1 });
  expect(photos.filter(result.current!)).toEqual([]);
  rerender(null);
  expect(result.current).toBeNull();
});
