import { isNavigationMoving } from "../../components/useNavPositionMotion";
import { useEffect, useMemo, useState } from "react";
import { AppLink as Link } from "../../components/platform";
import { GlobalNav } from "../../components/GlobalNav";
import { MiniHistogram } from "../../components/MiniHistogram";
import { SankeyChartDeferred } from "../../components/SankeyChartDeferred";
import { Seo } from "../../components/Seo";
import { ExploreFramingFacet } from "../../components/explore/ExploreFramingFacet";
import { WeatherIcon, weatherFacetIcon } from "../../components/WeatherIcon";
import weatherStyles from "./ExploreWeatherExamples.module.css";
import { StatBar } from "../../components/StatBar";
import { StatsWorldMapDeferred } from "../../components/StatsWorldMapDeferred";
import { TechnicalHeatmaps } from "../../components/TechnicalHeatmaps";
import { TimeRelationshipExplorer } from "../../components/TimeRelationshipExplorer";
import type { VisualSamenessStats } from "../../util/computeEmbeddingStats";
import type {
  NumericFacetStat,
  PhotoStats,
  ShootingScopeStats,
  StringFacetStat,
} from "../../util/computeStats";
import {
  Footer,
  SegmentedToggle,
  Card,
  Heading,
  Caption,
  PillButton,
  pillStyles,
  Select,
  Thumb,
} from "../../components/ui";
import styles from "../../components/explore/ExploreShared.module.css";
import { buildSearchFacetHref, isSearchableFacetId } from "../../util/searchFacets";
import {
  ExploreStatGroup as StatGroup,
  ExploreStatSection as StatSection,
  VisualSimilarityThumb,
} from "../../components/explore/ExplorePrimitives";
import {
  buildExploreFunStats,
  buildExploreOverviewCards,
  visibleSectionLinks,
  findNumericFacet,
  findStringFacet,
  formatCoverage,
  isAggregateLocationBucket,
} from "../../components/explore/exploreViewModel";
import { ExploreOverview } from "../../components/explore/ExploreOverview";
import {
  ExploreFunStatsSection,
  ExploreRecentTrendsSection,
  ExploreRevisitedPlacesSection,
} from "../../components/explore/ExploreStorySections";
import {
  ExploreArchiveGaps,
  ExploreThisDaySection,
} from "../../components/explore/ExploreTimeSections";
import { ExplorePairExamples } from "../../components/explore/ExplorePairExamples";
import { ExploreLookYearPhotos } from "../../components/explore/ExploreLookYearPhotos";
import { ExploreColourSection } from "../../components/explore/ExploreColourSection";
import { ExploreVideoSection } from "../../components/explore/ExploreVideoSection";
import { ExploreGearSection } from "../../components/explore/ExploreGearSection";
import { EmbeddingSpaceDeferred } from "../../components/EmbeddingSpaceDeferred";
import { formatPageTitle } from "../../lib/seo";
import {
  fetchExploreDetails,
  type ExploreDetails,
  unpackExploreStats,
  type PackedExploreStats,
} from "../../util/explorePageData";
import type { ExploreClipRow } from "../../util/pageDataTypes";

export type ExploreScreenProps = (
  | { stats: PhotoStats; packedStats?: never }
  | { packedStats: PackedExploreStats; stats?: never }
) & {
  deferredDetails?: boolean;
  visualSameness: VisualSamenessStats | null;
  /** The archive's playable clips, newest first. */
  clips?: ExploreClipRow[];
};

/**
 * The archive names hundreds of cities, and on a phone every one was a row. A
 * list only a little over the limit is shown whole: a button that hides four
 * countries saves nobody anything.
 */
const INITIAL_PLACES = 10;
const WHOLE_PLACE_LIST = 15;

/**
 * Single-photo sections expand four at a time, with a button that keeps
 * giving rather than one that empties after two presses. Two of these sections
 * opened with two examples and had eight to offer in total, so a reader who was
 * interested ran out mid-thought.
 */
