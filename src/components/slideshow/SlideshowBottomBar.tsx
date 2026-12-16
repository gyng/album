import { useDisplayTime } from "./useDisplayTime";
import { Icon } from "../ui/Icon";
import { mergeCssModuleStyles } from "../../util/mergeCssModuleStyles";
import React from "react";
import sharedStyles from "./SlideshowShared.module.css";
import localStyles from "./SlideshowBottomBar.module.css";
import { MapDeferred } from "../MapDeferred";
import { RandomPhotoRow } from "../search/api";
import { DetailsAlignment } from "../../util/slideshowUrl";
import {
  describeRemix,
  getRemixSwatchRgb,
  getTimeAffinityScore,
  RemixStrategy,
} from "../../util/slideshowAmbient";
import {
  extractRowCoords,
  extractRowDate,
  extractRowRelativeTimestamp,
} from "../../util/extractExifFromDb";
import { getGeocodeLabel } from "../../util/geocode";
import { getRelativeTimeString } from "../../util/time";

const styles = mergeCssModuleStyles(
  sharedStyles,
  localStyles,
  [
    "bottomBarStack",
    "clock",
    "date",
    "descriptionCell",
    "details",
    "detailsAffinity",
    "detailsRow",
    "displaySetting",
    "displaySettingActive",
    "mapContainer",
    "remixSwatch",
    "slideClock",
    "slideMap",
    "time",
  ],
  ["bottomBarStack"],
);

// Stable references for the slide map's style props so the memoised MMap can
// skip re-rendering when only the coordinates are unchanged.
const SLIDE_MAP_STYLE = { inlineSize: "100%", blockSize: "100%" } as const;
const SLIDE_MARKER_STYLE = { color: "var(--c-danger)" } as const;

// Both overlay copies redraw during a drag. Reuse ICU formatters rather than
// rebuilding them through Date.toLocale* on every frame, even for hidden chrome.
const PHOTO_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  year: "numeric",
  month: "long",
});
const CLOCK_TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  hour: "numeric",
  minute: "numeric",
  hour12: false,
});
const CLOCK_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  year: "numeric",
  month: "long",
  day: "numeric",
});

const REMIX_STRATEGY_LABEL: Record<RemixStrategy, string> = {
  "same-album": "from this album",
  "same-year": "from the same year",
  "same-decade": "from the same decade",
  "same-region": "from the same region",
  "same-country": "from the same country",
  "same-city": "from the same city",
  "same-day-of-year": "from this exact date, other years",
  "dominant-colour": "sharing this colour",
  anniversary: "from this week, other years",
  proximity: "shot nearby",
  "golden-hour": "shot at golden hour",
  juxtapose: "deliberately juxtaposed",
  "shared-camera": "shot through the same lens",
  similar: "semantically similar",
  random: "picked at random",
};

// Cosine similarity from EmbeddingGemma 2 is almost always in [0, 1] for normalised image
// embeddings, but the contract isn't strictly bounded — clamp before rounding
// so a stray negative score can't render as "105% distance".
const clampPercent = (value: number): number => Math.max(0, Math.min(100, Math.round(value * 100)));

// The slide's bottom overlay: per-photo descriptions + slide-level chrome
// (map, clock, remix badge). Dual-rendered so mix-blend-mode applies to the
// map only while the text keeps its drop-shadow (see the layer comments below).
export type SlideshowBottomBarProps = {
  // Seed photo plus any remix companions, in render order.
  slidePhotos: RandomPhotoRow[];
  showDetails: boolean;
  showMap: boolean;
  showClock: boolean;
  timeAware: boolean;
  detailsAlignment: DetailsAlignment;
  remixStrategy: RemixStrategy | null;
  remixVectorScore: number | null;
};

