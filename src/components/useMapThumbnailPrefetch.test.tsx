/**
 * @jest-environment jsdom
 */

import { renderHook } from "@testing-library/react";
import type { MapWorldEntry } from "../util/pageDataTypes";
import { useMapThumbnailPrefetch } from "./useMapThumbnailPrefetch";

const photo = (src: string): Pick<MapWorldEntry, "src"> => ({
  src: { src, width: 10, height: 10 },
});

let requested: string[] = [];
let images: EventTarget[] = [];
const realImage = window.Image;

beforeEach(() => {
  requested = [];
  images = [];
  class RecordingImage extends EventTarget {
    decoding = "";
    fetchPriority = "";

    set src(value: string) {
      images.push(this);
      requested.push(value);
    }
  }
  Object.defineProperty(window, "Image", { configurable: true, value: RecordingImage });
});

afterEach(() => {
  Object.defineProperty(window, "Image", { configurable: true, value: realImage });
});

it("fetches nothing until the map is near the reveal zoom", () => {
  renderHook(() => {
    useMapThumbnailPrefetch([photo("/a.jpg")], false);
  });
  expect(requested).toEqual([]);
});

it("fetches each photo once, so a pan does not re-request what is already warm", () => {
  const first = [photo("/a.jpg"), photo("/b.jpg")];
  const { rerender } = renderHook(
    ({ photos }) => {
      useMapThumbnailPrefetch(photos, true);
    },
    { initialProps: { photos: first } },
  );
  expect(requested).toEqual(["/a.jpg", "/b.jpg"]);

  // Panning hands over an overlapping set: only what is new should go out.
  rerender({ photos: [photo("/b.jpg"), photo("/c.jpg")] });
  expect(requested).toEqual(["/a.jpg", "/b.jpg", "/c.jpg"]);
});

it("caps a dense viewport so warming cannot flood the tile requests", () => {
  const photos = Array.from({ length: 5 }, (_, index) => photo(`/photo-${index}.jpg`));
  renderHook(() => {
    useMapThumbnailPrefetch(photos, true, 2);
  });
  expect(requested).toEqual(["/photo-0.jpg", "/photo-1.jpg"]);
});

it("does not spend another viewport budget on a tiny pan", () => {
  const first = [photo("a"), photo("b"), photo("c")];
  const { rerender } = renderHook((rows) => useMapThumbnailPrefetch(rows, true, 2), {
    initialProps: first,
  });
  rerender([...first, photo("d")]);
  expect(requested).toEqual(["a", "b"]);
  rerender(first.slice(1));
  expect(requested).toEqual(["a", "b", "c"]);
});

it("gives free slots to the latest viewport and stops queuing after reveal", () => {
  const initial = Array.from({ length: 60 }, (_, i) => photo(String(i)));
  const { rerender } = renderHook(({ rows, enabled }) => useMapThumbnailPrefetch(rows, enabled), {
    initialProps: { rows: initial, enabled: true },
  });
  expect(images).toHaveLength(8);
  const rows = [photo("new"), photo("next")];
  rerender({ rows, enabled: true });
  expect(images).toHaveLength(8);
  images[0]!.dispatchEvent(new Event("load"));
  expect(requested.at(-1)).toBe("new");
  rerender({ rows, enabled: false });
  images[1]!.dispatchEvent(new Event("error"));
  expect(images).toHaveLength(9);
});

it("allows a later pass to retry a failed download", () => {
  const { rerender } = renderHook(() => useMapThumbnailPrefetch([photo("a")], true));
  images[0]!.dispatchEvent(new Event("error"));
  rerender();
  expect(requested).toEqual(["a", "a"]);
});

it("warms the same square asset as the pin", () => {
  renderHook(() => {
    useMapThumbnailPrefetch(
      [photo("/data/albums/trip/.resized_images/my%20photo.jpg%40800.avif")],
      true,
    );
  });
  expect(requested).toEqual(["/data/map-thumbnails/trip/my%20photo.jpg.webp"]);
});