const INITIAL_AVERAGE_EXAMPLES = 4;
const INITIAL_DISTINCT_EXAMPLES = 4;
const INITIAL_RECURRING_LOOKS = 4;
const INITIAL_LOOK_TIMELINE = 4;
const LOAD_MORE_AVERAGE_EXAMPLES = 4;
const LOAD_MORE_DISTINCT_EXAMPLES = 4;
const LOAD_MORE_RECURRING_LOOKS = 4;
const LOAD_MORE_LOOK_TIMELINE = 4;

// One element, so the charts' data arriving does not re-render the nav: it
// measures itself on every render, which laid out the whole new page at once.
const nav = <GlobalNav currentPage="explore" hasPadding={false} />;

const ExploreScreen = ({
  stats: suppliedStats,
  packedStats,
  visualSameness: initialSameness,
  deferredDetails,
  clips = [],
}: ExploreScreenProps) => {
  const [details, setDetails] = useState<ExploreDetails>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!deferredDetails || failed) return;
    const controller = new AbortController();
    // A local cache hit can otherwise unpack the entire archive during
    // the short transition from the album's navigation to Explore.
    let frame: number | null = null;
    const load = () => {
      if (isNavigationMoving()) {
        frame = requestAnimationFrame(load);
        return;
      }
      fetchExploreDetails(controller.signal)
        .then((result) => {
          if (!controller.signal.aborted) setDetails(result);
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(true);
        });
    };
    load();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      controller.abort();
    };
  }, [deferredDetails, failed]);
  // A linked section may only exist once its examples have arrived.
  useEffect(() => {
    if (!details || !window.location.hash) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [details]);
  const visualSameness = details?.visualSameness ?? initialSameness;
  const stats = useMemo(
    () => suppliedStats ?? unpackExploreStats({ ...packedStats!, ...details?.rows }),
    [suppliedStats, packedStats, details],
  );
  const [locationView, setLocationView] = useState<"map" | "sankey" | "bars">("map");
  const [expandedPlaces, setExpandedPlaces] = useState<readonly string[]>([]);
  const [gearView, setGearView] = useState<"sankey" | "bars">("sankey");
  const [selectedTechnicalCamera, setSelectedTechnicalCamera] = useState("all");
  const [selectedTechnicalLens, setSelectedTechnicalLens] = useState("all");
  const [visibleAverageExamples, setVisibleAverageExamples] = useState(INITIAL_AVERAGE_EXAMPLES);
  const [visibleDistinctExamples, setVisibleDistinctExamples] = useState(INITIAL_DISTINCT_EXAMPLES);
  const [visibleRecurringLooks, setVisibleRecurringLooks] = useState(INITIAL_RECURRING_LOOKS);
  const [visibleLookTimeline, setVisibleLookTimeline] = useState(INITIAL_LOOK_TIMELINE);
  const timeFacet = findNumericFacet(stats, "hour");
  const technicalFacets = [
    findNumericFacet(stats, "focal-length-35mm"),
    findNumericFacet(stats, "focal-length-actual"),
    findNumericFacet(stats, "aperture"),
    findNumericFacet(stats, "iso"),
  ].filter(Boolean) as NumericFacetStat[];
  const availableTechnicalLenses = useMemo(() => {
    if (selectedTechnicalCamera !== "all") {
      return stats.technicalRelationshipFilters.lensesByCamera[selectedTechnicalCamera] ?? [];
    }

    return stats.technicalRelationshipFilters.lenses;
  }, [
    selectedTechnicalCamera,
    stats.technicalRelationshipFilters.lenses,
    stats.technicalRelationshipFilters.lensesByCamera,
  ]);
  const activeTechnicalLens =
    selectedTechnicalLens !== "all" && !availableTechnicalLenses.includes(selectedTechnicalLens)
      ? "all"
      : selectedTechnicalLens;
  const scopeStats = useMemo((): ShootingScopeStats | null => {
    if (selectedTechnicalCamera !== "all" && activeTechnicalLens !== "all") {
      return (
        stats.technicalRelationshipFilters.byCameraLens[selectedTechnicalCamera]?.[
          activeTechnicalLens
        ] ?? null
      );
    }

    if (selectedTechnicalCamera !== "all") {
      return stats.technicalRelationshipFilters.byCamera[selectedTechnicalCamera] ?? null;
    }

    if (activeTechnicalLens !== "all") {
      return stats.technicalRelationshipFilters.byLens[activeTechnicalLens] ?? null;
    }

    return null;
  }, [
    activeTechnicalLens,
    selectedTechnicalCamera,
    stats.technicalRelationshipFilters.byCamera,
    stats.technicalRelationshipFilters.byCameraLens,
    stats.technicalRelationshipFilters.byLens,
  ]);
  const activeTimeFacet = scopeStats ? findNumericFacet(scopeStats, "hour") : timeFacet;
  const activeTechnicalFacets = scopeStats
    ? ([
        findNumericFacet(scopeStats, "focal-length-35mm"),
        findNumericFacet(scopeStats, "focal-length-actual"),
        findNumericFacet(scopeStats, "aperture"),
        findNumericFacet(scopeStats, "iso"),
      ].filter(Boolean) as NumericFacetStat[])
    : technicalFacets;
  const activeWeekdayStats = scopeStats?.weekdayStats ?? stats.weekdayStats;
  const activeMonthStats = scopeStats?.monthStats ?? stats.monthStats;
  const activeCalendarCoverage = scopeStats?.calendarCoverage ?? stats.calendarCoverage;
  const activeTimeRelationships = scopeStats?.timeRelationships ?? stats.timeRelationships;
  const filteredTechnicalRelationships =
    scopeStats?.technicalRelationships ?? stats.technicalRelationships;
  const renderScopeFilterControls = (scope: string) => (
    <div className={styles.sectionFilters}>
      <label className={styles.sectionFilter}>
        <Select
          aria-label={`${scope} camera`}
          value={selectedTechnicalCamera}
          onChange={(event) => {
            setSelectedTechnicalCamera(event.target.value);
          }}
        >
          <option value="all">All cameras</option>
          {stats.technicalRelationshipFilters.cameras.map((camera) => (
            <option key={camera} value={camera}>
              {camera}
            </option>
          ))}
        </Select>
      </label>
      <label className={styles.sectionFilter}>
        <Select
          aria-label={`${scope} lens`}
          value={activeTechnicalLens}
          onChange={(event) => {
            setSelectedTechnicalLens(event.target.value);
          }}
        >
          <option value="all">All lenses</option>
          {availableTechnicalLenses.map((lens) => (
            <option key={lens} value={lens}>
              {lens}
            </option>
          ))}
        </Select>
      </label>
    </div>
  );
  // A facet's place in this list is its depth in the flow, present or not.
  const placeBarFacets = ["location", "region", "subregion", "city"].flatMap((facetId, depth) => {
    const facet = findStringFacet(stats, facetId);
    if (!facet) return [];
    const data = stats.locationFlow.nodes
      .filter((node) => node.depth === depth)
      .map((node) => ({
        key: node.id,
        label: node.displayLabel ?? node.label,
        value: node.facetValue ?? node.label,
        count: node.count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

    return data.length > 0
      ? {
          ...facet,
          data,
        }
      : facet;
  });
  const gearFacets = [findStringFacet(stats, "camera"), findStringFacet(stats, "lens")].filter(
    Boolean,
  ) as StringFacetStat[];
  const framingFacets = [
    findStringFacet(stats, "aspect-ratio"),
    findStringFacet(stats, "orientation"),
  ].filter(Boolean) as StringFacetStat[];
  const weatherFacets = stats.stringFacets.filter((facet) => facet.facetId.startsWith("weather-"));
  const weatherCoverage = findStringFacet(stats, "weather-condition")?.coverage ?? 0;

  const averageExamples = visualSameness?.averageExamples.slice(0, visibleAverageExamples) ?? [];
  const distinctExamples = visualSameness?.distinctExamples.slice(0, visibleDistinctExamples) ?? [];
  const recurringLooks = visualSameness?.visualEras.slice(0, visibleRecurringLooks) ?? [];
  const lookTimeline =
    visualSameness?.lookTimeline.toReversed().slice(0, visibleLookTimeline) ?? [];
  const overviewCards = buildExploreOverviewCards(stats);
  const funStats = buildExploreFunStats(stats);
  useEffect(() => {
    if (
      new URLSearchParams(window.location.search).has("wander") ||
      window.location.hash === "#wander"
    ) {
      window.location.replace(`/explore/wander${window.location.search}`);
    }
  }, []);
  const sectionLinks = visibleSectionLinks({ weatherCoverage, clipCount: clips.length });
  const renderNumericFacet = (facet: NumericFacetStat) => {
    const max = Math.max(...facet.data.map((b) => b.count), 1);
    const hasData = facet.data.some((b) => b.count > 0);
    if (!hasData && facet.coverage === 0) {
      return null;
    }

    return (
      <StatSection
        key={facet.facetId}
        facetId={facet.facetId}
        title={facet.displayName}
        coverage={facet.coverage}
      >
        {facet.data.map((bucket) => (
          <StatBar
            key={bucket.label}
            label={bucket.label}
            count={bucket.count}
            maxCount={max}
            actionHref={
              isSearchableFacetId(facet.facetId) && !isAggregateLocationBucket(bucket.label)
                ? buildSearchFacetHref({
                    facetId: facet.facetId,
                    value: bucket.label,
                  })
                : null
            }
            actionLabel={`Find photos with ${facet.displayName.toLowerCase()} ${bucket.label}`}
            reserveAction={isSearchableFacetId(facet.facetId)}
          />
        ))}
      </StatSection>
    );
  };

  const renderStringFacet = (facet: StringFacetStat, limit?: number) => {
    if (facet.data.length === 0) {
      return null;
    }

    const max = Math.max(...facet.data.map((b) => b.count), 1);
    const shown = facet.data.slice(0, limit);

    return (
      <StatSection
        key={facet.facetId}
        facetId={facet.facetId}
        title={facet.displayName}
        coverage={facet.coverage}
      >
        {shown.map((bucket) => {
          const keyedBucket = bucket as typeof bucket & {
            key?: string;
            value?: string;
          };

          const examples = facet.examples?.[bucket.label] ?? [];
          return (
            <div key={keyedBucket.key ?? bucket.label} className={weatherStyles.bucket}>
              <StatBar
                label={bucket.label}
                labelPrefix={
                  facet.facetId.startsWith("weather-") ? (
                    <WeatherIcon kind={weatherFacetIcon(facet.facetId, bucket.label)} />
                  ) : null
                }
                count={bucket.count}
                maxCount={max}
                actionHref={
                  isSearchableFacetId(facet.facetId)
                    ? buildSearchFacetHref({
                        facetId: facet.facetId,
                        value: keyedBucket.value ?? bucket.label,
                      })
                    : null
                }
                actionLabel={`Find photos with ${facet.displayName.toLowerCase()} ${bucket.label}`}
              />
              {examples.length > 0 ? (
                <div className={weatherStyles.photos} aria-label={`${bucket.label} photographs`}>
                  {examples.map((photo) => (
                    <Link key={photo.href} href={photo.href} className={weatherStyles.photo}>
                      <Thumb src={photo.src} alt={photo.label} loading="lazy" />
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
        {shown.length < facet.data.length ? (
          <PillButton
            size="compact"
            className={styles.loadMoreButton}
            aria-label={`Show all ${facet.data.length}: ${facet.displayName}`}
            onClick={() => setExpandedPlaces((open) => [...open, facet.facetId])}
          >
            <span>Show all {facet.data.length}</span>
          </PillButton>
        ) : null}
      </StatSection>
    );
  };

  return (
    <div className={styles.page}>
      <Seo
        title={formatPageTitle("Explore")}
        description="Explore the archive through time, place, gear, colour, and visual similarity."
        pathname="/explore"
        jsonLd={[]}
      />

      <main id="main-content" className={styles.main}>
        {nav}
        {failed && (
          <p role="alert">
            Some charts could not load.{" "}
            <PillButton onClick={() => setFailed(false)}>Retry</PillButton>
          </p>
        )}

        <ExploreOverview sectionLinks={sectionLinks} />

        <div className={styles.groups}>
          {/* Everything else on this page counts something. This one does not:
              it is the collection arranged by what the photographs are of, and
              the only way to read it is to turn it around — so it is left to
              speak for itself rather than introduced. */}
          <StatGroup id="embedding-space" title="Cloud">
            <section className={`${styles.section} ${styles.sectionWide}`}>
              <EmbeddingSpaceDeferred />
            </section>
          </StatGroup>

          {visualSameness ? (
            <StatGroup id="visual-sameness" title="Visual sameness">
              <section className={`${styles.section} ${styles.sectionWide}`}>
                <div className={styles.visualSummaryGrid}>
                  <Card as="article" className={styles.overviewCard}>
                    <Caption as="div">Sameness</Caption>
                    <div className={styles.visualSummaryValue}>
                      {visualSameness.samenessPercent}%
                    </div>
                    <div className={styles.funStatDetail}>
                      Average nearest-neighbour similarity across{" "}
                      {visualSameness.sampleSize.toLocaleString("en")} embedded photos in the
                      archive.
                    </div>
                  </Card>
                  <Card as="article" className={styles.overviewCard}>
                    <Caption as="div">Repeated motifs</Caption>
                    <div className={styles.visualSummaryValue}>
                      {visualSameness.repeatedMotifPercent}%
                    </div>
                    <div className={styles.funStatDetail}>
                      Photos with a very close visual neighbour at or above{" "}
                      {Math.round(visualSameness.highSimilarityThreshold * 100)}% similarity.
                    </div>
                  </Card>
                  <Card as="article" className={styles.overviewCard}>
                    <Caption as="div">Distinct frames</Caption>
                    <div className={styles.visualSummaryValue}>
                      {visualSameness.distinctPercent}%
                    </div>
                    <div className={styles.funStatDetail}>
                      Photos whose nearest visual neighbour stays below{" "}
                      {Math.round(visualSameness.lowSimilarityThreshold * 100)}% similarity.
                    </div>
                  </Card>
                  {visualSameness.lookDrift ? (
                    <Card as="article" className={styles.overviewCard}>
                      <Caption as="div">Changed look over time</Caption>
                      <div className={styles.visualSummaryValue}>
                        {visualSameness.lookDrift.similarityPercent}%
                      </div>
                      <div className={styles.funStatDetail}>
                        The archive’s early and recent look stays{" "}
                        {visualSameness.lookDrift.similarityPercent}% aligned from{" "}
                        {visualSameness.lookDrift.firstYear} to {visualSameness.lookDrift.lastYear}.
                      </div>
                    </Card>
                  ) : null}
                  {visualSameness.visualEras.length > 0 ? (
                    <Card as="article" className={styles.overviewCard}>
                      <Caption as="div">Recurring looks</Caption>
                      <div className={styles.visualSummaryValue}>
                        {visualSameness.visualEras.length}
                      </div>
                      <div className={styles.funStatDetail}>
                        The biggest era covers {visualSameness.visualEras[0]?.sharePercent}% of
                        embedded photos.
                      </div>
                    </Card>
                  ) : null}
                </div>
                {visualSameness.averageExamples.length > 0 ||
                visualSameness.repeatedExamples.length > 0 ||
                visualSameness.travellingMotifs.length > 0 ||
                visualSameness.distinctExamples.length > 0 ||
                visualSameness.visualEras.length > 0 ||
                visualSameness.lookTimeline.length > 0 ? (
                  <div className={styles.visualExamplesGrid}>
                    {visualSameness.averageExamples.length > 0 ? (
                      <section
                        className={`${styles.visualExampleSection} ${styles.visualAverageSection}`}
                      >
                        <div className={styles.sectionHeader}>
                          <Heading level={2}>Most average photos</Heading>
                          <Caption as="span">Closest to the archive centre</Caption>
                        </div>
                        <div className={styles.visualSingles}>
                          {averageExamples.map((example) => (
                            <div key={example.photo.path} className={styles.visualSingleCard}>
                              <VisualSimilarityThumb photo={example.photo} />
                              <div className={styles.visualExampleMeta}>
                                <span>{example.centroidSimilarityPercent}% to archive centre</span>
                              </div>
                            </div>
                          ))}
                        </div>
                        {visualSameness.averageExamples.length > averageExamples.length ? (
                          <PillButton
                            size="compact"
                            className={styles.loadMoreButton}
                            onClick={() => {
                              setVisibleAverageExamples((count) =>
                                Math.min(
                                  count + LOAD_MORE_AVERAGE_EXAMPLES,
                                  visualSameness.averageExamples.length,
                                ),
                              );
                            }}
                          >
                            <span>Load more average photos</span>
                          </PillButton>
                        ) : null}
                      </section>
                    ) : null}
                    {visualSameness.distinctExamples.length > 0 ? (
                      <section className={styles.visualExampleSection}>
                        <div className={styles.sectionHeader}>
                          <Heading level={2}>Distinct frames</Heading>
                          <Caption as="span">Weakest nearest-neighbour matches</Caption>
                        </div>
                        <div className={styles.visualSingles}>
                          {distinctExamples.map((example) => (
                            <div key={example.photo.path} className={styles.visualSingleCard}>
                              <VisualSimilarityThumb photo={example.photo} />
                              <div className={styles.visualExampleMeta}>
                                <span>{example.nearestSimilarityPercent}% nearest match</span>
                              </div>
                            </div>
                          ))}
                        </div>
                        {visualSameness.distinctExamples.length > distinctExamples.length ? (
                          <PillButton
                            size="compact"
                            className={styles.loadMoreButton}
                            onClick={() => {
                              setVisibleDistinctExamples((count) =>
                                Math.min(
                                  count + LOAD_MORE_DISTINCT_EXAMPLES,
                                  visualSameness.distinctExamples.length,
                                ),
                              );
                            }}
                          >
                            <span>Load more distinct frames</span>
                          </PillButton>
                        ) : null}
                      </section>
                    ) : null}
                    <ExplorePairExamples
                      kind="repeated"
                      examples={visualSameness.repeatedExamples}
                    />
                    <ExplorePairExamples
                      kind="travelling"
                      examples={visualSameness.travellingMotifs}
                    />
                    {visualSameness.visualEras.length > 0 ? (
                      <section
                        className={`${styles.visualExampleSection} ${styles.visualFullRowSection}`}
                      >
                        <div className={styles.sectionHeader}>
                          <Heading level={2}>Recurring looks</Heading>
                          <Caption as="span">Recurring visual modes in the archive</Caption>
                        </div>
                        <div className={styles.visualEraGrid}>
                          {recurringLooks.map((era) => (
                            <div key={era.label} className={styles.visualEraCard}>
                              <div className={styles.visualEraThumbs}>
                                {era.photos.map((photo) => (
                                  <VisualSimilarityThumb
                                    key={photo.path}
                                    photo={photo}
                                    // invariant: CSS module classes always resolve
                                    className={styles.visualEraThumbWrap!}
                                    imageClassName={styles.visualEraThumb!}
                                  />
                                ))}
                              </div>
                              <div className={styles.visualExampleMeta}>
                                <span>{era.label}</span>
                                <br />
                                <span>
                                  {era.sharePercent}% of archive · {era.count.toLocaleString("en")}{" "}
                                  photos
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                        {visualSameness.visualEras.length > recurringLooks.length ? (
                          <PillButton
                            size="compact"
                            className={styles.loadMoreButton}
                            onClick={() => {
                              setVisibleRecurringLooks((count) =>
                                Math.min(
                                  count + LOAD_MORE_RECURRING_LOOKS,
                                  visualSameness.visualEras.length,
                                ),
                              );
                            }}
                          >
                            <span>Load more recurring looks</span>
                          </PillButton>
                        ) : null}
                      </section>
                    ) : null}
                    {visualSameness.lookTimeline.length > 0 ? (
                      <section
                        className={`${styles.visualExampleSection} ${styles.visualFullRowSection} ${styles.timelineSectionAligned}`}
                      >
                        <div className={styles.sectionHeader}>
                          <Heading level={2}>Changed look over time</Heading>
                          <Caption as="span">Yearly representative sets</Caption>
                        </div>
                        <div className={styles.visualTimeline}>
                          {lookTimeline.map((entry, index) => (
                            <div
                              key={entry.year}
                              className={`${styles.visualTimelineRow} ${
                                index === lookTimeline.length - 1
                                  ? visualSameness.lookTimeline.length > lookTimeline.length
                                    ? styles.visualTimelineRowContinues
                                    : styles.visualTimelineRowLast
                                  : ""
                              }`}
                            >
                              <div className={styles.visualTimelineMeta}>
                                <span className={styles.visualTimelineYear}>{entry.year}</span>
                                <span>{entry.count.toLocaleString("en")} photos</span>
                              </div>
                              <div className={styles.visualTimelineRail} aria-hidden="true">
                                <span className={styles.visualTimelineDot} />
                              </div>
                              <ExploreLookYearPhotos year={entry.year} photos={entry.photos} />
                            </div>
                          ))}
                        </div>
                        {visualSameness.lookTimeline.length > lookTimeline.length ? (
                          <PillButton
                            size="compact"
                            className={styles.loadMoreButton}
                            aria-label="More years"
                            onClick={() => {
                              setVisibleLookTimeline((count) =>
                                Math.min(
                                  count + LOAD_MORE_LOOK_TIMELINE,
                                  visualSameness.lookTimeline.length,
                                ),
                              );
                            }}
                          >
                            <span>More</span>
                          </PillButton>
                        ) : null}
                      </section>
                    ) : null}
                  </div>
                ) : null}
              </section>
            </StatGroup>
          ) : null}

          {/* The only moving image in the archive: a clip is a piece of media
              in its own right, so it gets a group of its own rather than being
              folded into the photographic counts. */}
          {clips.length > 0 ? <ExploreVideoSection clips={clips} /> : null}

          <ExploreThisDaySection memories={stats.dayOfYearMemories} />

          <ExploreFunStatsSection cards={funStats} overviewStats={overviewCards} />
          <ExploreRecentTrendsSection data={stats.recentYearStats} />
          <ExploreRevisitedPlacesSection places={stats.revisitedPlaces} />

          <StatGroup id="when-you-shoot" title="Time" actions={renderScopeFilterControls("Time")}>
            {activeTimeFacet && activeTimeRelationships ? (
              <section className={`${styles.section} ${styles.sectionWide}`}>
                <TimeRelationshipExplorer
                  hourFacet={activeTimeFacet}
                  relationships={activeTimeRelationships}
                  formatCoverage={formatCoverage}
                />
              </section>
            ) : null}
            {activeCalendarCoverage > 0 ? (
              <section className={`${styles.section} ${styles.sectionWide}`}>
                <div className={styles.sectionHeader}>
                  <Heading level={2} as="h3">
                    Archive cadence
                  </Heading>
                  {formatCoverage(activeCalendarCoverage) ? (
                    <Caption as="span">{formatCoverage(activeCalendarCoverage)}</Caption>
                  ) : null}
                  <Link
                    href="/explore/timeline"
                    className={`${pillStyles.base} ${pillStyles.ghost} ${pillStyles.compact}`}
                  >
                    <span>Open Timeline</span>
                    <span aria-hidden="true">↗</span>
                  </Link>
                </div>
                <div className={styles.cadenceGrid}>
                  <MiniHistogram title="Day of week" data={activeWeekdayStats} />
                  <MiniHistogram title="Month" data={activeMonthStats} />
                </div>
              </section>
            ) : null}
            <ExploreArchiveGaps gaps={stats.archiveGaps} dateRange={stats.dateRange} />
          </StatGroup>

          <StatGroup
            id="how-you-shoot"
            title="Shooting settings"
            actions={renderScopeFilterControls("Settings")}
          >
            {activeTechnicalFacets.map(renderNumericFacet)}
            {stats.technicalRelationships ? (
              <section className={`${styles.section} ${styles.sectionWide}`}>
                <div className={styles.sectionHeader}>
                  <Heading level={2} as="h3">
                    Settings relationships
                  </Heading>
                  <Caption as="span">
                    Based on {filteredTechnicalRelationships!.total.toLocaleString("en")} photos
                    with focal length, aperture, and ISO
                  </Caption>
                </div>
                <TechnicalHeatmaps data={filteredTechnicalRelationships!} layout="tri-grid" />
              </section>
            ) : null}
          </StatGroup>

          <StatGroup
            id="where-you-shoot"
            title="Places"
            actions={
              <div className={styles.groupActionsStack}>
                <Link
                  href="/map"
                  className={`${pillStyles.base} ${pillStyles.ghost} ${pillStyles.compact}`}
                >
                  <span>Open Map</span>
                  <span aria-hidden="true">↗</span>
                </Link>
                <SegmentedToggle
                  size="compact"
                  options={[
                    { value: "map" as const, label: "Map" },
                    { value: "sankey" as const, label: "Sankey" },
                    { value: "bars" as const, label: "Bars" },
                  ]}
                  value={locationView}
                  onChange={setLocationView}
                  ariaLabel="Location chart view"
                />
              </div>
            }
          >
            <div
              className={[styles.fullWidthView, locationView === "map" ? "" : styles.hidden].join(
                " ",
              )}
            >
              <StatsWorldMapDeferred points={stats.mapPoints} />
            </div>
            {locationView === "sankey" && (
              <div className={styles.desktopOnly}>
                <SankeyChartDeferred
                  flow={stats.locationFlow}
                  emptyMessage="Not enough linked location data yet."
                  labelMaxLength={16}
                  minHeight={1400}
                />
              </div>
            )}
            <div
              className={[
                styles.responsiveBarView,
                locationView === "bars" ? "" : styles.desktopViewHidden,
              ].join(" ")}
            >
              <div className={styles.stackedBarGroups}>
                {placeBarFacets.map((facet) =>
                  renderStringFacet(
                    facet,
                    facet.data.length > WHOLE_PLACE_LIST && !expandedPlaces.includes(facet.facetId)
                      ? INITIAL_PLACES
                      : undefined,
                  ),
                )}
              </div>
            </div>
          </StatGroup>

          <StatGroup id="what-you-shoot-with" title="Cameras and lenses">
            {/* What is done with the kit comes first; the inventory of it is
                what a reader turns to afterwards to check a number, so it sits
                at the foot of the group rather than in front of everything. */}
            <ExploreGearSection gear={stats.gear} frames={visualSameness?.cameraFrames ?? []} />
            <section className={`${styles.section} ${styles.sectionWide}`}>
              <div className={styles.sectionHeader}>
                <Heading level={2} as="h3">
                  Every camera and lens
                </Heading>
                {/* Beside the chart it changes, not up in the group's header: a
                    control a screen away from its own chart is a control a
                    reader has to remember pressing. */}
                <SegmentedToggle
                  size="compact"
                  options={[
                    { value: "sankey" as const, label: "Sankey" },
                    { value: "bars" as const, label: "Bars" },
                  ]}
                  value={gearView}
                  onChange={setGearView}
                  ariaLabel="Gear chart view"
                />
              </div>
              {gearView === "sankey" && (
                <div className={styles.desktopOnly}>
                  <SankeyChartDeferred flow={stats.gearFlow} />
                </div>
              )}
              <div
                className={[
                  styles.responsiveBarView,
                  gearView === "bars" ? "" : styles.desktopViewHidden,
                ].join(" ")}
              >
                <div className={styles.stackedBarGroups}>
                  {gearFacets.map((facet) => renderStringFacet(facet))}
                </div>
              </div>
            </section>
          </StatGroup>

          <StatGroup id="framing" title="Framing">
            {framingFacets.map((facet) => (
              <ExploreFramingFacet key={facet.facetId} facet={facet} />
            ))}
          </StatGroup>

          {weatherCoverage > 0 ? (
            <StatGroup
              id="weather"
              title="Weather"
              description="Estimated hourly conditions near each photograph."
            >
              {weatherFacets.map((facet) => renderStringFacet(facet))}
              <section className={`${styles.section} ${styles.sectionWide}`}>
                <Caption as="div">
                  <a href="https://open-meteo.com/">Weather data by Open-Meteo</a>
                  {" · "}
                  <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
                  {" · "}ERA5 and ECMWF IFS
                </Caption>
              </section>
            </StatGroup>
          ) : null}
          <ExploreColourSection stats={stats} />
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default ExploreScreen;
