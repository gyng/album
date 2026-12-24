import React from "react";
import type { MapWorldEntry, MapZone, TimeRange } from "../util/pageDataTypes";
import { mixHsl, recencyColor, recencyRampFor, type RecencyRamp } from "../util/mapColor";
import { MapRecencyLegend } from "./MapRecencyLegend";
import {
  type CameraView,
  ControlButton,
  DataLayer,
  StyleEffects,
  FullscreenControl,
  GeolocateControl,
  type LineFeature,
  type LineWidthStop,
  MapView,
  NavigationControl,
  ScaleControl,
  useMap,
} from "./map";
import { ThemeToggle } from "./ThemeToggle";
import {
  selectContextRoutePoints,
  indexAlbumRoutes,
  RouteGeoJson,
  RouteMode,
  RoutePoint,
  toRouteGeoJson,
} from "./mapRoute";
import {
  filterPhotosByBounds,
  getLegendYears,
  getPhotoDateStats,
  MapBounds,
  type PhotoWithStyle,
  nextThumbnailStage,
  stylePhotosByRecency,
  type ThumbnailStage,
} from "./mapWorldViewModel";
import { useMapDateFilter } from "./useMapDateFilter";
import { useMapThumbnailPrefetch } from "./useMapThumbnailPrefetch";
import { useMapStyleChoice, useMapStyleName } from "./MapStyleToggle";
import { useActiveTheme } from "./useActiveTheme";
import {
  AUTO_MAP_STYLE,
  type MapStyleChoice,
  mapStyleUrl,
  setMapStyleChoice,
} from "../util/mapStyles";
import { Icon } from "./ui";
import {
  MapAutoFit,
  MapBoundsTracker,
  MARKER_RENDER_PADDING_PX,
  MapFitOnRequest,
  MapMiddleDragOrbit,
} from "./MapWorldMapChildren";
import { MapRouteOverlay } from "./MapRouteOverlay";
import { MapPhotoPopup } from "./MapPhotoPopup";
import { MapSun } from "./MapSun";
import { pinMarkFor } from "./mapPinMarks";
import { MapPhotoMarkers } from "./MapPhotoMarkers";
import { MapContextMenu, type MapContextPoint } from "./MapContextMenu";
import { buildMapDirectorSequence, countMapDirectorStops } from "./mapDirector";
import { MapDirector } from "./MapDirector";
import { MapLibreStyles } from "./MapLibreStyles";
import styles from "./MapWorld.module.css";

export type MapWorldProps = {
  photos: MapWorldEntry[];
  className: string;
  style?: React.CSSProperties;
  syncRoute?: boolean;
  fitToPhotos?: boolean;
  /** Increment to frame the current photos on demand (the "Fit to results"
   *  control), independent of the auto-fit that stays off during a search. */
  fitRequestId?: number;
  showThemeBootstrap?: boolean;
  showRoute?: boolean;
  routeMode?: RouteMode;
  routeDisplayMode?: "always" | "active-only";
  /** Live time range for opacity-based filtering during drag. */
  timeRange?: TimeRange | null;
  /** Where each time zone is kept, for the clock the sun map is read by. */
  zones?: MapZone[];
  /** Show the colour-recency legend (defaults to true). */
  showLegend?: boolean;
  /**
   * Name each marker in place with its album, date and thumbnail. Meant for a
   * narrowed-down result set: on the full map this would bury it under labels.
   */
  previewMarkers?: boolean;
  /**
   * Whether the cinematic tour is playing. Controlled by the caller so the trigger can
   * live in its own UI: the map still stops the tour on any pan, wheel or orbit,
   * and reports that back through `onDirectorEnabledChange` so an external
   * control stays in sync.
   */
  directorEnabled?: boolean;
  onDirectorEnabledChange?: (enabled: boolean) => void;
  /** How many photos the tour would visit, so a caller can gate its trigger. */
  onDirectorSequenceLengthChange?: (length: number) => void;
};

