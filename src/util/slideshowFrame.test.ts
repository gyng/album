/** @jest-environment jsdom */
import {
  finishStalledSlideshowReveal,
  pairLayerFades,
  scheduleSlideshowFrame,
  settleLayerOpacity,
} from "./slideshowFrame";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.restoreAllMocks());
afterEach(() => jest.useRealTimers());

it("continues a visible slideshow when the browser stops delivering animation frames", () => {
  jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  const reveal = jest.fn();
  scheduleSlideshowFrame(reveal);
  jest.advanceTimersByTime(100);
  expect(reveal).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(1000);
  expect(reveal).toHaveBeenCalledTimes(1);
});

it("does not run the fallback while hidden and can be cancelled", () => {
  jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  jest.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const reveal = jest.fn();
  const cancel = scheduleSlideshowFrame(reveal);
  jest.advanceTimersByTime(1000);
  expect(reveal).not.toHaveBeenCalled();
  cancel();
  jest.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  jest.advanceTimersByTime(1000);
  expect(reveal).not.toHaveBeenCalled();
});

it("runs only once when animation frames and the fallback both become available", () => {
  let frame!: FrameRequestCallback;
  jest.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frame = callback;
    return 1;
  });
  const reveal = jest.fn();
  scheduleSlideshowFrame(reveal);
  frame(16);
  jest.advanceTimersByTime(1000);
  expect(reveal).toHaveBeenCalledTimes(1);
});

it("finishes an unstarted opacity transition only after its full duration and grace period", () => {
  const finish = jest.fn();
  const element = {
    getAnimations: () => [
      {
        transitionProperty: "opacity",
        pending: true,
        currentTime: 0,
        effect: { getComputedTiming: () => ({ endTime: 300 }) },
        finish,
      },
    ],
  } as unknown as Element;
  finishStalledSlideshowReveal(element, 399);
  expect(finish).not.toHaveBeenCalled();
  finishStalledSlideshowReveal(element, 400);
  expect(finish).toHaveBeenCalledTimes(1);
});

it("leaves progressing transitions and other animations alone", () => {
  const finish = jest.fn();
  const element = {
    getAnimations: () => [
      { transitionProperty: "opacity", pending: false, currentTime: 10, finish },
      { transitionProperty: "transform", pending: true, currentTime: 0, finish },
    ],
  } as unknown as Element;
  finishStalledSlideshowReveal(element, 1000);
  expect(finish).not.toHaveBeenCalled();
});

it("computes every layer's opacity before a fade, and ends only overdue opacity fades", () => {
  const stack = document.createElement("div");
  const layers = [document.createElement("img"), document.createElement("img")];
  stack.append(...layers);
  const fade = { transitionProperty: "opacity", finish: jest.fn() };
  const slide = { transitionProperty: "transform", finish: jest.fn() };
  Object.assign(layers[0]!, { getAnimations: () => [fade, slide] });
  const computed = jest.spyOn(window, "getComputedStyle");

  settleLayerOpacity(layers[1]!);
  expect(computed.mock.calls.map(([element]) => element)).toEqual(layers);
  expect(fade.finish).not.toHaveBeenCalled();

  settleLayerOpacity(layers[1]!, { finishOverdue: true });
  expect(fade.finish).toHaveBeenCalledTimes(1);
  expect(slide.finish).not.toHaveBeenCalled();
});

it("starts both halves of a dissolve at the time the first one starts", async () => {
  const stack = document.createElement("div");
  const layers = [document.createElement("img"), document.createElement("img")];
  stack.append(...layers);
  const outgoing = {
    transitionProperty: "opacity",
    pending: false,
    startTime: 40,
    ready: Promise.resolve(),
  };
  const incoming = {
    transitionProperty: "opacity",
    pending: true,
    startTime: null,
    ready: new Promise(() => {}),
  };
  Object.assign(layers[0]!, { getAnimations: () => [outgoing] });
  Object.assign(layers[1]!, { getAnimations: () => [incoming] });
  pairLayerFades(layers[1]!);
  await outgoing.ready;
  expect(incoming.startTime).toBe(40);
});
