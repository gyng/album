/** @jest-environment jsdom */
import { watchSlideMedia } from "./watchSlideMedia";

function makeImage(src: string, ready = false) {
  const image = document.createElement("img");
  image.src = src;
  Object.defineProperties(image, {
    complete: { value: ready },
    naturalWidth: { value: ready ? 800 : 0 },
  });
  image.decode = jest.fn().mockResolvedValue(undefined);
  return image;
}

it("decodes a cached image only once even if load also arrives", async () => {
  const image = makeImage("seed", true);
  const decode = jest.fn().mockResolvedValue(undefined);
  image.decode = decode;
  const present = jest.fn();
  watchSlideMedia(image, present, jest.fn());
  image.dispatchEvent(new Event("load"));
  await Promise.resolve();
  expect(decode).toHaveBeenCalledTimes(1);
  expect(present).toHaveBeenCalledWith(["seed"]);
});

it("waits for the whole grid and preserves source order across out-of-order loads", async () => {
  const grid = document.createElement("div");
  const seed = makeImage("seed");
  const last = makeImage("last", true);
  const broken = makeImage("broken");
  grid.append(seed, broken, last);
  const present = jest.fn();
  const failure = jest.fn();
  watchSlideMedia(grid, present, failure);
  broken.dispatchEvent(new Event("error"));
  await Promise.resolve();
  expect(present).not.toHaveBeenCalled();
  seed.dispatchEvent(new Event("load"));
  await Promise.resolve();
  expect(present).toHaveBeenCalledWith(["seed", "last"]);
  expect(failure).not.toHaveBeenCalled();
});

it("never publishes a grid whose seed failed", async () => {
  const grid = document.createElement("div");
  const seed = makeImage("seed");
  grid.append(seed, makeImage("other", true));
  const present = jest.fn();
  const failure = jest.fn();
  watchSlideMedia(grid, present, failure);
  seed.dispatchEvent(new Event("error"));
  await Promise.resolve();
  expect(failure).toHaveBeenCalledTimes(1);
  expect(present).not.toHaveBeenCalled();
});

it("ignores late decode failures and load events after navigation", async () => {
  const image = makeImage("old", true);
  image.decode = jest.fn().mockRejectedValue(new Error("cancelled"));
  const present = jest.fn();
  const failure = jest.fn();
  const cancel = watchSlideMedia(image, present, failure);
  cancel();
  image.dispatchEvent(new Event("error"));
  await Promise.resolve();
  expect(failure).not.toHaveBeenCalled();
  expect(present).not.toHaveBeenCalled();
});

it("waits for the clip's own first frame and reports its poster once", () => {
  const video = document.createElement("video");
  video.poster = "poster";
  const present = jest.fn();
  watchSlideMedia(video, present, jest.fn());
  video.dispatchEvent(new Event("loadeddata"));
  expect(present).not.toHaveBeenCalled();
  Object.defineProperty(video, "readyState", { value: 2 });
  video.dispatchEvent(new Event("canplay"));
  video.dispatchEvent(new Event("loadeddata"));
  expect(present).toHaveBeenCalledTimes(1);
  expect(present).toHaveBeenCalledWith(["poster"]);
});