// The single-album journey line is drawn in one solid colour: the recency
// colour of whichever photo the route currently belongs to (mid-ramp by
// default), from the ramp the pins are drawn in — on a basemap that supplies its
// own, a spectral line would be a colour no pin on the map has. Kept as a 3-stop
// shape for the callers that index into it.
const getRouteColorStops = (relative: number, ramp: RecencyRamp) => {
  const color = recencyColor(relative, ramp);
  return [
    { offset: "0%", color },
    { offset: "55%", color },
    { offset: "100%", color },
  ];
};

const getBackgroundJourneyGradientColors = (fromColor: string, toColor: string) => ({
  start: fromColor,
  quarter: mixHsl(fromColor, toColor, 0.25),
  middle: mixHsl(fromColor, toColor, 0.5),
  end: toColor,
});

const ROUTER_SYNC_DEBOUNCE_MS = 200;
const ROUTER_SYNC_PAUSE_MS = 700;

// With every album's journey drawn at once, each line tapers from thin where
// the trip began to thick where it ended, so its direction reads without a
// legend. A single album's route is one even width instead — there is no other
// journey to tell it apart from.
const JOURNEY_GLOW_TAPER: LineWidthStop[] = [
  { at: 0, width: 2.4 },
  { at: 0.32, width: 6.2 },
  { at: 1, width: 10.2 },
];
const JOURNEY_LINE_TAPER: LineWidthStop[] = [
  { at: 0, width: 1.1 },
  { at: 0.32, width: 4.8 },
  { at: 1, width: 8 },
];
/** The flat width a taper falls back to: the middle of its ramp. */
const taperFallbackWidth = (taper: readonly LineWidthStop[]): number => taper[1]!.width;

/** Used when an album's journey has no recency colour of its own to take. */
const JOURNEY_GLOW_FALLBACK_COLOR = "#b7eef5";
const JOURNEY_LINE_FALLBACK_COLOR = "#12bcd4";
const SINGLE_JOURNEY_GLOW_COLOR = "#dbfbff";
const NO_ZONES: MapZone[] = [];
const EMPTY_ACTIVE_ROUTE_HREFS: ReadonlySet<string> = new Set();

const readStringProperty = (
  properties: Record<string, unknown>,
  key: string,
): string | undefined => {
  const value = properties[key];

  return typeof value === "string" ? value : undefined;
};

/**
 * Where each of the map's data layers draws, so stacking is declared rather
 * than inherited from whatever mounted last. Selecting a pin rebuilds the
 * journey lines, and without an order that remount would put them over the pins
 * the reader is aiming at.
 */
const LAYER_ORDER = {
  journeyGlow: 10,
  journeyLine: 20,
  /** The pins, and — one below — their coarse-pointer tap targets. */
  photoMarkers: 40,
} as const;

/**
 * Dismisses the map's overlays when a click lands on nothing.
 *
 * A pin's click and the map's click are one gesture: the map reports the
 * feature under the pointer while it is still dispatching that click, so
 * anything hung off the map's own click event would clear the very selection
 * the tap just made — and would clear the location menu on the way past too.
 *
 * Listening on the gesture surface runs after the map has finished dispatching,
 * by which point a pin has had its say and `onGestureClick` can tell an empty
 * click from a pin's. A DOM marker stops its click at its own element, so one
 * never arrives here at all; `onGestureStart` opens each gesture with a clean
 * slate so a click that was swallowed cannot leave a stale claim behind.
 */
const MapClickAway = ({
  onGestureStart,
  onGestureClick,
}: {
  onGestureStart: () => void;
  onGestureClick: () => void;
}) => {
  const map = useMap();
  const handlersRef = React.useRef({ onGestureStart, onGestureClick });
  // Updated after commit rather than during render; gestures only arrive after it.
  React.useEffect(() => {
    handlersRef.current = { onGestureStart, onGestureClick };
  });

  React.useEffect(() => {
    if (!map) {
      return;
    }

    const surface = map.getGestureSurface();
    const start = () => {
      handlersRef.current.onGestureStart();
    };
    const click = () => {
      handlersRef.current.onGestureClick();
    };
    surface.addEventListener("pointerdown", start);
    surface.addEventListener("click", click);

    return () => {
      surface.removeEventListener("pointerdown", start);
      surface.removeEventListener("click", click);
    };
  }, [map]);

  return null;
};

