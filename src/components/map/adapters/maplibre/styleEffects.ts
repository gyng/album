import { FINISHES, type FinishName } from "./finishes";
import { createFinishLayer, FINISH_LAYER_ID } from "./finishLayer";
import { isStyleUsable } from "./internal";
import { createLightOver, createMotionCanvas } from "./motionCanvas";
import { MOVING_LIGHT } from "./movingLight";
import { startMotion } from "./styleMotion";
import { createTraffic } from "./traffic";
import type { MapRef } from "./types";

/**
 * What a style asks for beyond the map itself, on the layers it concerns:
 * `finish` names how the picture is worked over, and `traffic` marks the roads
 * that light runs along.
 */
type EffectMetadata = { finish?: string; traffic?: boolean };

const metadataOf = (map: MapRef, id: string): EffectMetadata =>
  (map.getLayer(id)?.metadata as EffectMetadata | undefined) ?? {};

/** The finish the loaded style asks for, if it is one of ours. */
export const finishOf = (map: MapRef): FinishName | null => {
  if (!isStyleUsable(map)) return null;
  for (const id of map.getLayersOrder()) {
    const { finish } = metadataOf(map, id);
    if (finish && finish in FINISHES) return finish as FinishName;
  }

  return null;
};

/** Finishes the style now loaded. The caller takes it off again when the style goes. */
export const createStyleEffects = (map: MapRef, name: FinishName): { remove: () => void } => {
  const order = map.getLayersOrder();
  const roads = order.filter((id) => metadataOf(map, id).traffic);
  let matrix: ArrayLike<number> | null = null;

  // Beneath the names, which have to stay readable, and so beneath the pins.
  map.addLayer(
    createFinishLayer(map, name, (projected) => {
      matrix = projected;
    }),
    order.find((id) => map.getLayer(id)?.type === "symbol"),
  );
  const removeFinish = () => {
    if (isStyleUsable(map) && map.getLayer(FINISH_LAYER_ID)) map.removeLayer(FINISH_LAYER_ID);
  };

  const light = MOVING_LIGHT[name];
  const scene = roads.length
    ? createTraffic(map, roads)
    : light
      ? createLightOver(map, light)
      : null;
  const canvas = scene && createMotionCanvas(map, scene);
  if (!scene || !canvas) return { remove: removeFinish };

  let moving = false;
  let atRest = false;
  let stale = true;
  const show = () => canvas.setShown(moving && (atRest || scene.followsMap));
  const motion = startMotion({
    draw: () => {
      // While the map moves, its own frames are what this has to keep step with.
      if (!map.isMoving()) canvas.draw({ matrix, time: motion.now() });
    },
    setMoving: (next) => {
      moving = next;
      show();
    },
    isBusy: () => map.isMoving() || !map.loaded(),
    request: (tick) => requestAnimationFrame(tick),
    cancel: (frame) => cancelAnimationFrame(frame),
    prefersStill: window.matchMedia("(prefers-reduced-motion: reduce)"),
  });

  const onRender = () => {
    if (moving && scene.followsMap && map.isMoving()) canvas.draw({ matrix, time: motion.now() });
  };
  const onMove = () => {
    if (!atRest && stale) return;
    atRest = false;
    stale = true;
    show();
  };
  const onIdle = () => {
    atRest = true;
    // Roads stay where they are until the map moves. A copy of the picture does
    // not: a filter takes pins off it, and the light would still find them.
    if (stale || !scene.followsMap) canvas.settle();
    if (stale) motion.retry();
    stale = false;
    show();
  };
  map.on("render", onRender);
  map.on("move", onMove);
  map.on("resize", onMove);
  map.on("idle", onIdle);
  // The style may have come to rest before this arrived.
  map.triggerRepaint();

  return {
    remove: () => {
      motion.stop();
      map.off("render", onRender);
      map.off("move", onMove);
      map.off("resize", onMove);
      map.off("idle", onIdle);
      canvas.remove();
      removeFinish();
    },
  };
};