function SlideClock({ visible }: { visible: boolean }) {
  const time = useDisplayTime(visible ? "minute" : null);
  return (
    <div
      className={[
        styles.clock,
        styles.displaySetting,
        visible ? styles.displaySettingActive : "",
      ].join(" ")}
    >
      <div className={styles.time}>{time !== null ? CLOCK_TIME_FORMAT.format(time) : null}</div>
      <div className={styles.date}>{time !== null ? CLOCK_DATE_FORMAT.format(time) : null}</div>
    </div>
  );
}

function RecentAge({ timestamp }: { timestamp: number }) {
  useDisplayTime("second");
  return relativeLabel(timestamp);
}

function relativeLabel(timestamp: number) {
  const label = getRelativeTimeString(timestamp);
  return label ? `${label} · ` : null;
}

export const SlideshowBottomBar = React.memo(function SlideshowBottomBar(
  props: SlideshowBottomBarProps,
) {
  const { slidePhotos, remixStrategy } = props;

  // Per-photo metadata for the whole slide (seed + any remix companions).
  const slidePhotoMeta = React.useMemo(
    () =>
      slidePhotos.map((photo) => ({
        path: photo.path,
        date: extractRowDate(photo),
        captureTimestamp: extractRowRelativeTimestamp(photo),
        geocode: getGeocodeLabel(photo.geocode),
        coords: extractRowCoords(photo),
      })),
    [slidePhotos],
  );

  // Fresh database rows can change dates or coordinates at the same path.
  // The screen preserves row and array identity across unrelated updates.
  const allCoords = React.useMemo(
    () => slidePhotoMeta.map((m) => m.coords).filter((c): c is [number, number] => !!c),
    [slidePhotoMeta],
  );

  // Keep relative labels and time affinity current even when the clock is off.
  const minute = useDisplayTime(props.showDetails ? "minute" : null);

  // Per-photo description: geocode + date + (optionally) the time-affinity row.
  // No chrome (map / clock / strategy badge) — those are slide-level, below.
  const renderPhotoDescription = (meta: (typeof slidePhotoMeta)[number]) => {
    const photoDate = meta.date;
    const photoGeocode = meta.geocode;
    const timestamp = meta.captureTimestamp;
    // Only a capture within this minute or an adjacent minute can
    // need second-by-second updates before the next minute tick.
    const recent =
      minute !== null &&
      timestamp !== null &&
      timestamp >= minute - 60000 &&
      timestamp < minute + 120000;

    return (
      <div
        className={[
          styles.details,
          styles.displaySetting,
          props.showDetails ? styles.displaySettingActive : "",
        ].join(" ")}
      >
        {photoGeocode ? (
          <div className={styles.detailsRow}>{photoGeocode}</div>
        ) : (
          <div className={styles.detailsRow}>&nbsp;</div>
        )}

        {photoDate ? (
          <div className={styles.detailsRow}>
            {timestamp === null ? null : recent ? (
              <RecentAge timestamp={timestamp} />
            ) : (
              relativeLabel(timestamp)
            )}
            {PHOTO_DATE_FORMAT.format(photoDate)}
          </div>
        ) : (
          <div className={styles.detailsRow}>&nbsp;</div>
        )}

        {props.timeAware && photoDate ? (
          <div className={[styles.detailsRow, styles.detailsAffinity].join(" ")}>
            <Icon kind="sunrise" /> {Math.round(getTimeAffinityScore(photoDate) * 100)}% match
          </div>
        ) : null}
      </div>
    );
  };

  // Keep the layout slot in both copies. Mount WebGL only in the blend layer
  // while the map is enabled, so turning it off releases the canvas.
  const slideMap = React.useMemo(() => {
    if (allCoords.length === 0) return null;
    return (
      <div
        className={[
          styles.mapContainer,
          styles.displaySetting,
          props.showMap ? styles.displaySettingActive : "",
        ].join(" ")}
      >
        {props.showMap ? (
          <MapDeferred
            coordinates={allCoords.length === 1 ? allCoords[0]! : allCoords}
            attribution={false}
            details={false}
            style={SLIDE_MAP_STYLE}
            mapStyle="trace"
            projection="vertical-perspective"
            markerStyle={SLIDE_MARKER_STYLE}
          />
        ) : null}
      </div>
    );
  }, [allCoords, props.showMap]);

  // Clock zone, optionally with the remix strategy badge above the time/date.
  const renderSlideClock = () => {
    const isRemix = slidePhotos.length > 1;
    const remixDescriptor =
      isRemix && remixStrategy ? describeRemix(remixStrategy, slidePhotos) : null;
    const remixSwatch =
      isRemix && remixStrategy ? getRemixSwatchRgb(remixStrategy, slidePhotos) : null;
    const vectorScoreLabel =
      isRemix &&
      (remixStrategy === "similar" || remixStrategy === "juxtapose") &&
      props.remixVectorScore !== null
        ? remixStrategy === "similar"
          ? `${clampPercent(props.remixVectorScore)}% match`
          : // For juxtapose the cosine is low; surface it as a "distance"
            // reading so the framing matches the strategy intent.
            `${clampPercent(1 - props.remixVectorScore)}% distance`
        : null;
    return (
      <>
        {isRemix && remixStrategy ? (
          <div className={[styles.detailsRow, styles.detailsAffinity].join(" ")}>
            ◫ Remix · {slidePhotos.length} photos {REMIX_STRATEGY_LABEL[remixStrategy]}
            {remixSwatch ? (
              <>
                {" "}
                <span
                  data-colour-swatch
                  className={styles.remixSwatch}
                  aria-hidden="true"
                  style={{
                    backgroundColor: `rgb(${remixSwatch[0]}, ${remixSwatch[1]}, ${remixSwatch[2]})`,
                  }}
                />
              </>
            ) : null}
            {remixDescriptor ? ` · ${remixDescriptor}` : ""}
            {vectorScoreLabel ? ` · ${vectorScoreLabel}` : ""}
          </div>
        ) : null}

        <SlideClock visible={props.showClock} />
      </>
    );
  };

  // Compute each caption and remix descriptor once for the two layout copies.
  const descriptions = slidePhotoMeta.map(renderPhotoDescription);
  const clock = renderSlideClock();

  // Dual-rendered stack. Both copies share the same fixed position and layout
  // (every grid-area present) so they overlay pixel-for-pixel. Layer 1 has
  // mix-blend-mode: screen and shows ONLY the map (other cells hidden but still
  // occupying layout); Layer 2 has no blending and shows the text/clock with
  // their full text-shadow. Net: map blends with the photo, text stays sharp.
  return (
    <>
      {[true, false].map((isMapLayer) => (
        <div
          key={isMapLayer ? "map" : "text"}
          className={styles.bottomBarStack}
          data-count={slidePhotos.length}
          data-align={props.detailsAlignment}
          style={isMapLayer ? { mixBlendMode: "screen" } : undefined}
        >
          <div
            className={styles.slideMap}
            style={{
              gridArea: "map",
              visibility: isMapLayer ? "visible" : "hidden",
            }}
          >
            {isMapLayer ? slideMap : slideMap && <div className={styles.mapContainer} />}
          </div>
          {slidePhotos.map((photo, idx) => (
            <div
              key={`${photo.path}-${idx}`}
              className={styles.descriptionCell}
              style={{
                gridArea: `desc${idx}`,
                visibility: isMapLayer ? "hidden" : "visible",
              }}
            >
              {/* invariant: slidePhotoMeta is derived from slidePhotos, so indices align */}
              {descriptions[idx]}
            </div>
          ))}
          <div
            className={styles.slideClock}
            style={{
              gridArea: "clock",
              visibility: isMapLayer ? "hidden" : "visible",
            }}
          >
            {clock}
          </div>
        </div>
      ))}
    </>
  );
});
