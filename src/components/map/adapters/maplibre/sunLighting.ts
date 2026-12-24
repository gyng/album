import { pointBeneathSun, sunPositionAt } from "../../../../util/sunPosition";
import { createBuildingShadows, SHADOW_LAYER_ID, SHADOW_ZOOM } from "./buildingShadows";
import { createDaylightBands, DAYLIGHT_LAYER_ID } from "./daylightLayer";
import { isStyleUsable } from "./internal";
import { altitudeForZoom, type SunTones, toneAt } from "./sunTones";
import type { MapRef } from "./types";

/**
 * What a style says about its own lighting, on the layers it concerns:
 * `sun` holds the tones a layer moves between, `sunCasts` marks the buildings
 * that throw a shadow, which is drawn beneath them, and `sunBands` the first
 * layer to stay above the bands of daylight.
 */
type LitMetadata = { sun?: SunTones; sunCasts?: boolean; sunBands?: boolean };

/** Finer than this and neither a colour nor a shadow visibly changes. */
const ALTITUDE_STEP = 0.25;

export type SunLighting = { setInstant: (instant: number) => void; remove: () => void };

export const createSunLighting = (map: MapRef, initial: number): SunLighting => {
  let instant = initial;
  let applied = "";
  let untraced = true;
  const shadows = createBuildingShadows(map);
  const bands = createDaylightBands(map);

  const setPaint = map.setPaintProperty.bind(map) as unknown as (
    layer: string,
    property: string,
    value: unknown,
  ) => void;
  const metadataOf = (id: string): LitMetadata =>
    (map.getLayer(id)?.metadata as LitMetadata | undefined) ?? {};

  const apply = () => {
    if (!isStyleUsable(map)) return;

    // Loading a style takes the shadows with it, so their absence is what says
    // that everything else has to be set again too.
    if (!map.getLayer(SHADOW_LAYER_ID)) {
      const buildings = map.getLayersOrder().find((id) => metadataOf(id).sunCasts);
      if (!buildings) return;
      map.addLayer(shadows.layer, buildings);
      const above = map.getLayersOrder().find((id) => metadataOf(id).sunBands);
      if (!map.getLayer(DAYLIGHT_LAYER_ID)) map.addLayer(bands.layer, above);
      applied = "";
      untraced = true;
    }

    const sun = sunPositionAt(instant, map.getCenter());
    shadows.setSun(sun);
    bands.setSun(pointBeneathSun(instant));

    const altitude =
      Math.round(altitudeForZoom(sun.altitude, map.getZoom()) / ALTITUDE_STEP) * ALTITUDE_STEP;
    const azimuth = Math.round(sun.azimuth);
    const next = `${altitude}/${azimuth}`;
    if (next === applied) return;
    applied = next;

    for (const id of map.getLayersOrder()) {
      const { sun: tones } = metadataOf(id);
      if (!tones) continue;
      for (const [property, tone] of Object.entries(tones)) {
        setPaint(id, property, toneAt(altitude, tone));
      }
      if (map.getLayer(id)?.type === "hillshade") {
        setPaint(id, "hillshade-illumination-direction", azimuth % 360);
        setPaint(id, "hillshade-illumination-altitude", Math.max(3, Math.min(90, altitude)));
      }
    }
  };

  const trace = () => {
    if (!untraced || map.getZoom() < SHADOW_ZOOM || !map.getLayer(SHADOW_LAYER_ID)) return;
    const buildings = map.getLayersOrder().find((id) => metadataOf(id).sunCasts);
    const layer = buildings ? map.getLayer(buildings) : undefined;
    if (!layer?.sourceLayer) return;
    untraced = false;
    shadows.trace(layer.source, layer.sourceLayer);
  };
  const moved = () => {
    untraced = true;
  };

  map.on("styledata", apply);
  map.on("move", apply);
  map.on("moveend", moved);
  map.on("idle", trace);
  apply();

  return {
    setInstant: (next) => {
      instant = next;
      apply();
    },
    remove: () => {
      map.off("styledata", apply);
      map.off("move", apply);
      map.off("moveend", moved);
      map.off("idle", trace);
      shadows.dispose();
      for (const id of [SHADOW_LAYER_ID, DAYLIGHT_LAYER_ID]) {
        if (isStyleUsable(map) && map.getLayer(id)) map.removeLayer(id);
      }
    },
  };
};
