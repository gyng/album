import React from "react";
import {
  DataLayer,
  DEFAULT_POINT_COLOUR,
  DEFAULT_POINT_RADIUS,
  MapView,
  type PointFeature,
} from "./map";
import { mapStyleUrl } from "../util/mapStyles";
import { MapLibreStyles } from "./MapLibreStyles";
import { useActiveTheme } from "./useActiveTheme";

export type StatsWorldMapProps = {
  points: Array<{ lat: number; lng: number }>;
};

/** The ring that keeps a lone photo readable over dark tiles. */
const STATS_POINT_RING = { color: "rgba(255, 255, 255, 0.84)", width: 2 };

export const StatsWorldMap: React.FC<StatsWorldMapProps> = ({ points }) => {
  const activeTheme = useActiveTheme();
  const features = React.useMemo<PointFeature[]>(
    () =>
      points.map((point, index) => ({
        id: `stats-photo-${index}`,
        at: { lng: point.lng, lat: point.lat },
        color: DEFAULT_POINT_COLOUR,
        radius: DEFAULT_POINT_RADIUS,
      })),
    [points],
  );

  return (
    <>
      <MapLibreStyles />
      <MapView
        initialView={{ center: { lng: 15, lat: 20 }, zoom: 1.25 }}
        styleUrl={mapStyleUrl("theme", activeTheme)}
        attribution={false}
      >
        <DataLayer id="stats-photos" points={features} stroke={STATS_POINT_RING} cluster />
      </MapView>
    </>
  );
};
