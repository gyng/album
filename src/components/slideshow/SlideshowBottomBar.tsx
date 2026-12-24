import { useDisplayTime } from "./useDisplayTime";
import { Icon } from "../ui/Icon";
import { mergeCssModuleStyles } from "../../util/mergeCssModuleStyles";
import React from "react";
import sharedStyles from "./SlideshowShared.module.css";
import localStyles from "./SlideshowBottomBar.module.css";
import { MapDeferred } from "../MapDeferred";
import { RandomPhotoRow } from "../search/api";
import {
  type ClockFormat,
  type ClockNotches,
  formatClockTime,
  type MapLook,
  type OverlayPiece,
  type OverlayPosition,
  type SlideshowOverlaySettings,
} from "../../util/slideshowOverlay";
import type { MapStyleName } from "../../util/mapStyles";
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
    "badge",
    "bottomBarStack",
    "captions",
    "date",
    "descriptionCell",
    "detailsAffinity",
    "detailsRow",
    "dial",
    "edge",
    "face",
    "faceShade",
    "hand",
    "handEdge",
    "half",
    "cell",
    "mapContainer",
    "remixSwatch",
    "slideMap",
    "slot",
    "slots",
    "pair",
    "takenTime",
    "tick",
    "time",
  ],
  ["bottomBarStack"],
);

// A stable reference for the slide map's style prop, so the memoised MMap can
// skip re-rendering when only the coordinates are unchanged.
const SLIDE_MAP_STYLE = { inlineSize: "100%", blockSize: "100%" } as const;

// The overlay redraws during a drag. Reuse ICU formatters rather than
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
const TAKEN_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  year: "numeric",
  month: "long",
  day: "numeric",
});
const CLOCK_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  year: "numeric",
  month: "long",
  day: "numeric",
});

const MAP_LOOK_STYLE: Record<MapLook, MapStyleName> = {
  glass: "trace-glass",
  line: "trace",
  water: "trace-water",
  region: "trace-region",
};
/** Land and sea are only a shape from far enough away. */
const REGION_ZOOM = 6.6;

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

// What stands on the photograph: a description for each one on the slide, and
// the map, clock and remix badge for the slide as a whole. Each goes to one of
// six places, and those sent to the same place stack there.
export type SlideshowBottomBarProps = {
  // Seed photo plus any remix companions, in render order.
  slidePhotos: RandomPhotoRow[];
  overlay: SlideshowOverlaySettings;
  timeAware: boolean;
  remixStrategy: RemixStrategy | null;
  remixVectorScore: number | null;
};

const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);
const NOTCHES: Record<ClockNotches, number[]> = {
  all: MINUTES,
  hours: MINUTES.filter((minute) => minute % 5 === 0),
  quarters: MINUTES.filter((minute) => minute % 15 === 0),
  none: [],
};

const HANDS = [
  { hand: "hour", from: 106, to: 54 },
  { hand: "minute", from: 110, to: 26 },
  { hand: "second", from: 116, to: 18 },
] as const;

function ClockFace({
  time,
  seconds,
  notches,
}: {
  time: number;
  seconds: boolean;
  notches: ClockNotches;
}) {
  const now = new Date(time);
  const minutes = now.getMinutes();
  const turned = {
    hour: (now.getHours() % 12) * 30 + minutes / 2,
    minute: minutes * 6,
    second: now.getSeconds() * 6,
  };
  return (
    <svg
      className={styles.face}
      viewBox="0 0 200 200"
      role="img"
      aria-label={CLOCK_TIME_FORMAT.format(time)}
    >
      {/* Over the map as well: at full strength its roads hide the hands. */}
      <circle className={styles.faceShade} cx="100" cy="100" r="99" />
      {NOTCHES[notches].map((minute) => (
        <line
          key={minute}
          className={styles.tick}
          data-hour={minute % 5 === 0}
          x1="100"
          x2="100"
          y1="3"
          y2={minute % 5 === 0 ? 11 : 7}
          transform={`rotate(${minute * 6} 100 100)`}
        />
      ))}
      {HANDS.filter(({ hand }) => seconds || hand !== "second").map(({ hand, from, to }) => (
        <g key={hand} data-hand={hand} transform={`rotate(${turned[hand]} 100 100)`}>
          <line className={styles.handEdge} x1="100" x2="100" y1={from} y2={to} />
          <line className={styles.hand} x1="100" x2="100" y1={from} y2={to} />
        </g>
      ))}
    </svg>
  );
}

