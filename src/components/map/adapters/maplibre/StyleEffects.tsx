import React from "react";
import { useAttachedMap } from "./context";
import { isStyleUsable } from "./internal";

/** Names the finish the loaded style asks for, without fetching any of them. */
const asksForFinish = (map: NonNullable<ReturnType<typeof useAttachedMap>>): string | null => {
  if (!isStyleUsable(map)) return null;
  for (const id of map.getLayersOrder()) {
    const metadata = map.getLayer(id)?.metadata as { finish?: string } | undefined;
    if (metadata?.finish) return metadata.finish;
  }

  return null;
};

/**
 * Finishes a style that was drawn to be finished, and does nothing to any other.
 *
 * The shaders are fetched when a style first wants them; until then, and on a
 * device that cannot run them, the style is a plain map.
 */
export const StyleEffects = (): null => {
  const map = useAttachedMap();

  React.useEffect(() => {
    if (!map) return;
    let unmounted = false;
    let wanted: string | null = null;
    let effects: { remove: () => void } | null = null;

    const drop = () => {
      const current = effects;
      effects = null;
      current?.remove();
    };
    const apply = () => {
      if (!isStyleUsable(map)) return;
      const finish = asksForFinish(map);
      // Loading a style takes the layers with it, so theirs have to be put back
      // even where the next one asks for the same.
      if (finish === wanted && (!finish || !effects || map.getLayer("style-finish"))) return;
      drop();
      wanted = finish;
      if (!finish) return;
      import("./styleEffects").then(
        ({ createStyleEffects, finishOf }) => {
          const name = finishOf(map);
          if (unmounted || effects || !name || name !== wanted) return;
          effects = createStyleEffects(map, name);
        },
        (error: unknown) => console.error("The map's finish failed to load", error),
      );
    };

    map.on("styledata", apply);
    apply();

    return () => {
      unmounted = true;
      map.off("styledata", apply);
      drop();
    };
  }, [map]);

  return null;
};
