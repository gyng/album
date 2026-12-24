/**
 * @jest-environment jsdom
 */

import { fireEvent, render, screen, within } from "@testing-library/react";

jest.mock("../../services/album", () => ({ getAlbums: jest.fn() }));
jest.mock("../../services/buildTiming", () => ({
  measureBuild: (_name: string, work: () => unknown) => work(),
}));
jest.mock("../../util/computeStats", () => ({ computePhotoStats: jest.fn() }));
jest.mock("../../util/computeEmbeddingStats", () => ({
  computeVisualSamenessStats: jest.fn(),
}));
jest.mock("../../util/searchFacets", () => ({
  buildSearchFacetHref: ({ facetId, value }: { facetId: string; value: string }) =>
    `/search?${facetId}=${value}`,
  buildSearchHref: ({ facets }: { facets: Array<{ facetId: string; value: string }> }) =>
    `/search?${facets.map((facet) => `${facet.facetId}=${facet.value}`).join("&")}`,
  isSearchableFacetId: (facetId: string) => facetId !== "iso" && facetId !== "lens",
}));
jest.mock("../../components/explore/exploreViewModel", () => ({
  buildExploreFunStats: () => [],
  buildExploreOverviewCards: () => [],
  EXPLORE_SECTION_LINKS: [],
  visibleSectionLinks: () => [],
  findNumericFacet: (stats: { numericFacets: Array<{ facetId: string }> }, id: string) =>
    stats.numericFacets.find((facet) => facet.facetId === id) ?? null,
  findStringFacet: (stats: { stringFacets: Array<{ facetId: string }> }, id: string) =>
    stats.stringFacets.find((facet) => facet.facetId === id) ?? null,
  formatCoverage: (coverage: number) => `${coverage * 100}% covered`,
  isAggregateLocationBucket: (label: string) => label === "Unknown",
}));

