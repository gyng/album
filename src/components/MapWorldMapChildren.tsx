import React from "react";
import { mapThumbnailSrc } from "../util/mapThumbnail";
import { type Bounds, type MapCamera, type MapInstance, useMap } from "./map";
import { computeWrapAwareBounds } from "../util/mapBounds";
import type { MapWorldEntry } from "../util/pageDataTypes";
import type { MapBounds } from "./mapWorldViewModel";
import { getMiddleDragCamera } from "./mapInteractions";
import styles from "./MapWorld.module.css";
import { HoverPlayClip } from "./ui";
import { isPlayableClipPath } from "../util/videoScenePath";

// Frames the map on a set of photos: flyTo a single point, or fitBounds the
// enclosing rectangle. Shared by the initial auto-fit and the on-demand
// "Fit to results" control.
const fitMapToPhotos = (map: MapCamera, photos: MapWorldEntry[], pitch?: number) => {
  const coordinates = photos
    .filter((photo) => photo.decLat !== null && photo.decLng !== null)
    .map((photo) => [photo.decLng as number, photo.decLat as number] as [number, number]);

  if (coordinates.length === 0) {
    return;
  }

  if (coordinates.length === 1) {
    const first = coordinates[0];
    if (!first) {
      return;
    }
    const [longitude, latitude] = first;
    map.flyTo({
      center: { lng: longitude, lat: latitude },
      zoom: 10.5,
      speed: 2.2,
      ...(pitch !== undefined ? { pitch } : {}),
    });
    return;
  }

  // Two or more validated coordinates always produce bounds.
  const [[west, south], [east, north]] = computeWrapAwareBounds(coordinates)!;
  const bounds: Bounds = [
    { lng: west, lat: south },
    { lng: east, lat: north },
  ];

  map.fitBounds(bounds, {
    padding: 36,
    duration: 0,
    maxZoom: 11,
    // Named, because the provider's own default is flat: without this the fit
    // levels the camera and a 3D basemap loses its buildings.
    ...(pitch !== undefined ? { pitch } : {}),
  });
};

export const MapAutoFit = ({
  enabled,
  photos,
  pitch,
}: {
  enabled: boolean;
  photos: MapWorldEntry[];
  pitch?: number;
}) => {
  const map = useMap();

  React.useEffect(() => {
    if (!enabled || !map) {
      return;
    }
    fitMapToPhotos(map, photos, pitch);
  }, [enabled, map, photos, pitch]);

  return null;
};

// Frames the current photos on demand, whenever `requestId` changes. This lets
// the map filter in place while a search is typed (auto-fit stays off during a
// search) yet still offer a one-tap "fit to these results".
export const MapFitOnRequest = ({
  requestId,
  photos,
  pitch,
}: {
  requestId: number;
  photos: MapWorldEntry[];
  pitch?: number;
}) => {
  const map = useMap();
  const handledRef = React.useRef(requestId);

  React.useEffect(() => {
    if (!map || requestId === handledRef.current) {
      return;
    }
    handledRef.current = requestId;
    fitMapToPhotos(map, photos, pitch);
  }, [map, requestId, photos, pitch]);

  return null;
};

/**
 * How far the tallest marker reaches above the point it belongs to, measured in
 * the browser: 139px for the preview form (label, then image, then the pin it
 * hangs over) against 99px for a plain thumbnail. A marker's own box is just the
 * pin — the image is absolutely positioned — so anything measuring a marker
 * against the viewport has to add this back by hand.
 */
export const MARKER_PREVIEW_EXTENT_PX = 139;

/**
 * How far outside the viewport a thumbnail marker still mounts.
 *
 * This is now the *only* gate on a marker's image, so it has to clear the
 * tallest marker: what leaves the screen is the picture, not the point it hangs
 * over, and a marker dropped when its anchor crosses the edge takes a thumbnail
 * with half of itself still visible. Uniform rather than per-edge because the
 * map rotates — with a bearing, "above the anchor" is not north.
 */
