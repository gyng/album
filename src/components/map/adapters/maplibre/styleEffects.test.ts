/**
 * @jest-environment jsdom
 */
import type { MapRef } from "./types";

const settle = jest.fn();
let followsMap = false;

jest.mock("./finishLayer", () => ({
  FINISH_LAYER_ID: "style-finish",
  createFinishLayer: () => ({ id: "style-finish" }),
}));
jest.mock("./internal", () => ({ isStyleUsable: () => true }));
jest.mock("./traffic", () => ({ createTraffic: () => ({ followsMap }) }));
jest.mock("./motionCanvas", () => ({
  createLightOver: () => ({ followsMap }),
  createMotionCanvas: () => ({ settle, draw: jest.fn(), setShown: jest.fn(), remove: jest.fn() }),
}));

import { createStyleEffects } from "./styleEffects";

const mapAtRest = (traffic: boolean) => {
  const listeners: Record<string, () => void> = {};
  const map = {
    getLayersOrder: () => ["roads"],
    getLayer: () => ({ type: "line", metadata: traffic ? { traffic: true } : {} }),
    addLayer: jest.fn(),
    removeLayer: jest.fn(),
    on: (name: string, listener: () => void) => {
      listeners[name] = listener;
    },
    off: jest.fn(),
    isMoving: () => false,
    loaded: () => true,
    triggerRepaint: jest.fn(),
  };

  return { map: map as unknown as MapRef, fire: (name: string) => listeners[name]?.() };
};

describe("createStyleEffects", () => {
  beforeEach(() => {
    settle.mockClear();
    window.matchMedia = jest.fn(() => ({
      matches: true,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  it("takes a fresh copy of the picture whenever the map redraws, so no pin outlives a filter", () => {
    followsMap = false;
    const { map, fire } = mapAtRest(false);
    createStyleEffects(map, "crt");
    fire("idle");
    fire("idle");

    expect(settle).toHaveBeenCalledTimes(2);
  });

  it("traces the roads again only once the map has moved", () => {
    followsMap = true;
    const { map, fire } = mapAtRest(true);
    createStyleEffects(map, "neon");
    fire("idle");
    fire("idle");
    expect(settle).toHaveBeenCalledTimes(1);

    fire("move");
    fire("idle");
    expect(settle).toHaveBeenCalledTimes(2);
  });
});
