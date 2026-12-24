import React from "react";
import { useAttachedMap } from "./context";
import type { SunLighting } from "./sunLighting";

/**
 * Lights a style that was drawn to be lit, and does nothing to any other.
 *
 * The lighting is fetched when it is first wanted: it carries a triangulator
 * and shaders that no other map has a use for.
 */
export const SunLight = ({ instant }: { instant: number }): null => {
  const map = useAttachedMap();
  const lighting = React.useRef<SunLighting | null>(null);
  const latest = React.useRef(instant);

  React.useEffect(() => {
    latest.current = instant;
    lighting.current?.setInstant(instant);
  }, [instant]);

  React.useEffect(() => {
    if (!map) return;
    let unmounted = false;
    import("./sunLighting").then(
      ({ createSunLighting }) => {
        if (!unmounted) lighting.current = createSunLighting(map, latest.current);
      },
      (error: unknown) => console.error("The map's sunlight failed to load", error),
    );

    return () => {
      unmounted = true;
      lighting.current?.remove();
      lighting.current = null;
    };
  }, [map]);

  return null;
};