export const MARKER_RENDER_PADDING_PX = 150;

export const LazyMapMarkerImage = ({ photo }: { photo: MapWorldEntry }) => {
  const thumbnail = <MarkerThumbnail key={photo.src.src} photo={photo} />;
  if (photo.mediaKind !== "video") return thumbnail;
  // A clip's thumbnail is badged as every clip thumbnail is, and plays while a
  // pointer is on it; an external with no transcoded file only gets the badge.
  const clipPath = photo.clipPath && isPlayableClipPath(photo.clipPath) ? photo.clipPath : null;
  return (
    <span className={styles.markerClip}>
      {clipPath ? (
        <HoverPlayClip clipPath={clipPath} className={styles.markerClipPlayer}>
          {thumbnail}
        </HoverPlayClip>
      ) : (
        thumbnail
      )}
      <span className={styles.markerVideoBadge} data-testid="map-video-badge" aria-hidden="true">
        ▶
      </span>
    </span>
  );
};

const MarkerThumbnail = ({ photo }: { photo: MapWorldEntry }) => {
  // The fade waits for the photo rather than starting at mount. Mounting is
  // only the request going out: an image that takes a moment to arrive would
  // otherwise fade its placeholder colour in as a bare rectangle and then snap
  // to the picture, which is two transitions where the reader wanted one.
  const [isLoaded, setIsLoaded] = React.useState(false);
  const [source, setSource] = React.useState(() => mapThumbnailSrc(photo.src.src));
  const imageRef = React.useCallback((element: HTMLImageElement | null) => {
    // An image already in the browser's cache can finish before React has
    // anything listening, and a `load` that already happened never fires again.
    if (element?.complete && element.naturalWidth > 0) {
      setIsLoaded(true);
    }
  }, []);

  return (
    <img
      ref={imageRef}
      src={source}
      onError={() => setSource(photo.src.src)}
      className={styles.photoMarkerImage}
      data-loaded={isLoaded}
      width={photo.placeholderWidth}
      height={photo.placeholderHeight}
      style={{ backgroundColor: photo.placeholderColor }}
      loading="lazy"
      alt=""
      aria-hidden="true"
      onLoad={() => {
        setIsLoaded(true);
      }}
    />
  );
};

// Expand in screen pixels before converting back to coordinates. In a
// quarter-turn on a wide map, longitude runs up the short side. Scaling it
// by the width used to drop a thumbnail while its top was still on screen.
const paddedViewport = (map: MapInstance, padding: number): MapBounds => {
  const bounds = viewportBounds(map.getBounds());
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  if (padding <= 0 || !width || !height) return bounds;

  // Keep the original viewport even if a padded corner is beyond the
  // horizon. Compare longitudes on the same world copy as the viewport.
  if (bounds.east < bounds.west) bounds.east += 360;
  const centre = (bounds.west + bounds.east) / 2;
  for (const x of [-padding, width + padding]) {
    for (const y of [-padding, height + padding]) {
      const point = map.unproject({ x, y });
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
      const lng = point.lng + 360 * Math.round((centre - point.lng) / 360);
      bounds.north = Math.max(bounds.north, point.lat);
      bounds.south = Math.min(bounds.south, point.lat);
      bounds.east = Math.max(bounds.east, lng);
      bounds.west = Math.min(bounds.west, lng);
    }
  }
  return bounds;
};

/**
 * How often the render bounds may be republished mid-gesture.
 *
 * A drag fires `move` every frame, and each republished bound reconciles the
 * whole marker list. Often enough that markers arrive while the map is still
 * moving; rarely enough that a drag is not a per-frame rebuild.
 */
const RENDER_BOUNDS_GESTURE_INTERVAL_MS = 150;

const viewportBounds = ([southWest, northEast]: Bounds): MapBounds => ({
  north: northEast.lat,
  south: southWest.lat,
  east: northEast.lng,
  west: southWest.lng,
});