// Keep the latest bounds even when the photos have not changed. A later
// date or search filter must use the new camera position. Reuse the array
// when every object is identical so neither marker depth nor prefetch runs.
const useViewportPhotos = (photos: PhotoWithStyle[], bounds: MapBounds | null) => {
  const next = React.useMemo(() => filterPhotosByBounds(photos, bounds), [photos, bounds]);
  const [previous, setPrevious] = React.useState(next);
  if (next === previous) return previous;
  if (next.length === previous.length && next.every((photo, i) => photo === previous[i])) {
    return previous;
  }
  setPrevious(next);
  return next;
};

type ViewportMarkerProps = Omit<
  React.ComponentProps<typeof MapPhotoMarkers>,
  "visiblePhotos" | "renderPhotos" | "showMarkerImages"
> & {
  stage: ThumbnailStage;
  visiblePhotosRef: React.RefObject<MapWorldEntry[]>;
};

// Camera samples during a drag belong to the markers alone. The map,
// popups, controls and route overlays can all stay mounted untouched.
const ViewportMarkers = React.memo(function ViewportMarkers({
  stage,
  visiblePhotosRef,
  ...props
}: ViewportMarkerProps) {
  const trackThumbnails = props.previewMarkers || stage !== "hidden";
  const showMarkerImages = stage === "shown";
  const [bounds, setBounds] = React.useState<MapBounds | null>(null);
  const [renderBounds, setRenderBounds] = React.useState<MapBounds | null>(null);
  if (!trackThumbnails && renderBounds) setRenderBounds(null);

  // Keyboard navigation and co-located cycling use the exact viewport.
  // Only thumbnails extend past the edge to account for the pin height.
  const visiblePhotos = useViewportPhotos(props.photos, bounds);
  const renderPhotos = useViewportPhotos(props.photos, trackThumbnails ? renderBounds : null);
  React.useLayoutEffect(() => {
    visiblePhotosRef.current = visiblePhotos;
  }, [visiblePhotos, visiblePhotosRef]);
  useMapThumbnailPrefetch(renderPhotos, stage === "warming" && !props.previewMarkers);

  return (
    <>
      <MapBoundsTracker
        onBoundsChange={setBounds}
        {...(trackThumbnails ? { onRenderBoundsChange: setRenderBounds } : {})}
        renderPadding={MARKER_RENDER_PADDING_PX}
      />
      <MapPhotoMarkers
        {...props}
        visiblePhotos={visiblePhotos}
        showMarkerImages={showMarkerImages}
        {...(showMarkerImages || props.previewMarkers ? { renderPhotos } : {})}
      />
    </>
  );
});