/**
 * Geist Pixel is the one face here without figures of equal width: set plainly,
 * the time shifts about as it changes. Each digit gets a cell of its own instead.
 */
function Figures({
  time,
  format,
  seconds,
  cells,
}: {
  time: Date;
  format: ClockFormat;
  seconds: boolean;
  cells: boolean;
}) {
  const { figures, half } = formatClockTime(time, format, seconds);
  return (
    <>
      {cells
        ? Array.from(figures, (figure, place) => (
            // oxlint-disable-next-line react/no-array-index-key -- a cell is its place
            <span key={place} {...(/\d/.test(figure) ? { className: styles.cell } : {})}>
              {figure}
            </span>
          ))
        : figures}
      {half ? <span className={styles.half}> {half}</span> : null}
    </>
  );
}

function SlideClock({
  kind,
  format,
  seconds,
  cells,
  notches,
  taken,
  children,
}: {
  kind: "dial" | "digital" | "analog" | "taken";
  format: ClockFormat;
  seconds: boolean;
  cells: boolean;
  notches: ClockNotches;
  /** When the photograph was taken, by the clock on the wall there. */
  taken: Date | null;
  /** The map, inside a dial. */
  children?: React.ReactNode;
}) {
  const time = useDisplayTime(seconds ? "second" : "minute");
  if (time === null) return null;
  const date = <div className={styles.date}>{CLOCK_DATE_FORMAT.format(time)}</div>;
  if (kind === "dial" || kind === "analog") {
    return (
      <div>
        <div className={styles.dial}>
          {children}
          <ClockFace time={time} seconds={seconds} notches={notches} />
        </div>
        {date}
      </div>
    );
  }
  const now = (
    <div>
      <div className={styles.time}>
        <Figures time={new Date(time)} format={format} seconds={seconds} cells={cells} />
      </div>
      {date}
    </div>
  );
  if (kind === "digital" || taken === null) return now;
  return (
    <div className={styles.pair}>
      {now}
      <div>
        <div className={[styles.time, styles.takenTime].join(" ")}>
          <Figures time={taken} format={format} seconds={false} cells={cells} />
        </div>
        <div className={styles.date}>{TAKEN_DATE_FORMAT.format(taken)}</div>
      </div>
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
  const { slidePhotos, remixStrategy, overlay } = props;
  const isRemix = slidePhotos.length > 1;
  const showPlace = overlay.details === "place" || overlay.details === "full";
  const showDate = overlay.details === "date" || overlay.details === "full";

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
  const minute = useDisplayTime(showDate ? "minute" : null);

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
      <div>
        {/* A blank line, so captions side by side keep level. */}
        {showPlace ? <div className={styles.detailsRow}>{photoGeocode || "\u00a0"}</div> : null}

        {!showDate ? null : photoDate ? (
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

        {showDate && props.timeAware && photoDate ? (
          <div className={[styles.detailsRow, styles.detailsAffinity].join(" ")}>
            <Icon kind="sunrise" /> {Math.round(getTimeAffinityScore(photoDate) * 100)}% match
          </div>
        ) : null}
      </div>
    );
  };

  const slideMap = React.useMemo(() => {
    if (allCoords.length === 0 || overlay.map === "off") return null;
    return (
      <div className={styles.slideMap}>
        <div
          className={styles.mapContainer}
          data-shape={overlay.clock === "dial" && overlay.map === "square" ? "round" : overlay.map}
        >
          <MapDeferred
            coordinates={allCoords.length === 1 ? allCoords[0]! : allCoords}
            attribution={false}
            details={false}
            style={SLIDE_MAP_STYLE}
            mapStyle={MAP_LOOK_STYLE[overlay.mapStyle]}
            projection="vertical-perspective"
            markers={false}
            {...(overlay.mapStyle === "region" ? { zoom: REGION_ZOOM } : {})}
          />
        </div>
      </div>
    );
  }, [allCoords, overlay.map, overlay.mapStyle, overlay.clock]);

  const renderBadge = () => {
    if (!isRemix || !remixStrategy) return null;
    const remixDescriptor = describeRemix(remixStrategy, slidePhotos);
    const remixSwatch = getRemixSwatchRgb(remixStrategy, slidePhotos);
    const vectorScoreLabel =
      (remixStrategy === "similar" || remixStrategy === "juxtapose") &&
      props.remixVectorScore !== null
        ? remixStrategy === "similar"
          ? `${clampPercent(props.remixVectorScore)}% match`
          : // For juxtapose the cosine is low; surface it as a "distance"
            // reading so the framing matches the strategy intent.
            `${clampPercent(1 - props.remixVectorScore)}% distance`
        : null;
    return (
      <div className={styles.badge}>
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
      </div>
    );
  };

  // Several photographs caption their own panes; one captions the slide.
  const descriptions = overlay.details === "off" ? [] : slidePhotoMeta.map(renderPhotoDescription);
  const taken = isRemix ? null : (slidePhotoMeta[0]?.date ?? null);
  const clock = {
    format: overlay.clockFormat,
    seconds: overlay.clockSeconds === "on",
    notches: overlay.clockNotches,
    cells: overlay.clockFont.startsWith("pixel"),
  };
  const dialOnMap = overlay.clock === "dial" && overlay.map !== "off";
  const pieces: { key: OverlayPiece; at: OverlayPosition; node: React.ReactNode }[] = [];
  if (dialOnMap) {
    pieces.push({
      key: "map",
      at: overlay.mapPosition,
      node: (
        <SlideClock kind="dial" taken={taken} {...clock}>
          {slideMap}
        </SlideClock>
      ),
    });
  } else if (slideMap) {
    pieces.push({ key: "map", at: overlay.mapPosition, node: slideMap });
  }
  if (!isRemix && descriptions.length > 0) {
    pieces.push({ key: "details", at: overlay.detailsPosition, node: descriptions[0] });
  }
  if (overlay.clock !== "off" && !dialOnMap) {
    pieces.push({
      key: "clock",
      at: overlay.clockPosition,
      node: <SlideClock kind={overlay.clock} taken={taken} {...clock} />,
    });
  }
  const rank = overlay.order.split("-");
  pieces.sort((a, b) => rank.indexOf(a.key) - rank.indexOf(b.key));

  const slots = (edge: "top" | "bottom") => {
    const places = ([`${edge}-left`, edge, `${edge}-right`] as OverlayPosition[]).map((at) => ({
      at,
      here: pieces.filter((piece) => piece.at === at),
    }));
    if (places.every(({ here }) => here.length === 0)) return null;
    return (
      <div className={styles.slots}>
        {places.map(({ at, here }) =>
          here.length === 0 ? null : (
            <div key={at} className={styles.slot} data-at={at}>
              {here.map((piece) => (
                <React.Fragment key={piece.key}>{piece.node}</React.Fragment>
              ))}
            </div>
          ),
        )}
      </div>
    );
  };

  const captionsAt = overlay.detailsPosition.startsWith("top") ? "top" : "bottom";
  const captions =
    isRemix && descriptions.length > 0 ? (
      <div
        className={styles.captions}
        data-count={slidePhotos.length}
        data-at={overlay.detailsPosition}
      >
        {slidePhotos.map((photo, idx) => (
          <div key={`${photo.path}-${idx}`} className={styles.descriptionCell}>
            {/* invariant: slidePhotoMeta is derived from slidePhotos, so indices align */}
            {descriptions[idx]}
          </div>
        ))}
      </div>
    ) : null;
  // Four panes are two rows, so their captions take the height between the edges.
  const between = slidePhotos.length === 4 ? captions : null;
  const badge = renderBadge();
  const top = slots("top");
  const bottom = slots("bottom");
  const topCaptions = between === null && captionsAt === "top" ? captions : null;
  const bottomCaptions = between === null && captionsAt === "bottom" ? captions : null;

  return (
    <div
      className={styles.bottomBarStack}
      data-count={slidePhotos.length}
      data-clock-font={overlay.clockFont}
      data-text-font={overlay.textFont}
      data-top={Boolean(top ?? topCaptions ?? (captionsAt === "top" ? between : null))}
      data-bottom={Boolean(bottom ?? badge ?? bottomCaptions ?? between)}
    >
      <div className={styles.edge}>
        {top}
        {topCaptions}
      </div>
      {between}
      <div className={styles.edge} data-bare={bottom === null}>
        {bottomCaptions}
        {badge}
        {bottom}
      </div>
    </div>
  );
});