export const MapBoundsTracker = ({
  onBoundsChange,
  onRenderBoundsChange,
  renderPadding = 0,
}: {
  onBoundsChange: (bounds: MapBounds) => void;
  /** Reports the viewport expanded by `renderPadding` pixels, for markers that
   *  should mount just outside the visible area. */
  onRenderBoundsChange?: (bounds: MapBounds) => void;
  renderPadding?: number;
}) => {
  const map = useMap();

  React.useEffect(() => {
    if (!map) return;
    const updateBounds = () => onBoundsChange(viewportBounds(map.getBounds()));
    updateBounds();
    const offMove = map.on("moveend", updateBounds);
    const offZoom = map.on("zoomend", updateBounds);
    return () => {
      offMove();
      offZoom();
    };
  }, [map, onBoundsChange]);

  // Only a visible or warming thumbnail layer needs bounds during a drag.
  // Read its current viewport before paint when crossing the zoom threshold.
  // Exact tap targets above must stay put until the gesture finishes.
  React.useLayoutEffect(() => {
    if (!map || !onRenderBoundsChange) return;
    const update = () => onRenderBoundsChange(paddedViewport(map, renderPadding));
    update();
    let lastGestureUpdate = 0;
    const offMove = map.on("move", () => {
      const now = Date.now();
      if (now - lastGestureUpdate < RENDER_BOUNDS_GESTURE_INTERVAL_MS) return;
      lastGestureUpdate = now;
      update();
    });
    const offMoveEnd = map.on("moveend", update);
    const offZoomEnd = map.on("zoomend", update);
    return () => {
      offMove();
      offMoveEnd();
      offZoomEnd();
    };
  }, [map, onRenderBoundsChange, renderPadding]);

  return null;
};

/** Adds desktop middle-button orbit without replacing the map's native gestures. */
export const MapMiddleDragOrbit = ({ onInteractionStart }: { onInteractionStart: () => void }) => {
  const map = useMap();

  React.useEffect(() => {
    if (!map) {
      return;
    }

    const canvas = map.getGestureSurface();
    let drag: {
      pointerId: number;
      startX: number;
      startY: number;
      startBearing: number;
      startPitch: number;
      restoreDragPan: boolean;
    } | null = null;

    const finish = (event?: PointerEvent) => {
      if (!drag || (event && event.pointerId !== drag.pointerId)) {
        return;
      }
      if (drag.restoreDragPan) {
        map.setDragPanEnabled(true);
      }
      drag = null;
      if (styles.orbiting) {
        canvas.classList.remove(styles.orbiting);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 1) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onInteractionStart();
      const restoreDragPan = map.isDragPanEnabled();
      if (restoreDragPan) {
        map.setDragPanEnabled(false);
      }
      drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startBearing: map.getBearing(),
        startPitch: map.getPitch(),
        restoreDragPan,
      };
      if (styles.orbiting) {
        canvas.classList.add(styles.orbiting);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) {
        return;
      }
      event.preventDefault();
      map.jumpTo(
        getMiddleDragCamera({
          startBearing: drag.startBearing,
          startPitch: drag.startPitch,
          deltaX: event.clientX - drag.startX,
          deltaY: event.clientY - drag.startY,
        }),
      );
    };

    const preventMiddleAuxClick = (event: MouseEvent) => {
      if (event.button === 1) {
        event.preventDefault();
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown, true);
    canvas.addEventListener("auxclick", preventMiddleAuxClick);
    window.addEventListener("pointermove", onPointerMove, { capture: true });
    window.addEventListener("pointerup", finish, { capture: true });
    window.addEventListener("pointercancel", finish, { capture: true });

    return () => {
      finish();
      canvas.removeEventListener("pointerdown", onPointerDown, true);
      canvas.removeEventListener("auxclick", preventMiddleAuxClick);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", finish, true);
    };
  }, [map, onInteractionStart]);

  return null;
};