const MapWorld: React.FC<MapWorldProps> = ({
  photos,
  className,
  style,
  syncRoute = true,
  fitToPhotos = false,
  fitRequestId = 0,
  showThemeBootstrap = true,
  showRoute = false,
  routeMode = "full",
  routeDisplayMode = "active-only",
  timeRange,
  zones = NO_ZONES,
  showLegend = true,
  previewMarkers = false,
  directorEnabled = false,
  onDirectorEnabledChange,
  onDirectorSequenceLengthChange,
}) => {
  const mapStyleName = useMapStyleName();
  const isSunlit = mapStyleName === "sun";
  // The sun is one more basemap, so leaving it goes back to the last one.
  const mapStyleChoice = useMapStyleChoice();
  const [unlitChoice, setUnlitChoice] = React.useState<MapStyleChoice>(AUTO_MAP_STYLE);
  const toggleSun = () => {
    if (!isSunlit) setUnlitChoice(mapStyleChoice);
    setMapStyleChoice(isSunlit ? unlitChoice : "sun");
  };
  const activeTheme = useActiveTheme();
  const url = typeof window === "undefined" ? null : new URL(window.location.toString());
  const initialLon = syncRoute ? (url?.searchParams.get("lon") ?? null) : null;
  const initialLat = syncRoute ? (url?.searchParams.get("lat") ?? null) : null;
  const initialZoom = syncRoute ? (url?.searchParams.get("zoom") ?? null) : null;

  // Either half of the pair is honoured on its own; the missing one falls back
  // to zero, exactly as the map would have defaulted it.
  const initialCenter =
    initialLon || initialLat
      ? {
          lng: initialLon ? Number.parseFloat(initialLon) : 0,
          lat: initialLat ? Number.parseFloat(initialLat) : 0,
        }
      : null;

  const initialThumbnailStage: ThumbnailStage = initialZoom
    ? nextThumbnailStage(Number.parseFloat(initialZoom), "hidden")
    : "hidden";
  const [thumbnailStage, setThumbnailStage] = React.useState(initialThumbnailStage);
  const thumbnailStageRef = React.useRef(initialThumbnailStage);
  const showMarkerImages = thumbnailStage === "shown";
  const [isInteracting, setIsInteracting] = React.useState(false);

  const inRange = useMapDateFilter(photos, timeRange);
  const timeFilteredPhotos = React.useMemo(
    () => (inRange ? photos.filter(inRange) : photos),
    [photos, inRange],
  );
  const dateStats = React.useMemo(() => getPhotoDateStats(photos), [photos]);
  // A phosphor tube and a cyanotype each have one colour, and fourteen hundred
  // red-to-blue dots on either read as a fault rather than as data — so the
  // basemap gets to supply the ramp's two ends. The encoding does not change:
  // older is still paler, and lightness is the channel that carries the order.
  const recencyRamp = React.useMemo(() => recencyRampFor(mapStyleName), [mapStyleName]);
  // A range changes membership, never the colour scale or the order.
  const styledPhotos = React.useMemo(
    () => stylePhotosByRecency(photos, dateStats, recencyRamp),
    [dateStats, photos, recencyRamp],
  );
  const photosWithStyles = React.useMemo(
    () => (inRange ? styledPhotos.filter(inRange) : styledPhotos),
    [styledPhotos, inRange],
  );
  const [clickInfo, setClickInfo] = React.useState<MapWorldEntry | null>(null);
  const [hoverInfo, setHoverInfo] = React.useState<MapWorldEntry | null>(null);
  const [contextPoint, setContextPoint] = React.useState<MapContextPoint | null>(null);
  const stopDirector = React.useCallback(() => {
    onDirectorEnabledChange?.(false);
  }, [onDirectorEnabledChange]);
  const lastSyncedRouteRef = React.useRef<string>("");
  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pauseUntilRef = React.useRef<number>(0);
  const popupInfo = clickInfo ?? hoverInfo;
  // Whether the gesture being dispatched has already landed on a pin. Read by
  // the click-away listener, which runs once the map is done dispatching.
  const pinClickedRef = React.useRef(false);
  const beginMapGesture = React.useCallback(() => {
    pinClickedRef.current = false;
  }, []);
  const dismissOnEmptyClick = React.useCallback(() => {
    if (pinClickedRef.current) {
      pinClickedRef.current = false;
      return;
    }

    // The hover goes too. On a desktop mouse a click on empty map implies the
    // pointer already left the pin and `mouseleave` cleared it, but an emulated
    // mouse (a tap on a touch browser) sends no leave at all — so without this
    // the dismissed popup simply stays put, fed by a hover nothing will clear.
    setClickInfo(null);
    setHoverInfo(null);
    setContextPoint(null);
  }, [setClickInfo, setHoverInfo, setContextPoint]);
  // Without clustering, many photos can share the same pixel and only the
  // topmost marker intercepts a tap. As a minimal mitigation, repeated clicks
  // on a stacked location cycle through every co-located photo so occluded
  // ones are still reachable. Uses the functional updater so it reads the
  // current selection without capturing it.
  const visiblePhotosRef = React.useRef<MapWorldEntry[]>([]);
  const selectMarker = React.useCallback(
    (photo: MapWorldEntry) => {
      pinClickedRef.current = true;
      stopDirector();
      // Capture the viewport at the click, even if the update runs later.
      const inView = visiblePhotosRef.current;
      setClickInfo((current) => {
        if (!current || current.decLat !== photo.decLat || current.decLng !== photo.decLng)
          return photo;
        const coLocated = inView.filter(
          (candidate) => candidate.decLat === photo.decLat && candidate.decLng === photo.decLng,
        );

        if (coLocated.length <= 1) {
          return photo;
        }

        const currentIndex = coLocated.findIndex((candidate) => candidate.href === current.href);

        if (currentIndex === -1) {
          return photo;
        }

        return coLocated[(currentIndex + 1) % coLocated.length]!;
      });
    },
    [setClickInfo, stopDirector],
  );
  const routeDataByAlbum = React.useMemo(
    () => indexAlbumRoutes(timeFilteredPhotos),
    [timeFilteredPhotos],
  );
  const directorSequence = React.useMemo(
    () => (directorEnabled ? buildMapDirectorSequence(timeFilteredPhotos) : []),
    [directorEnabled, timeFilteredPhotos],
  );
  const directorLength = React.useMemo(
    () => (directorEnabled ? directorSequence.length : countMapDirectorStops(timeFilteredPhotos)),
    [directorEnabled, directorSequence, timeFilteredPhotos],
  );
  React.useEffect(() => {
    onDirectorSequenceLengthChange?.(directorLength);
  }, [directorLength, onDirectorSequenceLengthChange]);
  React.useEffect(() => {
    // Filtering down to a single photo leaves nothing to tour.
    if (directorLength < 2) {
      onDirectorEnabledChange?.(false);
    }
  }, [directorLength, onDirectorEnabledChange]);
  const visitDirectorPhoto = React.useCallback(
    (photo: MapWorldEntry) => {
      setClickInfo(photo);
      setHoverInfo(null);
      setContextPoint(null);
    },
    [setClickInfo, setHoverInfo, setContextPoint],
  );
  const activeRouteTarget = clickInfo?.href ?? hoverInfo?.href ?? null;
  const photosByHref = React.useMemo(
    () => new globalThis.Map(photosWithStyles.map((photo) => [photo.href, photo])),
    [photosWithStyles],
  );
  const activeRoutePhoto = activeRouteTarget ? photosByHref.get(activeRouteTarget) : null;
  const activeContextRoutePoints = React.useMemo(() => {
    if (!activeRouteTarget || !activeRoutePhoto) {
      return null;
    }

    const route = routeDataByAlbum.get(activeRoutePhoto.album)?.();
    return route ? selectContextRoutePoints(route, activeRouteTarget, routeMode) : null;
  }, [activeRouteTarget, activeRoutePhoto, routeMode, routeDataByAlbum]);
  const activeContextRouteGeoJson = React.useMemo(
    () => toRouteGeoJson(activeContextRoutePoints ?? []),
    [activeContextRoutePoints],
  );
  const fullRoutePoints = React.useMemo(() => {
    if (!showRoute || routeDisplayMode !== "always") {
      return null;
    }

    if (routeDataByAlbum.size === 1) {
      const route = routeDataByAlbum.values().next().value!();
      return routeMode === "simplified" ? route.simplifiedPoints : route.fullPoints;
    }

    return null;
  }, [routeDataByAlbum, routeDisplayMode, routeMode, showRoute]);

  // A popup for a photo the time range has filtered away closes with it.
  if (clickInfo && !photosByHref.has(clickInfo.href)) {
    setClickInfo(null);
  }
  if (hoverInfo && !photosByHref.has(hoverInfo.href)) {
    setHoverInfo(null);
  }
  const alwaysVisibleRouteGeoJson = React.useMemo(() => {
    if (!showRoute || routeDisplayMode !== "always") {
      return null;
    }

    if (fullRoutePoints) {
      return toRouteGeoJson(fullRoutePoints);
    }

    const features = Array.from(routeDataByAlbum).flatMap(([album, getRoute]) => {
      const route = getRoute();
      const points = routeMode === "simplified" ? route.simplifiedPoints : route.fullPoints;
      const routeGeoJson =
        routeMode === "simplified" ? route.simplifiedRouteGeoJson : route.fullRouteGeoJson;
      const startPoint = points[0];
      const endPoint = points.at(-1);
      if (!routeGeoJson || !startPoint || !endPoint) {
        return [];
      }
      const gradientColors = getBackgroundJourneyGradientColors(
        photosByHref.get(startPoint.memberHrefs.at(-1)!)!.markerColor,
        photosByHref.get(endPoint.memberHrefs.at(-1)!)!.markerColor,
      );

      return routeGeoJson.features.map((feature) => ({
        ...feature,
        properties: {
          ...feature.properties,
          album,
          routeColorStart: gradientColors.start,
          routeColorQuarter: gradientColors.quarter,
          routeColorMiddle: gradientColors.middle,
          routeColorEnd: gradientColors.end,
        },
      }));
    });

    if (features.length === 0) {
      return null;
    }

    return {
      type: "FeatureCollection",
      features,
    } satisfies RouteGeoJson;
  }, [fullRoutePoints, photosByHref, routeDataByAlbum, routeDisplayMode, routeMode, showRoute]);
  const routeGeoJson = alwaysVisibleRouteGeoJson ?? activeContextRouteGeoJson;
  const overlayRoutePoints = activeContextRoutePoints ?? fullRoutePoints;
  const ghostRoutePoints =
    activeContextRoutePoints &&
    fullRoutePoints &&
    activeContextRoutePoints.length !== fullRoutePoints.length
      ? fullRoutePoints
      : null;
  const activeRouteHrefSet = React.useMemo(
    () => new Set(overlayRoutePoints?.flatMap((point) => point.memberHrefs) ?? []),
    [overlayRoutePoints],
  );
  const shouldEmphasizeRouteMarkers = clickInfo !== null;
  const markerActiveRouteHrefSet = shouldEmphasizeRouteMarkers
    ? activeRouteHrefSet
    : EMPTY_ACTIVE_ROUTE_HREFS;
  const getRoutePointColor = React.useCallback(
    (point: RoutePoint, _index: number) => {
      const memberHref = point.memberHrefs.at(-1)!;
      return photosByHref.get(memberHref)!.markerColor;
    },
    [photosByHref],
  );
  const routeColorStops = React.useMemo(
    () => getRouteColorStops(activeRoutePhoto?.relative ?? 0.6, recencyRamp),
    [activeRoutePhoto?.relative, recencyRamp],
  );

  React.useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const routeLineWidth = routeMode === "simplified" ? 4 : 3;
  // "Show all journeys" draws each trip in its own solid recency colour: a
  // gradient cannot vary per feature, so a per-feature colour stands in for one.
  // A single album keeps the one recency colour of the active route.
  const isMultiAlbumJourney = routeDataByAlbum.size > 1;
  const journeyLines = React.useMemo(() => {
    if (!routeGeoJson) {
      return null;
    }

    const lineOpacity = alwaysVisibleRouteGeoJson
      ? isMultiAlbumJourney
        ? 1
        : routeMode === "simplified"
          ? 0.55
          : 0.78
      : 0.24;
    const glow: LineFeature[] = [];
    const line: LineFeature[] = [];

    routeGeoJson.features.forEach((feature, index) => {
      const id = readStringProperty(feature.properties, "album") ?? `journey-${index}`;
      const albumColor = readStringProperty(feature.properties, "routeColorMiddle");
      const path = feature.geometry.coordinates.map(([lng, lat]) => ({ lng, lat }));

      glow.push({
        id,
        path,
        color: isMultiAlbumJourney
          ? (albumColor ?? JOURNEY_GLOW_FALLBACK_COLOR)
          : SINGLE_JOURNEY_GLOW_COLOR,
        width: isMultiAlbumJourney ? taperFallbackWidth(JOURNEY_GLOW_TAPER) : routeLineWidth + 4,
        opacity: isMultiAlbumJourney ? 0.34 : 0.35,
      });
      line.push({
        id,
        path,
        color: isMultiAlbumJourney
          ? (albumColor ?? JOURNEY_LINE_FALLBACK_COLOR)
          : routeColorStops[1]!.color,
        width: isMultiAlbumJourney ? taperFallbackWidth(JOURNEY_LINE_TAPER) : routeLineWidth,
        opacity: lineOpacity,
        ...(isMultiAlbumJourney ? {} : { dash: [2, 2] }),
      });
    });

    return { glow, line };
  }, [
    alwaysVisibleRouteGeoJson,
    isMultiAlbumJourney,
    routeColorStops,
    routeGeoJson,
    routeLineWidth,
    routeMode,
  ]);
  // At thumbnail zoom the SVG overlay is already clipped to the viewport and
  // carries the visible hover route. Sending the same long route through
  // MapLibre as two new sources/layers makes Chrome rebuild and composite the
  // canvas for several frames. Keep the GPU copy for persistent selections and
  // always-visible journeys; the transient rich-marker hover path does not need
  // to draw it twice.
  const shouldRenderJourneyLines =
    journeyLines !== null &&
    !(
      showMarkerImages &&
      hoverInfo !== null &&
      clickInfo === null &&
      alwaysVisibleRouteGeoJson === null
    );

  const legendYears = React.useMemo(() => getLegendYears(dateStats), [dateStats]);
  const shouldShowLegend = showLegend && dateStats.range > 0 && timeFilteredPhotos.length > 1;

  const pauseRouterSync = React.useCallback(() => {
    if (!syncRoute) {
      return;
    }

    pauseUntilRef.current = Date.now() + ROUTER_SYNC_PAUSE_MS;
  }, [syncRoute]);

  const updateParams = (view: CameraView) => {
    if (!syncRoute) {
      return;
    }

    const cameraParams = {
      lat: view.center.lat.toFixed(3).toString(),
      lon: view.center.lng.toFixed(3).toString(),
      zoom: view.zoom.toFixed(2).toString(),
    };

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      if (Date.now() < pauseUntilRef.current) {
        return;
      }

      // Merge into the live URL when the timer executes. Other controls can
      // update their query params while camera sync is pending; capturing the
      // whole URL above would restore those stale values.
      const url = new URL(window.location.toString());
      const searchParams = new URLSearchParams(url.search);
      // Always write every camera param — skipping at sentinel values (lat 0 /
      // lon 0 / zoom 1) would leave a stale earlier value in the URL.
      searchParams.set("lat", cameraParams.lat);
      searchParams.set("lon", cameraParams.lon);
      searchParams.set("zoom", cameraParams.zoom);
      url.search = searchParams.toString();
      const nextRoute = `${url.pathname}${url.search}${url.hash}`;
      if (nextRoute === lastSyncedRouteRef.current) {
        return;
      }

      lastSyncedRouteRef.current = nextRoute;
      window.history.replaceState(window.history.state, "", nextRoute);
    }, ROUTER_SYNC_DEBOUNCE_MS);
  };

  // Runs on every frame of a zoom, so it only touches state where the stage
  // actually changes — a zoom that stays inside one band re-renders nothing.
  const updateMarkerImageVisibility = React.useCallback((nextZoom: number) => {
    const nextStage = nextThumbnailStage(nextZoom, thumbnailStageRef.current);
    if (nextStage === thumbnailStageRef.current) {
      return;
    }

    thumbnailStageRef.current = nextStage;
    setThumbnailStage(nextStage);
  }, []);

  return (
    <div className={[className, isSunlit ? styles.sunlit : ""].filter(Boolean).join(" ")}>
      <MapLibreStyles />
      {showThemeBootstrap ? (
        <div className={styles.themeBootstrap}>
          <ThemeToggle />
        </div>
      ) : null}
      <div className={styles.mapViewport} style={style}>
        <MapView
          // The reader's chosen basemap, all of them the same provider and key
          // (see `util/mapStyles.ts`). The port applies a style change with
          // `setStyle` and re-adds our sources and layers on `styledata`, so
          // switching keeps the pins, journeys and thumbnails.
          //
          // Other providers, kept for reference:
          // styleUrl="https://tiles.openfreemap.org/styles/liberty"
          // styleUrl="https://vector.openstreetmap.org/shortbread_v1/tilejson.json"
          styleUrl={mapStyleUrl(mapStyleName, activeTheme)}
          // Collapsed to an "i" the reader can expand, as Map.tsx already does.
          // The full credit line is wide enough to crowd the bottom of a phone
          // screen, and the attribution stays one tap away either way.
          attribution={{ compact: true, collapsed: true }}
          initialView={{
            ...(initialCenter ? { center: initialCenter } : {}),
            ...(initialZoom ? { zoom: Number.parseFloat(initialZoom) } : {}),
          }}
          onMoveStart={() => {
            setContextPoint(null);
            setIsInteracting(true);
          }}
          onContextMenu={(event) => {
            event.originalEvent.preventDefault();
            stopDirector();
            setContextPoint({
              latitude: event.at.lat,
              longitude: event.at.lng,
            });
          }}
          onDragStart={stopDirector}
          onWheel={stopDirector}
          onZoom={(view) => {
            updateMarkerImageVisibility(view.zoom);
          }}
          onZoomStart={() => {
            setIsInteracting(true);
          }}
          onZoomEnd={(view) => {
            setIsInteracting(false);
            updateParams(view);
          }}
          onMoveEnd={(view) => {
            setIsInteracting(false);
            updateParams(view);
          }}
        >
          <MapAutoFit enabled={fitToPhotos} photos={photos} />
          <MapFitOnRequest requestId={fitRequestId} photos={photos} />
          <MapMiddleDragOrbit onInteractionStart={stopDirector} />
          <MapClickAway onGestureStart={beginMapGesture} onGestureClick={dismissOnEmptyClick} />
          <MapDirector
            enabled={directorEnabled}
            sequence={directorSequence}
            onVisit={visitDirectorPhoto}
          />
          {shouldRenderJourneyLines ? (
            <>
              <DataLayer
                id="journey-line-glow"
                lines={journeyLines.glow}
                order={LAYER_ORDER.journeyGlow}
                {...(isMultiAlbumJourney ? { lineWidthAlong: JOURNEY_GLOW_TAPER } : {})}
              />
              <DataLayer
                id="journey-line"
                lines={journeyLines.line}
                order={LAYER_ORDER.journeyLine}
                {...(isMultiAlbumJourney ? { lineWidthAlong: JOURNEY_LINE_TAPER } : {})}
              />
            </>
          ) : null}
          {!isInteracting && routeGeoJson ? (
            <MapRouteOverlay
              routePoints={overlayRoutePoints}
              routeMode={routeMode}
              getPointColor={getRoutePointColor}
              showSpeedLabels={clickInfo !== null || hoverInfo !== null}
              ghostRoutePoints={ghostRoutePoints}
            />
          ) : null}

          <MapPhotoPopup
            photo={popupInfo}
            selected={clickInfo !== null}
            onClose={() => {
              setClickInfo(null);
            }}
            onInteractionStart={pauseRouterSync}
          />

          <MapContextMenu
            point={contextPoint}
            onClose={() => {
              setContextPoint(null);
            }}
            onInteractionStart={pauseRouterSync}
          />

          <ViewportMarkers
            photos={photosWithStyles}
            rankingPool={styledPhotos}
            visiblePhotosRef={visiblePhotosRef}
            stage={thumbnailStage}
            previewMarkers={previewMarkers}
            emphasiseRoute={shouldEmphasizeRouteMarkers}
            activeRouteHrefSet={markerActiveRouteHrefSet}
            mark={pinMarkFor(mapStyleName)}
            order={LAYER_ORDER.photoMarkers}
            onSelect={selectMarker}
            onHover={setHoverInfo}
          />

          {isSunlit ? <MapSun photos={photos} zones={zones} selected={clickInfo} /> : null}

          <NavigationControl />
          <StyleEffects />
          <GeolocateControl />
          <ControlButton
            aria-label="Sun and shadow"
            title="Sun and shadow"
            aria-pressed={isSunlit}
            className={styles.sunButton}
            onClick={toggleSun}
          >
            <Icon kind="sun" />
          </ControlButton>
          <ScaleControl />
          {shouldShowLegend ? (
            <MapRecencyLegend
              olderLabel={legendYears.older}
              newerLabel={legendYears.newer}
              ramp={recencyRamp}
            />
          ) : null}
          <FullscreenControl />
        </MapView>
      </div>
    </div>
  );
};

export const MMap = React.memo(MapWorld);
export default MMap;
