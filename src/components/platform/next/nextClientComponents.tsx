import dynamic from "next/dynamic";
import {
  MapPlaceholder,
  WorldPlaceholder,
  GuessPlaceholder,
  SimilarPlaceholder,
} from "../DeferredPlaceholders";
import type { ClientComponents } from "../clientComponents";

export const nextClientComponents: ClientComponents = {
  EmbeddingSpace: dynamic(
    () => import("../../EmbeddingSpace").then((module) => module.EmbeddingSpace),
    { ssr: false },
  ),
  Map: dynamic(() => import("../../Map"), {
    loading: MapPlaceholder,
    ssr: false,
  }),
  MapWorld: dynamic(() => import("../../MapWorld"), {
    loading: WorldPlaceholder,
    ssr: false,
  }),
  PhotoSimilarPhotos: dynamic(
    () => import("../../PhotoSimilarPhotos").then((module) => module.PhotoSimilarPhotos),
    {
      loading: SimilarPlaceholder,
      ssr: false,
    },
  ),
  SankeyChart: dynamic(() => import("../../SankeyChart").then((module) => module.SankeyChart), {
    ssr: false,
  }),
  StatsWorldMap: dynamic(
    () => import("../../StatsWorldMap").then((module) => module.StatsWorldMap),
    { ssr: false },
  ),
  TripRouteMap: dynamic(() => import("../../TripRouteMap"), { ssr: false }),
  GuessMap: dynamic(() => import("../../guess/GuessMapExport"), {
    loading: GuessPlaceholder,
    ssr: false,
  }),
  SearchWithCoi: dynamic(() => import("../../search/SearchWithCoi"), {
    loading: () => <p>Loading…</p>,
    ssr: false,
  }),
};
