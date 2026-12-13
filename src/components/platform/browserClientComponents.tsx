import React from "react";
import {
  MapPlaceholder,
  WorldPlaceholder,
  GuessPlaceholder,
  SimilarPlaceholder,
} from "./DeferredPlaceholders";
import type { ClientComponents } from "./clientComponents";

const clientOnly = <Props extends object>(
  load: () => Promise<{ default: React.ComponentType<Props> }>,
  fallback: React.ReactNode = null,
): React.ComponentType<Props> => {
  const LazyComponent = React.lazy(load);
  return function ClientOnlyComponent(props: Props) {
    const [mounted, setMounted] = React.useState(false);
    React.useEffect(() => setMounted(true), []);
    if (!mounted) return fallback;
    return (
      <React.Suspense fallback={fallback}>
        <LazyComponent {...props} />
      </React.Suspense>
    );
  };
};

export const browserClientComponents: ClientComponents = {
  EmbeddingSpace: clientOnly(() =>
    import("../EmbeddingSpace").then((module) => ({ default: module.EmbeddingSpace })),
  ),
  Map: clientOnly(() => import("../Map"), <MapPlaceholder />),
  MapWorld: clientOnly(() => import("../MapWorld"), <WorldPlaceholder />),
  PhotoSimilarPhotos: clientOnly(
    () =>
      import("../PhotoSimilarPhotos").then((module) => ({ default: module.PhotoSimilarPhotos })),
    <SimilarPlaceholder />,
  ),
  SankeyChart: clientOnly(() =>
    import("../SankeyChart").then((module) => ({ default: module.SankeyChart })),
  ),
  StatsWorldMap: clientOnly(() =>
    import("../StatsWorldMap").then((module) => ({ default: module.StatsWorldMap })),
  ),
  TripRouteMap: clientOnly(() => import("../TripRouteMap")),
  GuessMap: clientOnly(() => import("../guess/GuessMapExport"), <GuessPlaceholder />),
  SearchWithCoi: clientOnly(() => import("../search/SearchWithCoi"), <p>Loading…</p>),
};