jest.mock("../../components/GlobalNav", () => ({ GlobalNav: () => <nav /> }));
jest.mock("../../components/Seo", () => ({ Seo: () => null }));
jest.mock("../../components/MiniHistogram", () => ({
  MiniHistogram: ({ title }: { title: string }) => <div>{title}</div>,
}));
jest.mock("../../components/EmbeddingSpaceDeferred", () => ({
  EmbeddingSpaceDeferred: () => <div data-testid="embedding-space" />,
}));
jest.mock("../../components/explore/ExploreWander", () => ({
  ExploreWander: () => <div data-testid="wander" />,
}));
jest.mock("../../components/SankeyChartDeferred", () => ({
  SankeyChartDeferred: ({ emptyMessage }: { emptyMessage?: string }) => (
    <div data-testid="sankey">{emptyMessage}</div>
  ),
}));
jest.mock("../../components/StatBar", () => ({
  StatBar: ({ label, actionHref }: { label: string; actionHref: string | null }) => (
    <div data-testid={`bar-${label}`} data-href={actionHref ?? "none"} />
  ),
}));
jest.mock("../../components/StatsWorldMapDeferred", () => ({
  StatsWorldMapDeferred: () => <div data-testid="world-map" />,
}));
jest.mock("../../components/TechnicalHeatmaps", () => ({
  TechnicalHeatmaps: ({ data }: { data: { total: number } }) => (
    <div data-testid="heatmaps">{data.total}</div>
  ),
}));
jest.mock("../../components/TimeRelationshipExplorer", () => ({
  TimeRelationshipExplorer: ({ relationships }: { relationships: { total: number } }) => (
    <div data-testid="time-relationships">{relationships.total}</div>
  ),
}));
jest.mock("../../components/explore/ExploreOverview", () => ({
  ExploreOverview: () => <div />,
}));
jest.mock("../../components/explore/ExploreStorySections", () => ({
  ExploreFunStatsSection: () => <section />,
  ExploreRecentTrendsSection: () => <section />,
  ExploreRevisitedPlacesSection: () => <section />,
}));
jest.mock("../../components/explore/ExploreColourSection", () => ({
  ExploreColourSection: () => <section />,
}));
jest.mock("../../components/explore/ExplorePrimitives", () => ({
  ExploreStatGroup: ({
    title,
    children,
    actions,
  }: React.PropsWithChildren<{ title: string; actions?: React.ReactNode }>) => (
    <section aria-label={title}>
      {actions}
      {children}
    </section>
  ),
  ExploreStatSection: ({ title, children }: React.PropsWithChildren<{ title: string }>) => (
    <section aria-label={title}>{children}</section>
  ),
  VisualSimilarityThumb: ({ photo }: { photo: { label: string } }) => <span>{photo.label}</span>,
}));
jest.mock("../../components/ui", () => ({
  Thumb: jest.requireActual("../../components/ui/Thumb").Thumb,
  Footer: () => <footer />,
  Card: ({ children }: React.PropsWithChildren) => <article>{children}</article>,
  Caption: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
  Heading: ({ children }: React.PropsWithChildren) => <h2>{children}</h2>,
  PillButton: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  SegmentedToggle: ({
    options,
    onChange,
    ariaLabel,
  }: {
    options: Array<{ value: string; label: string }>;
    onChange: (value: string) => void;
    ariaLabel: string;
  }) => (
    <div aria-label={ariaLabel}>
      {options.map((option) => (
        <button key={option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  ),
  Select: (props: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
  // The hover preview only mounts a video on a real pointer hover, which this
  // suite never performs: passthrough keeps the poster in the tree.
  HoverPlayClip: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
  pillStyles: { base: "base", ghost: "ghost" },
}));

import type { VisualSamenessStats } from "../../util/computeEmbeddingStats";
import ExplorePage from "../../screens/explore/ExploreScreen";
import { loadExplorePageData } from "../../services/pageData/explore";

const { getAlbums } = jest.requireMock("../../services/album") as { getAlbums: jest.Mock };
const { computePhotoStats } = jest.requireMock("../../util/computeStats") as {
  computePhotoStats: jest.Mock;
};
const { computeVisualSamenessStats } = jest.requireMock("../../util/computeEmbeddingStats") as {
  computeVisualSamenessStats: jest.Mock;
};

const numeric = (facetId: string, data = [{ label: "Known", count: 2 }], coverage = 1) => ({
  facetId,
  displayName: facetId,
  data,
  coverage,
});
const stringFacet = (
  facetId: string,
  data = [{ label: `${facetId} value`, count: 2 }],
): import("../../util/computeStats").StringFacetStat => ({
  facetId,
  displayName: facetId,
  data,
  coverage: 1,
});
const relationship = (total: number) => ({ total });
const scope = (total: number) => ({
  numericFacets: [
    numeric("hour"),
    numeric("focal-length-35mm"),
    numeric("focal-length-actual"),
    numeric("aperture"),
    numeric("iso"),
  ],
  weekdayStats: [],
  monthStats: [],
  calendarCoverage: 1,
  timeRelationships: relationship(total),
  technicalRelationships: relationship(total),
});

const makeStats = () => ({
  numericFacets: [
    numeric("hour", [
      { label: "Known", count: 2 },
      { label: "Unknown", count: 0 },
    ]),
    numeric("focal-length-35mm"),
    numeric("focal-length-actual", [], 0),
    numeric("aperture"),
    numeric("iso"),
  ],
  stringFacets: [
    stringFacet("location"),
    stringFacet("region"),
    stringFacet("subregion"),
    stringFacet("city", []),
    stringFacet("camera"),
    stringFacet("lens"),
  ],
  technicalRelationshipFilters: {
    cameras: ["Cam 1", "Cam 2", "Cam 3"],
    lenses: ["Lens 1", "Lens X"],
    lensesByCamera: { "Cam 1": ["Lens 1"], "Cam 2": ["Lens 2"] },
    byCameraLens: { "Cam 1": { "Lens 1": scope(11) } },
    byCamera: {
      "Cam 1": scope(12),
      "Cam 2": { ...scope(14), technicalRelationships: null },
    },
    byLens: { "Lens 1": scope(13) },
  },
  timeRelationships: relationship(1),
  technicalRelationships: relationship(2),
  weekdayStats: [],
  monthStats: [],
  calendarCoverage: 1,
  recentYearStats: [],
  revisitedPlaces: [],
  trips: [],
  timezoneStats: { zoneCount: 0, coverage: 0, zones: [] },
  archiveGaps: [],
  dayOfYearMemories: [],
  mapPoints: [],
  locationFlow: {
    nodes: [
      { id: "one", label: "Raw", displayLabel: "Shown", facetValue: "value", count: 3, depth: 0 },
      { id: "equal", label: "Equal", count: 3, depth: 0 },
      { id: "lower", label: "Lower", count: 1, depth: 0 },
      { id: "two", label: "Fallback", count: 2, depth: 1 },
    ],
    links: [],
  },
  gearFlow: { nodes: [], links: [] },
  gear: {
    cameraYears: [
      { label: "2023", total: 1, cameras: [{ camera: "Cam 1", count: 1, share: 100 }] },
      { label: "2024", total: 1, cameras: [{ camera: "Cam 2", count: 1, share: 100 }] },
    ],
    focalYears: [
      { label: "2023", total: 1, bands: [{ band: "23–34mm · normal", count: 1, share: 100 }] },
      { label: "2024", total: 1, bands: [{ band: "23–34mm · normal", count: 1, share: 100 }] },
    ],
    focalCoverage: 0.9,
    frames: [
      {
        year: "2023",
        position: 0.4,
        camera: "Cam 1",
        lens: "Lens 1",
        band: "23–34mm · normal",
        src: "/one.avif",
        href: "/album/one#a",
        label: "One",
        dateLabel: "4 May",
      },
      {
        year: "2024",
        position: 0.7,
        camera: "Cam 2",
        lens: null,
        band: "23–34mm · normal",
        src: "/two.avif",
        href: "/album/two#b",
        label: "Two",
        dateLabel: "6 Jun",
      },
    ],
    bodies: [
      {
        label: "Cam 1",
        camera: "Cam 1",
        lens: null,
        count: 5,
        share: 62,
        years: [2023, 2024] as [number, number],
        focalLength: { mm: 35, equivalent: true },
        aperture: 2.8,
        iso: 400,
        busiestHours: { from: 21, to: 0 },
        topLens: { label: "Lens 1", share: 90 },
        topCamera: null,
        topPlace: { label: "Kyoto, Japan", share: 40 },
      },
      {
        label: "Cam 2",
        camera: "Cam 2",
        lens: null,
        count: 3,
        share: 38,
        years: null,
        focalLength: null,
        aperture: null,
        iso: null,
        busiestHours: null,
        topLens: null,
        topCamera: null,
        topPlace: null,
      },
    ],
    pairings: [
      {
        label: "Cam 1 · Lens 1",
        camera: "Cam 1",
        lens: "Lens 1",
        count: 5,
        share: 62,
        years: [2023, 2024] as [number, number],
        focalLength: { mm: 35, equivalent: true },
        aperture: 2.8,
        iso: 400,
        busiestHours: { from: 21, to: 0 },
        topLens: { label: "Lens 1", share: 90 },
        topCamera: null,
        topPlace: { label: "Kyoto, Japan", share: 40 },
      },
    ],
    lenses: [],
    lensFocalRanges: [
      {
        lens: "Lens 1",
        count: 16,
        shortest: 16,
        longest: 80,
        buckets: [
          { from: 16, to: 48, count: 8, share: 50 },
          { from: 48, to: 80, count: 8, share: 50 },
        ],
        peak: { from: 16, to: 48, count: 8, share: 50 },
        years: [
          {
            label: "2024",
            total: 16,
            bands: [
              { from: 16, to: 48, count: 8, share: 50 },
              { from: 48, to: 80, count: 8, share: 50 },
            ],
          },
        ],
      },
    ],
  },
});

const photo = (id: string) => ({ path: id, src: `/${id}`, href: `/album/${id}`, label: id });
const makeVisualSameness = () =>
  ({
    sampleSize: 10,
    samenessPercent: 70,
    repeatedMotifPercent: 20,
    distinctPercent: 10,
    averageNearestSimilarity: 0.7,
    highSimilarityThreshold: 0.9,
    lowSimilarityThreshold: 0.2,
    lookDrift: { similarityPercent: 60, firstYear: 2020, lastYear: 2026 },
    averageExamples: Array.from({ length: 5 }, (_, index) => ({
      photo: photo(`average-${index}`),
      centroidSimilarityPercent: 70,
    })),
    distinctExamples: Array.from({ length: 5 }, (_, index) => ({
      photo: photo(`distinct-${index}`),
      nearestSimilarityPercent: 20,
    })),
    repeatedExamples: Array.from({ length: 6 }, (_, index) => ({
      left: photo(`left-${index}`),
      right: photo(`right-${index}`),
      similarityPercent: 95,
    })),
    travellingMotifs: Array.from({ length: 6 }, (_, index) => ({
      left: { ...photo(`here-${index}`), place: "Kyoto, Japan" },
      right: { ...photo(`there-${index}`), place: "Taipei, Taiwan" },
      similarityPercent: 88,
    })),
    visualEras: Array.from({ length: 8 }, (_, index) => ({
      label: `Era ${index}`,
      photos: [photo(`era-${index}`)],
      sharePercent: 20,
      count: 2,
    })),
    lookTimeline: Array.from({ length: 5 }, (_, index) => ({
      year: 2020 + index,
      photos: [photo(`year-${index}`)],
      count: 2,
    })),
    // The factory deliberately omits outlierExamples; the cast keeps the
    // absent-outliers scenario while satisfying the required-field contract.
  }) as unknown as VisualSamenessStats;

describe("explore page", () => {
  it("renders weather distributions only when weather coverage is available", () => {
    const stats = makeStats();
    stats.stringFacets.push(
      {
        ...stringFacet("weather-condition", [{ label: "Rain", count: 2 }]),
        examples: {
          Rain: [
            { src: "/rain.jpg", href: "/album/test-simple#rain.jpg", label: "Rain photograph" },
          ],
        },
      },
      stringFacet("weather-temperature", [{ label: "20–29°C", count: 2 }]),
    );
    const { unmount } = render(<ExplorePage stats={stats as never} visualSameness={null} />);
    const weather = within(screen.getByRole("region", { name: "Weather" }));
    expect(weather.getByTestId("bar-Rain")).toBeTruthy();
    const photograph = weather.getByRole("img", { name: "Rain photograph" });
    expect(photograph.closest("a")).toHaveAttribute("href", "/album/test-simple#rain.jpg");
    expect(weather.getByRole("link", { name: "Weather data by Open-Meteo" })).toHaveAttribute(
      "href",
      "https://open-meteo.com/",
    );
    unmount();
    render(<ExplorePage stats={makeStats() as never} visualSameness={null} />);
    expect(screen.queryByRole("region", { name: "Weather" })).toBeNull();
  });
  it("shows framing distributions alongside the existing archive sections", () => {
    const stats = makeStats();
    stats.stringFacets.push(
      stringFacet("aspect-ratio", [{ label: "3:2", count: 3 }]),
      stringFacet("orientation", [
        { label: "Landscape", count: 3 },
        { label: "Portrait", count: 2 },
        { label: "Square", count: 1 },
      ]),
    );
    render(<ExplorePage stats={stats as never} visualSameness={null} />);
    const framing = within(screen.getByRole("region", { name: "Framing" }));
    for (const label of ["3:2", "Landscape", "Portrait", "Square"]) {
      expect(framing.getByTestId(`bar-${label}`)).toBeTruthy();
    }
  });

  it("switches charts, scopes technical data, and expands visual examples", () => {
    render(<ExplorePage stats={makeStats() as never} visualSameness={makeVisualSameness()} />);

    fireEvent.click(screen.getByRole("button", { name: "Load more average photos" }));
    fireEvent.click(screen.getByRole("button", { name: "Load more distinct frames" }));
    fireEvent.click(screen.getByRole("button", { name: "Load more repeated motifs" }));
    // Pair sections reveal another complete row with each press.
    for (let row = 0; row < 3; row++) {
      fireEvent.click(screen.getByRole("button", { name: "Load more travelling looks" }));
    }
    expect(
      screen.queryByRole("button", { name: "Load more travelling looks" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Load more recurring looks" }));
    fireEvent.click(screen.getByRole("button", { name: "More years" }));
    expect(screen.queryByRole("button", { name: "More years" })).not.toBeInTheDocument();

    const locationControls = screen.getByLabelText("Location chart view");
    fireEvent.click(locationControls.querySelectorAll("button")[1]!);
    expect(screen.getAllByTestId("sankey").length).toBeGreaterThan(1);
    fireEvent.click(locationControls.querySelectorAll("button")[2]!);

    const gearControls = screen.getByLabelText("Gear chart view");
    fireEvent.click(gearControls.querySelectorAll("button")[1]!);

    const selects = [
      screen.getByRole("combobox", { name: "Time camera" }),
      screen.getByRole("combobox", { name: "Time lens" }),
    ];
    fireEvent.change(selects[0]!, { target: { value: "Cam 1" } });
    fireEvent.change(selects[1]!, { target: { value: "Lens 1" } });
    expect(screen.getAllByTestId("heatmaps").at(-1)).toHaveTextContent("11");
    fireEvent.change(selects[0]!, { target: { value: "all" } });
    expect(screen.getAllByTestId("heatmaps").at(-1)).toHaveTextContent("13");
    fireEvent.change(selects[1]!, { target: { value: "Lens X" } });
    fireEvent.change(selects[0]!, { target: { value: "Cam 2" } });
    fireEvent.change(selects[1]!, { target: { value: "Lens 2" } });
    fireEvent.change(selects[1]!, { target: { value: "all" } });
    fireEvent.change(selects[0]!, { target: { value: "Cam 3" } });
  });

  it("opens a long list of places at its top ten and shows the rest on request", () => {
    const stats = makeStats();
    const node = (depth: number, name: string, count: number) => ({
      id: `${depth}-${name}`,
      label: name,
      depth,
      count,
    });
    const cities = Array.from({ length: 30 }, (_, index) => node(3, `City${index}`, 100 - index));
    const countries = Array.from({ length: 14 }, (_, index) =>
      node(0, `Country${index}`, 100 - index),
    );
    render(
      <ExplorePage
        stats={
          {
            ...stats,
            stringFacets: [
              ...stats.stringFacets.filter(
                ({ facetId }) => !["location", "region", "subregion", "city"].includes(facetId),
              ),
              { facetId: "location", displayName: "Country", coverage: 1, data: [] },
              { facetId: "city", displayName: "City", coverage: 1, data: [] },
            ],
            locationFlow: { ...stats.locationFlow, nodes: [...countries, ...cities] },
          } as never
        }
        visualSameness={null}
      />,
    );
    // Few enough to show whole.
    expect(screen.getAllByTestId(/^bar-Country/)).toHaveLength(14);
    expect(screen.getAllByTestId(/^bar-City/)).toHaveLength(10);
    expect(screen.getByTestId("bar-City0")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /all 30/i }));
    expect(screen.getAllByTestId(/^bar-City/)).toHaveLength(30);
    expect(screen.queryByRole("button", { name: /all 30/i })).toBeNull();
  });

  it("omits unavailable visual and cadence sections", () => {
    const stats = makeStats();
    stats.calendarCoverage = 0;
    stats.timeRelationships = null as never;
    stats.technicalRelationships = null as never;
    render(<ExplorePage stats={stats as never} visualSameness={null} />);

    expect(screen.queryByRole("heading", { name: "Visual sameness" })).not.toBeInTheDocument();
    expect(screen.queryByText("Archive cadence")).not.toBeInTheDocument();
  });

  it("handles each sparse visual-similarity collection independently", () => {
    const empty = {
      ...makeVisualSameness(),
      lookDrift: null,
      averageExamples: [],
      distinctExamples: [],
      repeatedExamples: [],
      travellingMotifs: [],
      visualEras: [],
      lookTimeline: [],
    };
    const { rerender } = render(
      <ExplorePage stats={makeStats() as never} visualSameness={empty} />,
    );
    expect(screen.queryByText("Most average photos")).not.toBeInTheDocument();

    rerender(
      <ExplorePage
        stats={makeStats() as never}
        visualSameness={{
          ...empty,
          repeatedExamples: makeVisualSameness().repeatedExamples.slice(0, 1),
        }}
      />,
    );
    rerender(
      <ExplorePage
        stats={makeStats() as never}
        visualSameness={{
          ...empty,
          distinctExamples: makeVisualSameness().distinctExamples.slice(0, 1),
        }}
      />,
    );
    rerender(
      <ExplorePage
        stats={makeStats() as never}
        visualSameness={{ ...empty, visualEras: makeVisualSameness().visualEras.slice(0, 1) }}
      />,
    );
    rerender(
      <ExplorePage
        stats={makeStats() as never}
        visualSameness={{
          ...empty,
          lookTimeline: makeVisualSameness().lookTimeline.slice(0, 1),
        }}
      />,
    );
    expect(screen.getByText("Yearly representative sets")).toBeInTheDocument();
  });

  it("renders the Video group only when the archive has clips", () => {
    const clip = {
      id: "clip.mov",
      album: "kansai",
      href: "/album/kansai#clip.mov",
      src: { src: "/clip.mov@800.avif", width: 800, height: 450 },
      capturedAtLocal: "2024-05-01T09:00:00",
      year: 2024,
      durationSeconds: 13,
      label: "Kansai festival",
    };
    const { unmount } = render(
      <ExplorePage stats={makeStats() as never} visualSameness={null} clips={[]} />,
    );
    expect(screen.queryByRole("region", { name: "Video" })).toBeNull();
    unmount();

    render(<ExplorePage stats={makeStats() as never} visualSameness={null} clips={[clip]} />);
    const video = within(screen.getByRole("region", { name: "Video" }));
    expect(video.getByRole("img", { name: "Kansai festival" })).toBeTruthy();
    expect(video.getByLabelText("Video, 0:13")).toBeTruthy();
  });

  it("loads build-time stats and degrades gracefully when visual stats fail", async () => {
    const albums = [{ name: "trip", blocks: [] }];
    const stats = makeStats();
    getAlbums.mockResolvedValue(albums);
    computePhotoStats.mockReturnValue(stats);
    computeVisualSamenessStats.mockResolvedValueOnce(makeVisualSameness());

    await expect(loadExplorePageData()).resolves.toEqual({
      stats,
      visualSameness: makeVisualSameness(),
      // The album fixture has no blocks, so the archive has no clips to show.
      clips: [],
    });

    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    computeVisualSamenessStats.mockRejectedValueOnce(new Error("corrupt database"));
    await expect(loadExplorePageData()).resolves.toEqual({
      stats,
      visualSameness: null,
      clips: [],
    });
    expect(error).toHaveBeenCalledWith(
      "Failed to compute visual sameness stats",
      expect.any(Error),
    );
    error.mockRestore();
  });
});
