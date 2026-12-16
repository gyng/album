import {
  buildSlideSnapshot,
  slideKeyOf,
  pushLayer,
  revealLayers,
  waitingForFade,
  removeLayer,
  CrossfadeLayer,
  SlideSnapshot,
} from "./slideshowCrossfade";

const snap = (...srcs: string[]): SlideSnapshot => ({
  remix: srcs.length > 1,
  cells: srcs.map((src) => ({ path: src, src })),
});

describe("buildSlideSnapshot", () => {
  it("returns null when there are no usable cells", () => {
    expect(buildSlideSnapshot([])).toBeNull();
    expect(buildSlideSnapshot([null, undefined])).toBeNull();
    expect(buildSlideSnapshot([{ path: "a", src: "" }])).toBeNull();
  });

  it("captures a single (non-remix) slide", () => {
    expect(buildSlideSnapshot([{ path: "a", src: "a.jpg" }])).toEqual({
      remix: false,
      cells: [{ path: "a", src: "a.jpg" }],
    });
  });

  it("captures a remix slide, dropping cells with no src (unresolved companions)", () => {
    expect(
      buildSlideSnapshot([{ path: "seed", src: "seed.jpg" }, null, { path: "b", src: "b.jpg" }]),
    ).toEqual({
      remix: true,
      cells: [
        { path: "seed", src: "seed.jpg" },
        { path: "b", src: "b.jpg" },
      ],
    });
  });
});

describe("slideKeyOf", () => {
  it("is null without a snapshot and changes when cells change", () => {
    expect(slideKeyOf(null)).toBeNull();
    expect(slideKeyOf(snap("a.jpg"))).toBe("a.jpg");
    // single → grid (async companions) yields a different key, forcing a fade.
    expect(slideKeyOf(snap("a.jpg"))).not.toBe(slideKeyOf(snap("a.jpg", "b.jpg")));
  });

  it("changes when the same cell turns from a still into a clip", () => {
    const still: SlideSnapshot = {
      remix: false,
      cells: [{ path: "clip.mov", src: "poster.avif" }],
    };
    const clip: SlideSnapshot = {
      remix: false,
      cells: [{ path: "clip.mov", src: "poster.avif", mediaKind: "video" }],
    };
    // Toggling clip playback must push a fresh layer, not reuse the element
    // that is the wrong kind of thing.
    expect(slideKeyOf(clip)).not.toBe(slideKeyOf(still));
  });
});

describe("layer stack", () => {
  const keys = (layers: CrossfadeLayer[]) => layers.map((l) => l.key);

  it("reuses the visible layer when returning before the next photo loads", () => {
    const initial = revealLayers(pushLayer([], "a", snap("a.jpg")), "a");
    const returning = pushLayer(pushLayer(initial, "b", snap("b.jpg")), "a", snap("a.jpg"));
    // The unseen replacement has no transitionend to release it.
    expect(keys(returning)).toEqual(["a"]);
    expect(returning.at(-1)?.loaded).toBe(true);
  });

  it("reuses an outgoing layer when reversing an active cross-fade", () => {
    let layers = revealLayers(pushLayer([], "a", snap("a.jpg")), "a");
    layers = revealLayers(pushLayer(layers, "b", snap("b.jpg")), "b");
    layers = pushLayer(layers, "a", snap("a.jpg"));
    expect(keys(layers)).toEqual(["b", "a"]);
    expect(waitingForFade(layers)).toBe(false);
    expect(layers[1]!.mountOrder).toBeLessThan(layers[0]!.mountOrder!);
    expect(revealLayers(layers, "a").filter((layer) => layer.loaded)).toHaveLength(1);
  });

  it("pushes a new hidden top layer", () => {
    const after = pushLayer([], "a", snap("a.jpg"));
    expect(after).toEqual([{ key: "a", slide: snap("a.jpg"), loaded: false, mountOrder: 1 }]);
  });

  it("refreshes the snapshot when the top key is unchanged (companions resolving)", () => {
    const start: CrossfadeLayer[] = [
      { key: "backdrop", slide: snap("backdrop.jpg"), loaded: false },
      { key: "a", slide: snap("a.jpg"), loaded: true },
    ];
    const after = pushLayer(start, "a", snap("a.jpg", "b.jpg"));
    expect(after).toHaveLength(2);
    expect(after[0]!.slide.remix).toBe(false);
    expect(after[1]!.slide.remix).toBe(true);
    expect(after[1]!.loaded).toBe(true);
  });

  it("reveals one layer and fades out the rest (the cross-fade)", () => {
    const start: CrossfadeLayer[] = [
      { key: "a", slide: snap("a.jpg"), loaded: true },
      { key: "b", slide: snap("b.jpg"), loaded: false },
    ];
    const after = revealLayers(start, "b");
    expect(after.find((l) => l.key === "a")?.loaded).toBe(false);
    expect(after.find((l) => l.key === "b")?.loaded).toBe(true);
  });

  it("removes a faded-out layer on transitionend", () => {
    const start: CrossfadeLayer[] = [
      { key: "a", slide: snap("a.jpg"), loaded: false },
      { key: "b", slide: snap("b.jpg"), loaded: true },
    ];
    expect(keys(removeLayer(start, "a"))).toEqual(["b"]);
  });

  it("caps the stack to the last visible layer + the new top on rapid advances", () => {
    // a shown, then advance to b and c before either b reveals.
    let layers: CrossfadeLayer[] = [{ key: "a", slide: snap("a.jpg"), loaded: true }];
    layers = pushLayer(layers, "b", snap("b.jpg")); // [a(shown), b]
    layers = pushLayer(layers, "c", snap("c.jpg")); // never-shown b dropped
    expect(keys(layers)).toEqual(["a", "c"]);
    expect(layers.find((l) => l.key === "a")?.loaded).toBe(true);
  });

  it("keeps both sides of a live fade while a later slide loads", () => {
    let layers = revealLayers(pushLayer([], "a", snap("a.jpg")), "a");
    layers = revealLayers(pushLayer(layers, "b", snap("b.jpg")), "b");
    layers = pushLayer(layers, "c", snap("c.jpg"));
    expect(keys(layers)).toEqual(["a", "b", "c"]);
    expect(waitingForFade(layers)).toBe(true);
    expect(waitingForFade(removeLayer(layers, "a"))).toBe(false);
    layers = pushLayer(layers, "d", snap("d.jpg"));
    expect(keys(layers)).toEqual(["a", "b", "d"]);
    expect(revealLayers(layers, "c")).toBe(layers);
    expect(keys(removeLayer(layers, "a"))).toEqual(["b", "d"]);
  });

  it("keeps only the new top when no older layer was ever visible", () => {
    const layers: CrossfadeLayer[] = [
      { key: "a", slide: snap("a.jpg"), loaded: false },
      { key: "b", slide: snap("b.jpg"), loaded: false },
    ];

    expect(keys(pushLayer(layers, "c", snap("c.jpg")))).toEqual(["c"]);
  });
});
