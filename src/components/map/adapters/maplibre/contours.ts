import elevation from "../../../../lib/elevation.json";
import { gl } from "./engine";

/**
 * Contour lines, drawn in the browser from tiles of elevation.
 *
 * A style asks for them by naming this protocol in a source's tile URL. The
 * tracing library is fetched by the first such tile, so a reader who never
 * opens a map with contours never downloads it, nor asks the elevation host for
 * anything.
 */
type ContourSource = InstanceType<(typeof import("maplibre-contour"))["default"]["DemSource"]>;

let source: Promise<ContourSource> | null = null;

const contourSource = (): Promise<ContourSource> => {
  source ??= import("maplibre-contour").then(
    ({ default: contour }) =>
      new contour.DemSource({
        id: elevation.protocolId,
        url: elevation.tiles,
        encoding: "terrarium",
        maxzoom: elevation.maxzoom,
        worker: true,
      }),
  );
  // A dropped connection must not cost the map its contours until a reload.
  source.catch(() => {
    source = null;
  });

  return source;
};

let applied = false;

/** Idempotent, and must run before the first map that might load such a style. */
export const installContourProtocol = (): void => {
  if (applied) {
    return;
  }
  gl.addProtocol(`${elevation.protocolId}-contour`, async (request, abortController) =>
    (await contourSource()).contourProtocolV4(request, abortController),
  );
  applied = true;
};
