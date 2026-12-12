import { executeDatabase } from "../database/databaseExecution";
import { yieldToBrowser } from "../../util/yieldToBrowser";
import { METADATA_FACETS, weatherFacetValue } from "../../util/metadataFacets";
import { hashSeed, mulberry32 } from "../../util/seededRandom";
import { weatherCondition } from "../../util/weather";
import { Database } from "@sqlite.org/sqlite-wasm";
import { matchTimelineMoment, withMoment } from "../../util/clipTimelineMatch";
import { SearchResultRow } from "./searchTypes";
import { RGB, deltaE, rgbToLab, parseColorPalette } from "../../util/colorDistance";
import {
  clipPathOf,
  collapseSceneRanking,
  isPathOrClipAllowed,
  sceneSecondsOf,
} from "../../util/videoScenePath";
import { SearchFacetSelection } from "../../util/searchFacets";
import { SimilarityOrder } from "./searchUtils";
import {
  APERTURE_FACET,
  CAMERA_FACET,
  CITY_FACET,
  FOCAL_LENGTH_35MM_FACET,
  FOCAL_LENGTH_ACTUAL_FACET,
  HOUR_FACET,
  ISO_FACET,
  LENS_FACET,
  LOCATION_FACET,
  REGION_FACET,
  SUBREGION_FACET,
  YEAR_FACET,
} from "../../util/photoBuckets";
import type { Exif } from "../../services/types";
import { photoGameCaption, type PhotoGamePhoto } from "../../util/photoGames";
import {
  getGeocodeLabel,
  getGeocodeCity,
  getGeocodeCountry,
  getGeocodeRegion,
  getGeocodeSubregion,
} from "../../util/geocode";

export type PaginatedSearchResult = {
  data: SearchResultRow[];
  next?: number | undefined;
  prev?: number | undefined;
  query?: string | undefined;
};

type SearchDatabase = Database;

const isMissingEmbeddingsTableError = (err: unknown): boolean => {
  return err instanceof Error && err.message.toLowerCase().includes("no such table: embeddings");
};

type EmbeddingVector = number[] | Float32Array;

type EmbeddingRow = {
  path: string;
  model_id: string;
  embedding_dim: number;
  embedding: EmbeddingVector;
};

type RankedVectorResult = {
  path: string;
  similarity: number;
};

type RankedKeywordResult = {
  path: string;
  bm25: number;
};

type RankedHybridResult = {
  path: string;
  similarity?: number;
  bm25?: number;
  rrfScore: number;
};

type RankedColorResult = {
  path: string;
  score: number;
  rawDist: number;
  matchingColor: [number, number, number];
};

const DEFAULT_EMBEDDING_MODEL_ID = "google/embeddinggemma-2";
// Text, drawings and archive photos now share one embedding space.
const PREFERRED_EMBEDDING_MODEL_ID = DEFAULT_EMBEDDING_MODEL_ID;
const RECIPROCAL_RANK_FUSION_K = 60;

const IMAGE_COLUMNS = [
  "path",
  "album_relative_path",
  "filename",
  "geocode",
  "exif",
  "tags",
  "colors",
  "alt_text",
  "subject",
] as const;

const IMAGE_COLUMN_SELECTS = IMAGE_COLUMNS.map((column) => `images.${column}`);

// Videos are indexed through an extracted poster frame, so their rows are shaped
// exactly like a photo's and every existing query returns them unchanged. Only
// `metadata.media_kind` tells the two apart, and it is looked up separately
// rather than joined into each result query: the columns are absent from
// databases built before videos were indexed, and a missing column fails the
// whole query — which would take the search page down rather than merely drop a
// badge. One indexed lookup per page of results is not measurable next to the
// FTS query it follows.
const MEDIA_KIND_VIDEO = "video";
const mediaColumnsCache = new WeakMap<object, boolean>();

const hasMediaColumns = (db: Database): boolean => {
  const cached = mediaColumnsCache.get(db);
  if (cached !== undefined) {
    return cached;
  }
  let has = false;
  try {
    db.exec({
      sql: "SELECT 1 FROM pragma_table_info('metadata') WHERE name = 'media_kind' LIMIT 1",
      returnValue: "resultRows",
      callback: () => {
        has = true;
      },
    });
  } catch {
    has = false;
  }
  mediaColumnsCache.set(db, has);
  return has;
};

/**
 * Drop the per-minute scene rows of a clip.
 *
 * Scenes are in `images` so that a semantic hit on a moment can be hydrated into
 * a result, but they are not photographs: a twenty-minute clip would otherwise
 * put twenty near-identical stills into the slideshow's shuffle, a memory strip
 * or the random pool. Searches keep them (collapsed to one per clip); everything
 * that presents pictures for their own sake does not.
 */
const withoutScenes = <T extends { path: string }>(rows: T[]): T[] =>
  rows.filter((row) => sceneSecondsOf(row.path) === undefined);

/** Mark the rows that are videos, leaving photos exactly as they were. */
const attachMediaMetadata = async <T extends { path: string }>(
  database: Database,
  rows: T[],
): Promise<T[]> => {
  if (rows.length === 0 || !hasMediaColumns(database)) {
    return rows;
  }

  try {
    const zoneColumn = searchMetadataColumns(database).has("tz_offset") ? ", tz_offset" : "";
    const result = await exec(
      database,
      `SELECT path, media_kind, duration_seconds, iso8601, lat_deg, lng_deg${zoneColumn} FROM metadata
        WHERE path IN (${rows.map(() => "?").join(", ")})`,
      rows.map((row) => row.path),
    );

    const byPath = new Map(
      (result.data as unknown as any[][]).map((row) => [
        String(row[0]),
        {
          mediaKind: row[1] as string | null,
          durationSeconds: row[2] as number | null,
          capturedAtLocal: row[3] as string | null,
          latDeg: row[4] as number | null,
          lngDeg: row[5] as number | null,
          captureOffset: row[6] as string | null,
        },
      ]),
    );

    return rows.map((row) => {
      const media = byPath.get(row.path);
      if (!media) return row;
      const zone = media.captureOffset ? { captureOffset: media.captureOffset } : null;
      if (media.mediaKind !== MEDIA_KIND_VIDEO) return zone ? { ...row, ...zone } : row;
      return {
        ...row,
        ...zone,
        mediaKind: media.mediaKind,
        ...(typeof media.durationSeconds === "number"
          ? { durationSeconds: media.durationSeconds }
          : {}),
        // A clip's EXIF text is empty, so its wall clock and place travel with
        // the row; `extractRowDate`/`extractRowCoords` read them.
        ...(typeof media.capturedAtLocal === "string" && media.capturedAtLocal
          ? { capturedAtLocal: media.capturedAtLocal }
          : {}),
        ...(typeof media.latDeg === "number" && typeof media.lngDeg === "number"
          ? { latDeg: media.latDeg, lngDeg: media.lngDeg }
          : {}),
      };
    });
  } catch (err) {
    // A badge is not worth failing a search over.
    console.error("Failed to read media kinds", err);
    return rows;
  }
};

/**
 * Point a keyword hit on a clip at the moment the words are in. The clip's
 * timeline is searchable text, so a phrase said forty seconds in finds the
 * clip; without this the result opened it at its first frame.
 */
const attachTimelineMoments = async <
  T extends { path: string; mediaKind?: string | undefined; album_relative_path: string },
>(
  database: Database,
  rows: T[],
  query: string,
): Promise<T[]> => {
  const clips = rows.filter((row) => row.mediaKind === MEDIA_KIND_VIDEO);
  if (clips.length === 0 || !searchMetadataColumns(database).has("timeline_json")) {
    return rows;
  }

  try {
    const result = await exec(
      database,
      `SELECT path, timeline_json FROM metadata
        WHERE timeline_json IS NOT NULL AND path IN (${clips.map(() => "?").join(", ")})`,
      clips.map((row) => row.path),
    );
    const timelines = new Map(
      (result.data as unknown as any[][]).map((row) => [String(row[0]), row[1] as string | null]),
    );
    return rows.map((row) => {
      const moment = matchTimelineMoment(timelines.get(row.path), query);
      return moment
        ? {
            ...row,
            album_relative_path: withMoment(row.album_relative_path, moment.start),
            momentSeconds: moment.start,
          }
        : row;
    });
  } catch (err) {
    // A deep link is not worth failing a search over.
    console.error("Failed to read clip timelines", err);
    return rows;
  }
};

const EXIF_DATE_SQL = `CASE
  WHEN instr(images.exif, 'DateTimeOriginal:') > 0 THEN replace(
    substr(
      trim(
        substr(
          images.exif,
          instr(images.exif, 'DateTimeOriginal:') + length('DateTimeOriginal:')
        )
      ),
      1,
      10
    ),
    ':',
    '-'
  )
  ELSE ''
END`;

const NORMALIZED_IMAGE_DATE_SQL = `COALESCE(
  NULLIF(substr(NULLIF(m.iso8601, ''), 1, 10), ''),
  ${EXIF_DATE_SQL}
)`;

const buildExifFieldSql = (fieldName: string): string => {
  const start = `instr(images.exif, '${fieldName}:') + length('${fieldName}:')`;
  const tail = `substr(images.exif, ${start})`;
  const newlineIndex = `instr(${tail}, char(10))`;
  return `CASE
    WHEN instr(images.exif, '${fieldName}:') > 0 THEN trim(
      substr(
        ${tail},
        1,
        CASE
          WHEN ${newlineIndex} > 0 THEN ${newlineIndex} - 1
          ELSE length(${tail})
        END
      )
    )
    ELSE ''
  END`;
};

const FACET_FIELD_SQL_BY_ID: Record<string, string> = {
  [FOCAL_LENGTH_35MM_FACET.id]: buildExifFieldSql("EXIF FocalLengthIn35mmFilm"),
  [FOCAL_LENGTH_ACTUAL_FACET.id]: buildExifFieldSql("EXIF FocalLength"),
  [APERTURE_FACET.id]: buildExifFieldSql("EXIF FNumber"),
  [ISO_FACET.id]: buildExifFieldSql("EXIF ISOSpeedRatings"),
};

const EXIF_DATETIME_SQL = buildExifFieldSql("EXIF DateTimeOriginal");
const EXIF_OFFSET_SQL = buildExifFieldSql("EXIF OffsetTime");
// DateTimeOriginal is camera-local wall time, so the local hour is read straight
// from the string ("YYYY:MM:DD HH:MM:SS" → substr positions 12-13). No offset
// arithmetic. Mirrors the JS HOUR_FACET: the hour is only returned when BOTH
// DateTimeOriginal and OffsetTime are present (older bodies without OffsetTime
// store unreliable times), otherwise NULL — so undated photos are excluded
// rather than matching the 00:00 bucket.
const LOCAL_HOUR_SQL = `CASE
  WHEN NULLIF(${EXIF_OFFSET_SQL}, '') IS NULL OR NULLIF(${EXIF_DATETIME_SQL}, '') IS NULL THEN NULL
  ELSE CAST(substr(${EXIF_DATETIME_SQL}, 12, 2) AS INTEGER)
END`;

const SEARCHABLE_NUMERIC_FACETS = [
  FOCAL_LENGTH_35MM_FACET,
  FOCAL_LENGTH_ACTUAL_FACET,
  APERTURE_FACET,
  ISO_FACET,
  HOUR_FACET,
] as const;

const SEARCHABLE_STRING_FACETS = [
  CAMERA_FACET,
  LENS_FACET,
  YEAR_FACET,
  LOCATION_FACET,
  REGION_FACET,
  SUBREGION_FACET,
  CITY_FACET,
] as const;

export type SearchFacetSectionData = {
  facetId: string;
  displayName: string;
  options: Array<{ value: string; count: number }>;
};

// Legacy fallback for DBs built before the structured geocode columns existed:
// matches the value on any line of the newline-joined blob, so city "Tokyo"
// also matches region "Tokyo". Superseded by buildGeocodeColumnClause below.
const buildGeocodeLineClause = (value: string) => ({
  sql: `(images.geocode LIKE ? OR images.geocode LIKE ?)`,
  bind: [`%\n${value}\n%`, `%\n${value}`],
});

// Precise geocode facets query the dedicated metadata columns, so a place only
// matches at the right admin level.
const GEOCODE_FACET_COLUMN: Record<string, string> = {
  [LOCATION_FACET.id]: "geo_country",
  [REGION_FACET.id]: "geo_region",
  [SUBREGION_FACET.id]: "geo_subregion",
  [CITY_FACET.id]: "geo_city",
};

const buildGeocodeColumnClause = (column: string, value: string) => ({
  // column is an internal allow-listed name from GEOCODE_FACET_COLUMN, never
  // user input; value is bound.
  sql: `images.path IN (SELECT path FROM metadata WHERE ${column} = ?)`,
  bind: [value],
});

// Cache the one-time schema probe per DB handle — old DBs lack the geo_* columns.
// Also serves as the "built by the fixed indexer" signal (the geo_* columns and
// the corrected tag counts ship together), so consumers can tell whether a DB's
// tag counts need the legacy off-by-one compensation.
const structuredGeocodeCache = new WeakMap<object, boolean>();
export const hasStructuredGeocode = (db: Database): boolean => {
  const cached = structuredGeocodeCache.get(db);
  if (cached !== undefined) {
    return cached;
  }
  let has = false;
  try {
    db.exec({
      sql: "SELECT 1 FROM pragma_table_info('metadata') WHERE name = 'geo_city' LIMIT 1",
      returnValue: "resultRows",
      callback: () => {
        has = true;
      },
    });
  } catch {
    has = false;
  }
  structuredGeocodeCache.set(db, has);
  return has;
};

const metadataColumnCache = new WeakMap<object, Set<string>>();
const searchMetadataColumns = (db: Database): Set<string> => {
  const cached = metadataColumnCache.get(db);
  if (cached) return cached;
  const columns = new Set<string>();
  for (const name of [
    "aspect_ratio",
    "orientation",
    "weather_json",
    "scene_of",
    "timeline_json",
    "tz_offset",
  ]) {
    try {
      db.exec({
        sql: `SELECT 1 FROM pragma_table_info('metadata') WHERE name = '${name}' LIMIT 1`,
        returnValue: "resultRows",
        callback: () => {
          columns.add(name);
        },
      });
    } catch {
      /* Older databases can still search their existing fields. */
    }
  }
  metadataColumnCache.set(db, columns);
  return columns;
};

const weatherJsonSql = "CASE WHEN json_valid(weather_json) THEN weather_json ELSE NULL END";
const weatherField = (name: string) => `json_extract(${weatherJsonSql}, '$.${name}')`;
const conditionCodes = new Map<string, number[]>();
for (let code = 0; code < 100; code++) {
  const label = weatherCondition(code);
  if (label === "Unknown") continue;
  conditionCodes.set(label, [...(conditionCodes.get(label) ?? []), code]);
}
const weatherConditionSql = `CASE ${[...conditionCodes].map(([label, codes]) => `WHEN ${weatherField("weather_code")} IN (${codes.join(",")}) THEN '${label}'`).join(" ")} ELSE 'Unknown' END`;
const weatherTemperatureSql = `CASE WHEN ${weatherField("temperature_2m")} IS NULL THEN NULL WHEN ${weatherField("temperature_2m")} < 0 THEN 'Below 0°C' WHEN ${weatherField("temperature_2m")} < 10 THEN '0–9°C' WHEN ${weatherField("temperature_2m")} < 20 THEN '10–19°C' WHEN ${weatherField("temperature_2m")} < 30 THEN '20–29°C' ELSE '30°C and above' END`;
const weatherCloudSql = `CASE WHEN ${weatherField("cloud_cover")} IS NULL THEN NULL WHEN ${weatherField("cloud_cover")} < 25 THEN '0–24%' WHEN ${weatherField("cloud_cover")} < 50 THEN '25–49%' WHEN ${weatherField("cloud_cover")} < 75 THEN '50–74%' ELSE '75–100%' END`;
const weatherPrecipitationSql = `CASE WHEN ${weatherField("precipitation")} IS NULL THEN NULL WHEN ${weatherField("precipitation")} > 0 THEN 'Precipitation' ELSE 'Dry' END`;
const METADATA_FACET_SQL: Record<string, { column: string; expression: string }> = {
  "aspect-ratio": { column: "aspect_ratio", expression: "aspect_ratio" },
  orientation: { column: "orientation", expression: "orientation" },
  "weather-condition": { column: "weather_json", expression: weatherConditionSql },
  "weather-temperature": { column: "weather_json", expression: weatherTemperatureSql },
  "weather-cloud": { column: "weather_json", expression: weatherCloudSql },
  "weather-precipitation": { column: "weather_json", expression: weatherPrecipitationSql },
};

const parseDbExifString = (raw: string): Exif => {
  if (!raw) {
    return {};
  }

  const values = Object.fromEntries(
    raw.split("\n").flatMap((line) => {
      const [key, ...rest] = line.split(":");
      const value = rest.join(":").trim();
      return key ? [[key.trim(), value]] : [];
    }),
  ) as Record<string, string>;

  const parseNumber = (value: string | undefined): number | undefined => {
    if (!value) {
      return undefined;
    }
    const numeric = Number.parseFloat(value);
    return Number.isFinite(numeric) ? numeric : undefined;
  };

  // Omit absent fields rather than assigning explicit undefined, so the parsed
  // object satisfies the optional-property contract of Exif.
  const focalLength = parseNumber(values["EXIF FocalLength"]);
  const focalLength35 = parseNumber(values["EXIF FocalLengthIn35mmFilm"]);
  const fNumber = parseNumber(values["EXIF FNumber"]);
  const exposureTime = parseNumber(values["EXIF ExposureTime"]);
  const iso = parseNumber(values["EXIF ISOSpeedRatings"]);

  return {
    ...(values["Image Make"] !== undefined ? { Make: values["Image Make"] } : {}),
    ...(values["Image Model"] !== undefined ? { Model: values["Image Model"] } : {}),
    ...(values["EXIF LensMake"] !== undefined ? { LensMake: values["EXIF LensMake"] } : {}),
    ...(values["EXIF LensModel"] !== undefined ? { LensModel: values["EXIF LensModel"] } : {}),
    ...(values["EXIF LensSpecification"] !== undefined
      ? { LensInfo: values["EXIF LensSpecification"] }
      : {}),
    ...(focalLength !== undefined ? { FocalLength: focalLength } : {}),
    ...(focalLength35 !== undefined ? { FocalLengthIn35mmFormat: focalLength35 } : {}),
    ...(fNumber !== undefined ? { FNumber: fNumber } : {}),
    ...(exposureTime !== undefined ? { ExposureTime: exposureTime } : {}),
    ...(iso !== undefined ? { ISO: iso } : {}),
    ...(values["EXIF DateTimeOriginal"] !== undefined
      ? { DateTimeOriginal: values["EXIF DateTimeOriginal"] }
      : {}),
    ...(values["EXIF OffsetTime"] !== undefined ? { OffsetTime: values["EXIF OffsetTime"] } : {}),
  };
};

const buildSingleFacetClause = (
  selection: SearchFacetSelection,
  hasGeocodeColumns: boolean,
  metadataColumns: Set<string>,
): { sql: string; bind: (string | number)[] } | null => {
  const metadataFacet = METADATA_FACET_SQL[selection.facetId];
  if (metadataFacet) {
    if (!metadataColumns.has(metadataFacet.column)) return { sql: "0", bind: [] };
    const weatherGuard =
      metadataFacet.column === "weather_json"
        ? `${weatherField("version")} = 1 AND ${weatherField("source")} = 'open-meteo' AND ${weatherField("model")} IN ('era5', 'ecmwf_ifs') AND ${weatherField("temperature_2m")} IS NOT NULL AND ${weatherField("weather_code")} IS NOT NULL AND `
        : "";
    return {
      sql: `images.path IN (SELECT path FROM metadata WHERE ${weatherGuard}(${metadataFacet.expression}) = ?)`,
      bind: [selection.value],
    };
  }

  if (selection.facetId === HOUR_FACET.id) {
    const bucket = HOUR_FACET.buckets.find((candidate) => candidate.label === selection.value);
    const [min, max] = bucket?.range ?? [];
    if (min == null || max == null) {
      return null;
    }

    return {
      sql: `${LOCAL_HOUR_SQL} >= ? AND ${LOCAL_HOUR_SQL} <= ?`,
      bind: [min, max],
    };
  }

  const numericFacet = SEARCHABLE_NUMERIC_FACETS.find((facet) => facet.id === selection.facetId);
  if (numericFacet) {
    const bucket = numericFacet.buckets.find((candidate) => candidate.label === selection.value);
    if (!bucket) {
      return null;
    }

    const fieldSql = FACET_FIELD_SQL_BY_ID[selection.facetId]!;
    const numericSql = `CAST(NULLIF(${fieldSql}, '') AS REAL)`;
    const [min, max] = bucket.range!;
    if (min == null) {
      return { sql: `${numericSql} <= ?`, bind: [max as number] };
    }
    if (max == null) {
      return { sql: `${numericSql} >= ?`, bind: [min] };
    }
    return { sql: `${numericSql} >= ? AND ${numericSql} <= ?`, bind: [min, max] };
  }

  const geocodeColumn = GEOCODE_FACET_COLUMN[selection.facetId];
  if (geocodeColumn) {
    return hasGeocodeColumns
      ? buildGeocodeColumnClause(geocodeColumn, selection.value)
      : buildGeocodeLineClause(selection.value);
  }

  if (selection.facetId === YEAR_FACET.id) {
    return {
      sql: `substr(${NORMALIZED_IMAGE_DATE_SQL}, 1, 4) = ?`,
      bind: [selection.value],
    };
  }

  if (selection.facetId === LENS_FACET.id) {
    return {
      sql: `images.exif LIKE ?`,
      bind: [`%EXIF LensModel:${selection.value}%`],
    };
  }

  if (selection.facetId === CAMERA_FACET.id) {
    const parts = selection.value.split(" ").filter(Boolean);
    const make = parts[0]!;
    const model = parts.slice(1).join(" ");
    const bind: (string | number)[] = [
      `%Image Model:${selection.value}%`,
      `%Image Make:${selection.value}%`,
    ];
    const clauses = ["images.exif LIKE ?", "images.exif LIKE ?"];
    if (model) {
      clauses.push("(images.exif LIKE ? AND images.exif LIKE ?)");
      bind.push(`%Image Make:${make}%`, `%Image Model:${model}%`);
    }
    return { sql: `(${clauses.join(" OR ")})`, bind };
  }

  return null;
};

/**
 * A clip's indexed moments inherit its place, weather and framing, but they are
 * for semantic search only (see `withoutScenes`): counted in facets, every
 * minute of a long clip was another photograph. Databases from before scenes
 * have no such rows, and no column to test.
 */
const notSceneSql = (metadataColumns: Set<string>): string =>
  metadataColumns.has("scene_of") ? "m.scene_of IS NULL" : "";

const buildFacetWhereClause = (
  selectedFacets: SearchFacetSelection[],
  hasGeocodeColumns: boolean,
  metadataColumns = new Set(["aspect_ratio", "orientation", "weather_json"]),
) => {
  if (selectedFacets.length === 0) {
    return { sql: "", bind: [] as (string | number)[] };
  }

  const grouped = new Map<string, SearchFacetSelection[]>();
  selectedFacets.forEach((selection) => {
    const current = grouped.get(selection.facetId) ?? [];
    current.push(selection);
    grouped.set(selection.facetId, current);
  });

  const bind: (string | number)[] = [];
  const groups = Array.from(grouped.values())
    .map((group) => {
      const resolved = group
        .map((selection) => buildSingleFacetClause(selection, hasGeocodeColumns, metadataColumns))
        .filter((value): value is { sql: string; bind: (string | number)[] } => Boolean(value));
      if (resolved.length === 0) {
        return null;
      }
      resolved.forEach((value) => {
        bind.push(...value.bind);
      });
      return `(${resolved.map((value) => `(${value.sql})`).join(" OR ")})`;
    })
    .filter(Boolean);

  return {
    sql: groups.length > 0 ? groups.join(" AND ") : "",
    bind,
  };
};

const buildKeywordWhereClause = (activeTerms: string[]) => {
  const normalizedActiveTerms = Array.from(
    new Set(activeTerms.map((term) => term.trim().toLowerCase()).filter(Boolean)),
  );

  return {
    sql: normalizedActiveTerms.map(() => "images MATCH ?").join(" AND "),
    bind: normalizedActiveTerms.map((term) => toFtsMatchTerm(term)),
  };
};

// Constrain keyword matching to the human-meaningful content columns. The raw
// `exif` blob is excluded so a query like "cat" no longer matches inside
// "LensSpecification" (and the FTS snippet — used as image alt text — no longer
// surfaces raw EXIF fragments). `colors` is excluded too so numeric queries
// ("108", "747") stop matching serialised RGB tuples and the snippet stops
// emitting tuple fragments. `path`/`album_relative_path` are file paths, not
// content. `geocode` is intentionally left searchable — place names live there.
const toFtsMatchTerm = (term: string): string => {
  return `- {path album_relative_path exif colors} : "${term.replaceAll(/["]/g, "'")}"`;
};

const exec = async (
  db: Database,
  sql: string,
  bind: (string | number)[],
  options?: {
    page?: number;
    pageSize?: number;
    query?: string;
    suppressMissingEmbeddingsTableError?: boolean;
  },
): Promise<PaginatedSearchResult> => {
  let accumulator: any[];

  try {
    accumulator = await executeDatabase(db, sql, bind);
  } catch (err) {
    if (!(options?.suppressMissingEmbeddingsTableError && isMissingEmbeddingsTableError(err))) {
      console.error(`Bad query ${options?.query} ${options?.page}`, err);
    }
    throw err;
  }

  const prev =
    typeof options?.page !== "number" || options.page <= 0 ? undefined : options.page - 1;
  // Use a typeof check so page 0 (falsy) still advertises a next page when the
  // result set fills the page. Offset paging can't know if it's the exact-final
  // page, so a following page of 0 rows resolves `next` to undefined then.
  const next =
    typeof options?.page === "number" && accumulator.length === options.pageSize
      ? options.page + 1
      : undefined;

  return {
    data: accumulator as SearchResultRow[],
    next,
    prev,
    query: options?.query,
  };
};

const decodeInt8Embedding = (blob: Uint8Array, scale: number): Float32Array => {
  const bytes = new Int8Array(blob.buffer, blob.byteOffset, blob.byteLength);
  const vector = new Float32Array(bytes.length);
  for (let idx = 0; idx < bytes.length; idx += 1) {
    // invariant: idx is bounded by bytes.length
    vector[idx] = bytes[idx]! * scale;
  }
  return vector;
};

export const searchInternals = {
  exec,
  buildFacetWhereClause,
  hasStructuredGeocode,
  decodeInt8Embedding,
  parseDbExifString,
  cosineSimilarity: (...args: Parameters<typeof cosineSimilarity>) => cosineSimilarity(...args),
  getResultSnippet: (...args: Parameters<typeof getResultSnippet>) => getResultSnippet(...args),
  fuseRankingsWithRrf: (...args: Parameters<typeof fuseRankingsWithRrf>) =>
    fuseRankingsWithRrf(...args),
  compareFusedResults: (...args: Parameters<typeof compareFusedResults>) =>
    compareFusedResults(...args),
  fetchResultsByPaths: (...args: Parameters<typeof fetchResultsByPaths>) =>
    fetchResultsByPaths(...args),
  fetchFacetMatchedPaths: (...args: Parameters<typeof fetchFacetMatchedPaths>) =>
    fetchFacetMatchedPaths(...args),
};

const mapImageRows = (rows: any[][]): SearchResultRow[] => {
  return rows.map((row) => {
    const obj: Record<string, any> = {};
    IMAGE_COLUMNS.forEach((col, idx) => {
      obj[col] = row[idx];
    });
    if (row.length > IMAGE_COLUMNS.length) {
      obj.snippet = row[IMAGE_COLUMNS.length];
    }
    if (row.length > IMAGE_COLUMNS.length + 1) {
      obj.bm25 = row[IMAGE_COLUMNS.length + 1];
    }
    return obj as SearchResultRow;
  });
};

const cosineSimilarity = (left: ArrayLike<number>, right: ArrayLike<number>): number => {
  if (left.length === 0 || left.length !== right.length) {
    return 0;
  }

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;

  for (let idx = 0; idx < left.length; idx += 1) {
    // invariant: idx is bounded by left.length, and left.length === right.length
    const l = left[idx]!;
    const r = right[idx]!;
    dot += l * r;
    leftNorm += l * l;
    rightNorm += r * r;
  }

  if (leftNorm === 0 || rightNorm === 0) {
    return 0;
  }

  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
};

const getResultSnippet = (row: SearchResultRow): string => {
  return row.snippet || row.alt_text || row.subject || row.tags;
};

const rankEmbeddingsByVector = async (opts: {
  database: SearchDatabase;
  queryVector: EmbeddingVector;
  modelId: string;
  excludePaths?: string[];
}): Promise<RankedVectorResult[]> => {
  const { database, queryVector, modelId, excludePaths = [] } = opts;
  // Excluding by clip, not by path: asking what a clip resembles should not
  // answer with more minutes of the same clip.
  const excludedClips = new Set(excludePaths.map(clipPathOf));
  // All embeddings must be loaded — cosine similarity requires an exhaustive
  // scan against every vector. There is no index structure that avoids this.
  // excludePaths is a small set (typically just the query image itself).
  const candidates = await fetchEmbeddingsByModel(database, modelId);

  const ranked = candidates
    .filter((candidate) => !excludedClips.has(clipPathOf(candidate.path)))
    .map((candidate) => ({
      path: candidate.path,
      similarity: cosineSimilarity(queryVector, candidate.embedding),
    }))
    .sort((left, right) => right.similarity - left.similarity);

  // Every vector-ranked path — semantic, similar, and the vector half of hybrid
  // — funnels through here, so one clip's per-minute scenes are collapsed to
  // their best-matching moment once, before any filtering or paging sees them.
  return collapseSceneRanking(ranked);
};

// The cloud already has photo metadata; it only needs the embedding ranking.
export const fetchSemanticPaths = async (
  database: Database,
  textVector: number[],
): Promise<string[]> => {
  const ranked = await rankEmbeddingsByVector({
    database,
    queryVector: textVector,
    modelId: DEFAULT_EMBEDDING_MODEL_ID,
  });
  return ranked.map((result) => clipPathOf(result.path));
};

const fetchKeywordRanking = async (opts: {
  database: Database;
  query: string;
}): Promise<RankedKeywordResult[]> => {
  const { database, query } = opts;
  const queries = query
    .split("|")
    .map((term) => term.trim())
    .filter(Boolean);

  if (queries.length === 0) {
    return [];
  }

  const result = await exec(
    database,
    `SELECT path, bm25(images) AS bm25
      FROM images
      WHERE ${Array.from({ length: queries.length }, () => "images MATCH ?").join(" AND ")}
      ORDER BY rank`,
    queries.map((term) => toFtsMatchTerm(term)),
    { query },
  );

  return (result.data as unknown as any[][]).map((row) => ({
    path: String(row[0]),
    bm25: Number(row[1]),
  }));
};

const compareFusedResults = (left: RankedHybridResult, right: RankedHybridResult): number => {
  if (right.rrfScore !== left.rrfScore) {
    return right.rrfScore - left.rrfScore;
  }
  return (right.similarity ?? 0) - (left.similarity ?? 0);
};

const fuseRankingsWithRrf = (rankings: {
  keywordResults: RankedKeywordResult[];
  vectorResults: RankedVectorResult[];
}): RankedHybridResult[] => {
  const { keywordResults, vectorResults } = rankings;
  const fused = new Map<string, RankedHybridResult>();

  keywordResults.forEach((result, index) => {
    const current = fused.get(result.path) ?? {
      path: result.path,
      rrfScore: 0,
    };
    current.bm25 = result.bm25;
    current.rrfScore += 1 / (RECIPROCAL_RANK_FUSION_K + index + 1);
    fused.set(result.path, current);
  });

  vectorResults.forEach((result, index) => {
    const current = fused.get(result.path) ?? {
      path: result.path,
      rrfScore: 0,
    };
    current.similarity = result.similarity;
    current.rrfScore += 1 / (RECIPROCAL_RANK_FUSION_K + index + 1);
    fused.set(result.path, current);
  });

  return Array.from(fused.values()).sort(compareFusedResults);
};

const fetchResultsByPaths = async (
  database: Database,
  paths: string[],
): Promise<SearchResultRow[]> => {
  if (paths.length === 0) {
    return [];
  }

  const placeholders = paths.map(() => "?").join(", ");
  const result = await exec(
    database,
    `SELECT ${IMAGE_COLUMNS.join(", ")}
      FROM images
      WHERE path IN (${placeholders})`,
    paths,
  );

  const resolved = await attachMediaMetadata(
    database,
    mapImageRows(result.data as unknown as any[][]),
  );
  const byPath = new Map(resolved.map((row) => [row.path, row]));
  return paths
    .map((candidatePath) => byPath.get(candidatePath))
    .filter((row): row is SearchResultRow => Boolean(row));
};

const fetchFacetMatchedPaths = async (
  database: Database,
  selectedFacets: SearchFacetSelection[],
): Promise<Set<string>> => {
  const facetWhere = buildFacetWhereClause(
    selectedFacets,
    hasStructuredGeocode(database),
    searchMetadataColumns(database),
  );
  if (!facetWhere.sql) {
    return new Set();
  }

  const result = await exec(
    database,
    `SELECT images.path
      FROM images
      LEFT JOIN metadata m ON m.path = images.path
      WHERE ${facetWhere.sql}`,
    facetWhere.bind,
  );

  return new Set((result.data as unknown as any[][]).map((row) => String(row[0])));
};

const fetchColorMatchedResults = async (opts: {
  database: Database;
  color: RGB;
  maxDistance: number;
  selectedFacets: SearchFacetSelection[];
}): Promise<RankedColorResult[]> => {
  const { database, color, maxDistance, selectedFacets } = opts;
  const facetWhere = buildFacetWhereClause(
    selectedFacets,
    hasStructuredGeocode(database),
    searchMetadataColumns(database),
  );
  const lightRows = await exec(
    database,
    `SELECT images.path, images.colors FROM images
      LEFT JOIN metadata m ON m.path = images.path
      WHERE images.colors IS NOT NULL AND images.colors != ''
      ${facetWhere.sql ? `AND ${facetWhere.sql}` : ""}`,
    facetWhere.bind,
  );

  const queryLab = rgbToLab(...color);
  const ranked: RankedColorResult[] = [];

  for (const row of lightRows.data as unknown as [string, string][]) {
    const palette = parseColorPalette(row[1]);
    if (palette.length === 0) continue;

    let bestScore = Infinity;
    let bestRawDist = Infinity;
    let closestRawDist = Infinity;
    let matchingColor: [number, number, number] = palette[0] as [number, number, number];

    for (let i = 0; i < palette.length; i++) {
      const rgb = palette[i] as [number, number, number];
      const rawDist = deltaE(queryLab, rgbToLab(...rgb));
      if (rawDist < closestRawDist) {
        closestRawDist = rawDist;
      }
      const score = rawDist * (1 + i * 0.1);
      if (score < bestScore) {
        bestScore = score;
        bestRawDist = rawDist;
        matchingColor = rgb;
      }
    }

    // Apply the tolerance against the *closest* palette entry, not the
    // prominence-weighted winner: a photo containing the query colour at a
    // less-dominant position must still qualify. Prominence weighting still
    // drives ranking via `score`.
    if (bestScore === Infinity || closestRawDist > maxDistance) continue;
    ranked.push({ path: row[0], score: bestScore, rawDist: bestRawDist, matchingColor });
  }

  ranked.sort((a, b) => a.score - b.score);
  return ranked;
};

export const fetchSearchFacetSections = async (opts: {
  database: Database;
  activeTerms?: string[];
  selectedFacets?: SearchFacetSelection[];
}): Promise<SearchFacetSectionData[]> => {
  const { database, activeTerms = [], selectedFacets = [] } = opts;
  const keywordWhere = buildKeywordWhereClause(activeTerms);
  // Geocode facet values come from the same dedicated columns the filter
  // matches, so counts and results stay in lockstep and region/subregion carry
  // their true admin level. Old DBs lack the columns → parse the blob instead.
  const useGeoColumns = hasStructuredGeocode(database);
  const metadataColumns = searchMetadataColumns(database);

  const loadFacetItems = async (facetWhere: ReturnType<typeof buildFacetWhereClause>) => {
    const whereClause = [keywordWhere.sql, facetWhere.sql, notSceneSql(metadataColumns)].filter(
      Boolean,
    );
    const geoSelect = useGeoColumns
      ? ", m.geo_city, m.geo_region, m.geo_subregion, m.geo_country"
      : "";
    const metadataSelect = ["aspect_ratio", "orientation", "weather_json"]
      .map((column) => (metadataColumns.has(column) ? `m.${column}` : "NULL"))
      .join(", ");
    const result = await exec(
      database,
      `SELECT images.exif, images.geocode, ${NORMALIZED_IMAGE_DATE_SQL}${geoSelect}, ${metadataSelect}
        FROM images
        LEFT JOIN metadata m ON m.path = images.path
        ${whereClause.length > 0 ? `WHERE ${whereClause.join(" AND ")}` : ""}`,
      [...keywordWhere.bind, ...facetWhere.bind],
    );

    const rows = result.data as unknown as string[][];
    return rows.map((row) => ({
      exif: parseDbExifString(row[0] ?? ""),
      geocode: row[1],
      normalizedDate: row[2],
      geoCity: useGeoColumns ? (row[3] ?? null) : null,
      geoRegion: useGeoColumns ? (row[4] ?? null) : null,
      geoSubregion: useGeoColumns ? (row[5] ?? null) : null,
      geoCountry: useGeoColumns ? (row[6] ?? null) : null,
      aspectRatio: row[useGeoColumns ? 7 : 3] ?? null,
      orientation: row[useGeoColumns ? 8 : 4] ?? null,
      weather: row[useGeoColumns ? 9 : 5] ?? null,
    }));
  };

  // Facets without their own selection share the same rows. Keep this cache
  // within a refresh so changed databases and filters never reuse stale counts.
  const itemRequests = new Map<string, ReturnType<typeof loadFacetItems>>();
  const fetchFacetItems = (facetId: string) => {
    const facetWhere = buildFacetWhereClause(
      selectedFacets.filter((selection) => selection.facetId !== facetId),
      useGeoColumns,
      metadataColumns,
    );
    const key = JSON.stringify(facetWhere);
    let request = itemRequests.get(key);
    if (!request) {
      request = loadFacetItems(facetWhere);
      itemRequests.set(key, request);
    }
    return request;
  };

  const numericSections = await Promise.all(
    SEARCHABLE_NUMERIC_FACETS.map(async (facet) => {
      const items = await fetchFacetItems(facet.id);
      const counts = new Map(facet.buckets.map((bucket) => [bucket.label, 0]));

      items.forEach((item) => {
        const value = facet.extract(item.exif) ?? null;
        if (value == null) {
          return;
        }

        const bucket = facet.buckets.find((candidate) => candidate.match(value))!;
        counts.set(bucket.label, counts.get(bucket.label)! + 1);
      });

      return {
        facetId: facet.id,
        displayName: facet.displayName,
        options: facet.buckets
          .map((bucket) => ({
            value: bucket.label,
            count: counts.get(bucket.label)!,
          }))
          .filter((option) => option.count > 0),
      };
    }),
  );

  const stringSections = await Promise.all(
    SEARCHABLE_STRING_FACETS.map(async (facet) => {
      const items = await fetchFacetItems(facet.id);
      const counts = new Map<string, number>();

      items.forEach((item) => {
        const value =
          facet.id === YEAR_FACET.id
            ? (item.normalizedDate?.slice(0, 4) ?? null)
            : facet.id === LOCATION_FACET.id
              ? ((useGeoColumns ? item.geoCountry : getGeocodeCountry(item.geocode)) ?? null)
              : facet.id === REGION_FACET.id
                ? ((useGeoColumns ? item.geoRegion : getGeocodeRegion(item.geocode)) ?? null)
                : facet.id === SUBREGION_FACET.id
                  ? ((useGeoColumns ? item.geoSubregion : getGeocodeSubregion(item.geocode)) ??
                    null)
                  : facet.id === CITY_FACET.id
                    ? ((useGeoColumns ? item.geoCity : getGeocodeCity(item.geocode)) ?? null)
                    : (facet.extract(item.exif) ?? null);
        if (!value) {
          return;
        }

        counts.set(value, (counts.get(value) ?? 0) + 1);
      });

      return {
        facetId: facet.id,
        displayName: facet.displayName,
        options: Array.from(counts.entries())
          .map(([value, count]) => ({ value, count }))
          .sort((left, right) => {
            if (facet.id === YEAR_FACET.id) {
              return Number(right.value) - Number(left.value);
            }

            if (right.count !== left.count) {
              return right.count - left.count;
            }
            return left.value.localeCompare(right.value);
          })
          .slice(0, facet.id === YEAR_FACET.id ? 20 : 12),
      };
    }),
  );

  const metadataSections = await Promise.all(
    METADATA_FACETS.map(async (facet) => {
      const items = await fetchFacetItems(facet.id);
      const counts = new Map<string, number>();
      for (const item of items) {
        const value =
          facet.id === "aspect-ratio"
            ? item.aspectRatio
            : facet.id === "orientation"
              ? item.orientation
              : weatherFacetValue(facet.id, item.weather);
        if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      return {
        facetId: facet.id,
        displayName: facet.displayName,
        options: [...counts]
          .map(([value, count]) => ({ value, count }))
          .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
      };
    }),
  );
  return [...numericSections, ...stringSections, ...metadataSections].filter(
    (section) => section.options.length > 0,
  );
};

// The embeddings table exists in two on-disk formats: int8 blobs with a
// per-vector scale (current) and JSON text (DBs published before the format
// change, which can outlive a deploy in caches). Detect per query — the table
// can also appear mid-session when the lazily-downloaded embeddings DB swaps
// in over the core DB.
const embeddingsTableHasBlobColumn = async (database: SearchDatabase): Promise<boolean> => {
  const result = await exec(database, "PRAGMA table_info(embeddings)", []);
  return (result.data as unknown as any[][]).some((row) => String(row[1]) === "embedding_blob");
};

const decodeEmbeddingRow = (row: any[], hasBlobColumn: boolean): EmbeddingRow | null => {
  if (hasBlobColumn) {
    return {
      path: row[0],
      model_id: row[1],
      embedding_dim: row[2],
      embedding: decodeInt8Embedding(row[3] as Uint8Array, Number(row[4])),
    };
  }
  try {
    const parsed = JSON.parse(row[3]) as number[];
    if (!Array.isArray(parsed)) {
      return null;
    }
    return {
      path: row[0],
      model_id: row[1],
      embedding_dim: row[2],
      embedding: parsed,
    };
  } catch {
    console.warn(`Skipping malformed embedding for ${row[0]}`);
    return null;
  }
};

const embeddingColumnsSql = (hasBlobColumn: boolean): string =>
  hasBlobColumn
    ? "path, model_id, embedding_dim, embedding_blob, embedding_scale"
    : "path, model_id, embedding_dim, embedding_json";

const fetchEmbeddingByPath = async (
  database: SearchDatabase,
  path: string,
): Promise<EmbeddingRow | null> => {
  const hasBlobColumn = await embeddingsTableHasBlobColumn(database);
  // Restrict seed lookups to the current space, even if old rows remain locally.
  const result = await exec(
    database,
    `SELECT ${embeddingColumnsSql(hasBlobColumn)}
      FROM embeddings
      WHERE path = ? AND model_id = ?
      LIMIT 1`,
    [path, DEFAULT_EMBEDDING_MODEL_ID],
    { suppressMissingEmbeddingsTableError: true },
  );

  if (result.data.length === 0) {
    return null;
  }

  return decodeEmbeddingRow(result.data[0] as unknown as any[], hasBlobColumn);
};

const fetchEmbeddingsByModel = async (
  database: SearchDatabase,
  modelId: string,
): Promise<EmbeddingRow[]> => {
  const hasBlobColumn = await embeddingsTableHasBlobColumn(database);
  const result = await exec(
    database,
    `SELECT ${embeddingColumnsSql(hasBlobColumn)}
      FROM embeddings
      WHERE model_id = ?`,
    [modelId],
    { suppressMissingEmbeddingsTableError: true },
  );

  return (result.data as unknown as any[][]).flatMap((row) => {
    const decoded = decodeEmbeddingRow(row, hasBlobColumn);
    return decoded ? [decoded] : [];
  });
};

export const fetchPhotoGameArchive = async (opts: {
  database: Database;
  embeddingsDatabase?: Database | null;
  game:
    | "photo-pairs"
    | "photo-jigsaw"
    | "relay"
    | "blind-frame"
    | "oracle"
    | "connections"
    | "double-take"
    | "cross-exposure"
    | "sight-lines"
    | "photo-hangman"
    | "hindsight"
    | "warmer"
    | "caption-it";
}): Promise<PhotoGamePhoto[]> => {
  const { database, game } = opts;
  const vectorDatabase = opts.embeddingsDatabase ?? database;
  let embeddings: EmbeddingRow[] = [];
  // Every query and archive vector uses the same Gemma space.
  const browserEncoded = game === "blind-frame" || game === "warmer" || game === "caption-it";
  if (game === "photo-pairs" || game === "relay" || game === "double-take" || browserEncoded) {
    try {
      embeddings = await fetchEmbeddingsByModel(
        vectorDatabase,
        browserEncoded ? DEFAULT_EMBEDDING_MODEL_ID : PREFERRED_EMBEDDING_MODEL_ID,
      );
    } catch (error) {
      if (!isMissingEmbeddingsTableError(error)) throw error;
      return [];
    }
    if (!embeddings.length) return [];
    embeddings = embeddings.filter((row) => {
      const values = Array.from(row.embedding);
      return (
        values.length === row.embedding_dim &&
        values.length > 0 &&
        values.every(Number.isFinite) &&
        values.some((value) => value !== 0)
      );
    });
  }
  const rows =
    game === "photo-jigsaw" ||
    game === "oracle" ||
    game === "connections" ||
    game === "cross-exposure" ||
    game === "sight-lines" ||
    game === "photo-hangman" ||
    game === "hindsight"
      ? await fetchRandomResults({ database, pageSize: 10000 })
      : await fetchResultsByPaths(
          database,
          embeddings.map((row) => row.path),
        );
  // One pass over the metadata for every game. Coordinates let a result offer
  // "Guess where these were taken" and Sight Lines vary a line's outings;
  // camera-local wall clocks are kept as stored, never parsed or shifted.
  const locations = new Map<string, NonNullable<PhotoGamePhoto["location"]>>();
  const takenAt = new Map<string, string>();
  const metadata = await exec(database, "SELECT path, lat_deg, lng_deg, iso8601 FROM metadata", []);
  for (const [path, lat, lng, date] of metadata.data as unknown as Array<
    [string, unknown, unknown, unknown]
  >) {
    if (typeof date !== "string" || !date) continue;
    takenAt.set(path, date);
    if (typeof lat === "number" && typeof lng === "number")
      locations.set(path, { lat, lng, date, label: "" });
  }
  const vectors = new Map(embeddings.map((row) => [row.path, row.embedding]));
  // A clip is dealt in like a photograph: it carries the same poster, caption
  // and embedding, so every game can draw its still. Only its per-minute scenes
  // stay out — a moment inside a clip is not a picture to play with.
  return rows
    .filter((row) => sceneSecondsOf(row.path) === undefined)
    .map((row) => ({
      path: row.path,
      href: row.album_relative_path,
      caption: photoGameCaption(row.alt_text || row.subject || ""),
      tags: row.tags,
      vector: vectors.get(row.path) ?? [],
      ...(locations.has(row.path)
        ? {
            location: {
              ...locations.get(row.path)!,
              label: getGeocodeLabel(row.geocode) ?? "Recorded location",
            },
          }
        : {}),
      ...(game === "hindsight" && takenAt.has(row.path) ? { takenAt: takenAt.get(row.path)! } : {}),
    }));
};

export const fetchResults = async (opts: {
  database: Database;
  query: string;
  pageSize: number;
  page: number;
  selectedFacets?: SearchFacetSelection[];
  colorSearch?: RGB | null;
  colorTolerance?: number;
}): Promise<PaginatedSearchResult> => {
  const {
    database,
    query,
    pageSize,
    page,
    selectedFacets = [],
    colorSearch = null,
    colorTolerance = 100,
  } = opts;
  // Trim, lowercase and dedupe terms the same way buildKeywordWhereClause does,
  // so a query like "cat, night" doesn't build the FTS phrase " night" (missing
  // field-initial matches) and grid results agree with the facet counts.
  const queries = query
    ? Array.from(
        new Set(
          query
            .split("|")
            .map((term) => term.trim().toLowerCase())
            .filter(Boolean),
        ),
      )
    : [];
  const colorMatchedPaths = colorSearch
    ? (
        await fetchColorMatchedResults({
          database,
          color: colorSearch,
          maxDistance: colorTolerance,
          selectedFacets,
        })
      ).slice(0, 900)
    : null;
  const allowedPaths = colorMatchedPaths
    ? new Set(colorMatchedPaths.map((candidate) => candidate.path))
    : null;
  const colorMap = colorMatchedPaths
    ? new Map(colorMatchedPaths.map((candidate) => [candidate.path, candidate]))
    : null;
  const metadataColumns = searchMetadataColumns(database);
  const facetWhere = colorSearch
    ? { sql: "", bind: [] as (string | number)[] }
    : buildFacetWhereClause(selectedFacets, hasStructuredGeocode(database), metadataColumns);
  const notScene = notSceneSql(metadataColumns);
  const whereParts = [
    ...Array.from({ length: queries.length }, () => "images MATCH ?"),
    ...(facetWhere.sql ? [facetWhere.sql] : []),
    ...(notScene ? [notScene] : []),
    ...(allowedPaths && allowedPaths.size > 0
      ? [`images.path IN (${Array.from({ length: allowedPaths.size }, () => "?").join(", ")})`]
      : allowedPaths
        ? ["1 = 0"]
        : []),
  ];

  try {
    const result = await exec(
      database,
      queries.length > 0
        ? `SELECT ${IMAGE_COLUMN_SELECTS.join(", ")}, snippet(images, -1, '<i class="snippet">', '</i>', '…', 24) AS snippet, bm25(images) AS bm25
            FROM images
            LEFT JOIN metadata m ON m.path = images.path
            WHERE ${whereParts.join(" AND ")}
            ORDER BY rank
            LIMIT ?
            OFFSET ?`
        : `SELECT ${IMAGE_COLUMN_SELECTS.join(", ")}
            FROM images
            LEFT JOIN metadata m ON m.path = images.path
            ${whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : ""}
            ORDER BY ${NORMALIZED_IMAGE_DATE_SQL} DESC, images.path DESC
            LIMIT ?
            OFFSET ?`,
      [
        ...queries.map((q) => toFtsMatchTerm(q)),
        ...facetWhere.bind,
        ...(allowedPaths ? Array.from(allowedPaths) : []),
        pageSize,
        page * pageSize,
      ],
      {
        page,
        pageSize,
        query,
      },
    );

    const withMedia = await attachTimelineMoments(
      database,
      await attachMediaMetadata(database, mapImageRows(result.data as unknown as any[][])),
      query,
    );
    result.data = withMedia.map((row) => {
      const colorData = colorMap?.get(row.path);
      return {
        ...row,
        matchingColor: colorData?.matchingColor,
        // Colour match goes in its own 0–100 field so the tile can distinguish
        // it from a 0–1 semantic cosine score.
        colorMatchScore: colorData
          ? Math.max(0, Math.min(100, 100 - colorData.rawDist))
          : undefined,
      };
    });
    return result;
  } catch (err) {
    console.error(`Bad query ${query} ${page}`, err);
    throw err;
  }
};

// A database handle is an immutable catalogue generation. Cache each tag’s FTS
// posting list once, then intersect it with the current keyword/facet result.
// A refreshed catalogue gets a new handle and therefore a fresh cache.
const refinementMatches = new WeakMap<Database, Map<string, number[]>>();

export const fetchRefinementTagCounts = async (opts: {
  database: Database;
  activeTerms: string[];
  candidateTags: string[];
  selectedFacets?: SearchFacetSelection[];
  signal?: AbortSignal;
}): Promise<Record<string, number>> => {
  const { database, activeTerms, candidateTags, selectedFacets = [], signal } = opts;
  if (signal?.aborted) return {};
  const normalizedActiveTerms = Array.from(
    new Set(activeTerms.map((term) => term.trim().toLowerCase()).filter(Boolean)),
  );
  const normalizedCandidateTags = Array.from(
    new Set(candidateTags.map((tag) => tag.trim().toLowerCase()).filter(Boolean)),
  ).filter((tag) => !normalizedActiveTerms.includes(tag));
  const facetWhere = buildFacetWhereClause(
    selectedFacets,
    hasStructuredGeocode(database),
    searchMetadataColumns(database),
  );

  if (normalizedCandidateTags.length === 0) {
    return {};
  }

  if (normalizedActiveTerms.length === 0 && !facetWhere.sql) {
    return {};
  }

  let postings = refinementMatches.get(database);
  if (!postings) {
    postings = new Map();
    refinementMatches.set(database, postings);
  }
  const missing = normalizedCandidateTags.filter((tag) => !postings.has(tag));
  const batchSize = 24;
  for (let idx = 0; idx < missing.length; idx += batchSize) {
    if (signal?.aborted) return {};
    const batch = missing.slice(idx, idx + batchSize);
    const result = await exec(
      database,
      batch
        .map(() => `SELECT ? AS tag, json_group_array(rowid) FROM images WHERE images MATCH ?`)
        .join(" UNION ALL "),
      batch.flatMap((tag) => [tag, toFtsMatchTerm(tag)]),
    );
    for (const [tag, rowids] of result.data as unknown as Array<[string, string]>) {
      postings.set(tag, JSON.parse(rowids) as number[]);
    }
    if ((idx / batchSize + 1) % 2 === 0 && idx + batchSize < missing.length) await yieldToBrowser();
  }
  if (signal?.aborted) return {};
  const where = [
    ...normalizedActiveTerms.map(() => "images MATCH ?"),
    ...(facetWhere.sql ? [facetWhere.sql] : []),
  ].join(" AND ");
  const matched = await exec(
    database,
    `SELECT images.rowid FROM images LEFT JOIN metadata m ON m.path = images.path WHERE ${where}`,
    [...normalizedActiveTerms.map(toFtsMatchTerm), ...facetWhere.bind],
  );
  if (signal?.aborted) return {};
  const rows = new Set((matched.data as unknown as number[][]).map((row) => row[0]));
  const counts: Record<string, number> = {};
  for (const tag of normalizedCandidateTags) {
    counts[tag] = postings.get(tag)!.reduce((count, rowid) => count + Number(rows.has(rowid)), 0);
  }

  return counts;
};

export const fetchSimilarResults = async (opts: {
  database: Database;
  embeddingsDatabase?: Database | null;
  path: string;
  similarityOrder?: SimilarityOrder;
  pageSize: number;
  page: number;
  offset?: number;
}): Promise<PaginatedSearchResult> => {
  const {
    database,
    embeddingsDatabase,
    path,
    similarityOrder = "most",
    page,
    pageSize,
    offset,
  } = opts;
  const vectorDatabase = embeddingsDatabase ?? database;

  try {
    const queryEmbedding = await fetchEmbeddingByPath(vectorDatabase, path);
    if (!queryEmbedding) {
      return { data: [], query: path, prev: undefined, next: undefined };
    }

    const rankedPaths = await rankEmbeddingsByVector({
      database: vectorDatabase,
      queryVector: queryEmbedding.embedding,
      modelId: queryEmbedding.model_id,
      excludePaths: [path],
    });
    if (similarityOrder === "least") {
      rankedPaths.reverse();
    }

    const start = typeof offset === "number" ? offset : page * pageSize;
    const end = start + pageSize;
    const pageSlice = rankedPaths.slice(start, end);
    const details = await fetchResultsByPaths(
      database,
      pageSlice.map((candidate) => candidate.path),
    );
    const detailMap = new Map(details.map((row) => [row.path, row]));

    const resolvedRows: SearchResultRow[] = [];
    for (const candidate of pageSlice) {
      const row = detailMap.get(candidate.path);
      if (!row) {
        continue;
      }
      resolvedRows.push({
        ...row,
        snippet: getResultSnippet(row),
        similarity: candidate.similarity,
      });
    }

    return {
      data: resolvedRows,
      prev:
        typeof offset === "number"
          ? start <= 0
            ? undefined
            : Math.max(0, start - pageSize)
          : page <= 0
            ? undefined
            : page - 1,
      next: rankedPaths.length > end ? (typeof offset === "number" ? end : page + 1) : undefined,
      query: path,
    };
  } catch (err) {
    if (isMissingEmbeddingsTableError(err)) {
      return { data: [], query: path, prev: undefined, next: undefined };
    }

    console.error(`Failed to fetch similar results for ${path}`, err);
    throw err;
  }
};

export const fetchColorSimilarResults = async (opts: {
  database: Database;
  color: RGB;
  pageSize: number;
  page: number;
  maxDistance?: number;
  selectedFacets?: SearchFacetSelection[];
}): Promise<PaginatedSearchResult> => {
  const { database, color, page, pageSize, maxDistance = 100, selectedFacets = [] } = opts;
  try {
    const ranked = await fetchColorMatchedResults({
      database,
      color,
      maxDistance,
      selectedFacets,
    });

    const start = page * pageSize;
    const end = start + pageSize;
    const pageSlice = ranked.slice(start, end);
    const details = await fetchResultsByPaths(
      database,
      pageSlice.map((candidate) => candidate.path),
    );
    const detailMap = new Map(details.map((row) => [row.path, row]));

    const resolvedRows: SearchResultRow[] = [];
    for (const candidate of pageSlice) {
      const row = detailMap.get(candidate.path);
      if (!row) continue;
      resolvedRows.push({
        ...row,
        snippet: getResultSnippet(row),
        colorMatchScore: Math.max(0, Math.min(100, 100 - candidate.rawDist)),
        matchingColor: candidate.matchingColor,
      });
    }

    return {
      data: resolvedRows,
      prev: page <= 0 ? undefined : page - 1,
      next: ranked.length > end ? page + 1 : undefined,
      query: `${color[0]},${color[1]},${color[2]}`,
    };
  } catch (err) {
    console.error(`Failed to fetch color similar results for ${color.join(",")}`, err);
    throw err;
  }
};

export const fetchSemanticResults = async (opts: {
  database: Database;
  embeddingsDatabase?: Database | null;
  textQuery: string;
  textVector: number[];
  pageSize: number;
  page: number;
  modelId?: string;
  selectedFacets?: SearchFacetSelection[];
  colorSearch?: RGB | null;
  colorTolerance?: number;
}): Promise<PaginatedSearchResult> => {
  const {
    database,
    embeddingsDatabase,
    textQuery,
    textVector,
    page,
    pageSize,
    modelId = DEFAULT_EMBEDDING_MODEL_ID,
    selectedFacets = [],
    colorSearch = null,
    colorTolerance = 100,
  } = opts;
  const vectorDatabase = embeddingsDatabase ?? database;

  try {
    const [facetAllowedPaths, colorMatches] = await Promise.all([
      selectedFacets.length > 0 && !colorSearch
        ? fetchFacetMatchedPaths(database, selectedFacets)
        : Promise.resolve<Set<string> | null>(null),
      colorSearch
        ? fetchColorMatchedResults({
            database,
            color: colorSearch,
            maxDistance: colorTolerance,
            selectedFacets,
          })
        : Promise.resolve<RankedColorResult[] | null>(null),
    ]);
    const colorAllowedPaths = colorMatches
      ? new Set(colorMatches.map((candidate) => candidate.path))
      : null;
    const colorMap = colorMatches
      ? new Map(colorMatches.map((candidate) => [candidate.path, candidate]))
      : null;
    const allowedPaths = facetAllowedPaths ?? colorAllowedPaths;
    const rankedPaths = await rankEmbeddingsByVector({
      database: vectorDatabase,
      queryVector: textVector,
      modelId,
    });
    const filteredRankedPaths = allowedPaths
      ? rankedPaths.filter((candidate) => isPathOrClipAllowed(allowedPaths, candidate.path))
      : rankedPaths;
    const pageSlice = filteredRankedPaths.slice(page * pageSize, (page + 1) * pageSize);
    const details = await fetchResultsByPaths(
      database,
      pageSlice.map((candidate) => candidate.path),
    );
    const detailMap = new Map(details.map((row) => [row.path, row]));

    const resolvedRows: SearchResultRow[] = [];
    for (const candidate of pageSlice) {
      const row = detailMap.get(candidate.path);
      if (!row) {
        continue;
      }

      resolvedRows.push({
        ...row,
        snippet: getResultSnippet(row),
        similarity: candidate.similarity,
        matchingColor: (colorMap?.get(candidate.path) ?? colorMap?.get(clipPathOf(candidate.path)))
          ?.matchingColor,
      });
    }

    return {
      data: resolvedRows,
      prev: page <= 0 ? undefined : page - 1,
      next: filteredRankedPaths.length > (page + 1) * pageSize ? page + 1 : undefined,
      query: textQuery,
    };
  } catch (err) {
    if (isMissingEmbeddingsTableError(err)) {
      return { data: [], query: textQuery, prev: undefined, next: undefined };
    }

    console.error(`Failed to fetch semantic results for ${textQuery}`, err);
    throw err;
  }
};

export const fetchHybridResults = async (opts: {
  database: Database;
  embeddingsDatabase?: Database | null;
  textQuery: string;
  textVector: number[];
  pageSize: number;
  page: number;
  modelId?: string;
  keywordQuery?: string;
  selectedFacets?: SearchFacetSelection[];
  colorSearch?: RGB | null;
  colorTolerance?: number;
}): Promise<PaginatedSearchResult> => {
  const {
    database,
    embeddingsDatabase,
    textQuery,
    textVector,
    page,
    pageSize,
    modelId = DEFAULT_EMBEDDING_MODEL_ID,
    keywordQuery = textQuery,
    selectedFacets = [],
    colorSearch = null,
    colorTolerance = 100,
  } = opts;
  const vectorDatabase = embeddingsDatabase ?? database;

  try {
    const [facetAllowedPaths, colorMatches] = await Promise.all([
      selectedFacets.length > 0 && !colorSearch
        ? fetchFacetMatchedPaths(database, selectedFacets)
        : Promise.resolve<Set<string> | null>(null),
      colorSearch
        ? fetchColorMatchedResults({
            database,
            color: colorSearch,
            maxDistance: colorTolerance,
            selectedFacets,
          })
        : Promise.resolve<RankedColorResult[] | null>(null),
    ]);
    const colorAllowedPaths = colorMatches
      ? new Set(colorMatches.map((candidate) => candidate.path))
      : null;
    const colorMap = colorMatches
      ? new Map(colorMatches.map((candidate) => [candidate.path, candidate]))
      : null;
    const allowedPaths = facetAllowedPaths ?? colorAllowedPaths;
    const [keywordResults, vectorResults] = await Promise.all([
      fetchKeywordRanking({ database, query: keywordQuery }),
      rankEmbeddingsByVector({
        database: vectorDatabase,
        queryVector: textVector,
        modelId,
      }).catch((err) => {
        // While the embeddings DB is still downloading (or genuinely
        // absent), the vector table is missing. Degrade to keyword-only ranking
        // instead of discarding the already-computed keyword results (HIGH-8).
        if (isMissingEmbeddingsTableError(err)) {
          return [] as RankedVectorResult[];
        }
        throw err;
      }),
    ]);
    const fusedResults = fuseRankingsWithRrf({
      keywordResults,
      vectorResults,
    });
    const filteredResults = allowedPaths
      ? fusedResults.filter((candidate) => isPathOrClipAllowed(allowedPaths, candidate.path))
      : fusedResults;
    const pageSlice = filteredResults.slice(page * pageSize, (page + 1) * pageSize);
    const details = await fetchResultsByPaths(
      database,
      pageSlice.map((candidate) => candidate.path),
    );
    const detailMap = new Map(details.map((row) => [row.path, row]));

    const resolvedRows: SearchResultRow[] = [];
    for (const candidate of pageSlice) {
      const row = detailMap.get(candidate.path);
      if (!row) {
        continue;
      }

      resolvedRows.push({
        ...row,
        snippet: getResultSnippet(row),
        bm25: candidate.bm25,
        similarity: candidate.similarity,
        rrfScore: candidate.rrfScore,
        matchingColor: (colorMap?.get(candidate.path) ?? colorMap?.get(clipPathOf(candidate.path)))
          ?.matchingColor,
      });
    }

    return {
      data: resolvedRows,
      prev: page <= 0 ? undefined : page - 1,
      next: filteredResults.length > (page + 1) * pageSize ? page + 1 : undefined,
      query: textQuery,
    };
  } catch (err) {
    if (isMissingEmbeddingsTableError(err)) {
      return { data: [], query: textQuery, prev: undefined, next: undefined };
    }

    console.error(`Failed to fetch hybrid results for ${textQuery}`, err);
    throw err;
  }
};

export const fetchTags = async (opts: {
  database: Database;
  pageSize: number;
  page: number;
  minCount?: number;
}): Promise<{ data: { tag: string; count: number }[] }> => {
  const { database, pageSize, page, minCount } = opts;

  try {
    const result = (await exec(
      database,
      `SELECT *
        FROM tags
        WHERE count >= ?
        ORDER BY count DESC
        LIMIT ?
        OFFSET ?`,
      [minCount ?? 0, pageSize, page * pageSize],
    )) as unknown as { data: any[] };
    result.data = result.data.map((row) => {
      return { tag: row[0], count: row[1] };
    });
    return result;
  } catch (err) {
    console.error(`Failed to fetch tags, page: ${page} size: ${pageSize}`, err);
    throw err;
  }
};

export const fetchRecentResults = async (opts: {
  database: Database;
  pageSize: number;
}): Promise<SearchResultRow[]> => {
  const { database, pageSize } = opts;
  // Scenes are excluded in the query, not after it: dropped after the LIMIT, a
  // recent long clip's sixty moments shortened the page, and callers read a
  // short page as the end of the list.
  const notScene = notSceneSql(searchMetadataColumns(database));

  try {
    const recentResults = await exec(
      database,
      `SELECT ${IMAGE_COLUMN_SELECTS.join(", ")}
        FROM images
        LEFT JOIN metadata m ON m.path = images.path
        WHERE ${NORMALIZED_IMAGE_DATE_SQL} != ''${notScene ? ` AND ${notScene}` : ""}
        ORDER BY ${NORMALIZED_IMAGE_DATE_SQL} DESC
        LIMIT ?`,
      [pageSize],
    );

    const rows = await attachMediaMetadata(
      database,
      withoutScenes(mapImageRows(recentResults.data as unknown as any[][])),
    );

    return rows.map((row) => ({
      ...row,
      snippet: row.alt_text || row.subject || row.tags || row.filename,
    }));
  } catch (err) {
    console.error(`Failed to fetch recent results`, err);
    throw err;
  }
};

export const fetchMemoryCandidates = async (opts: {
  database: Database;
  todayDate: string;
}): Promise<Array<SearchResultRow & { isoDate: string }>> => {
  const { database, todayDate } = opts;
  const excludeYear = todayDate.slice(0, 4);
  // Which rows are clips comes with the query, not a second lookup: the
  // candidates are the whole dated archive, past any IN-list one could bind.
  const media = hasMediaColumns(database);

  try {
    const result = await exec(
      database,
      `SELECT ${IMAGE_COLUMN_SELECTS.join(", ")}, ${NORMALIZED_IMAGE_DATE_SQL} AS isoDate${
        media ? ", m.media_kind, m.duration_seconds, m.iso8601" : ""
      }
        FROM images
        LEFT JOIN metadata m ON m.path = images.path
        WHERE ${NORMALIZED_IMAGE_DATE_SQL} != ''
          AND substr(${NORMALIZED_IMAGE_DATE_SQL}, 1, 4) != ?
        ORDER BY isoDate DESC`,
      [excludeYear],
    );

    return withoutScenes(
      (result.data as unknown as any[][]).map((row) => {
        const imageValues = row.slice(0, IMAGE_COLUMNS.length);
        const resolved: Record<string, any> = {};
        IMAGE_COLUMNS.forEach((column, index) => {
          resolved[column] = imageValues[index];
        });

        const isoDate = String(row[IMAGE_COLUMNS.length] ?? "");
        const mediaKind = media ? row[IMAGE_COLUMNS.length + 1] : null;
        const durationSeconds = media ? row[IMAGE_COLUMNS.length + 2] : null;
        // A clip's EXIF text is empty, so its tile reads the date from here.
        const capturedAtLocal = media ? row[IMAGE_COLUMNS.length + 3] : null;
        return {
          ...(resolved as SearchResultRow),
          isoDate,
          snippet: resolved.alt_text || resolved.subject || resolved.tags || resolved.filename,
          ...(mediaKind === MEDIA_KIND_VIDEO
            ? {
                mediaKind: MEDIA_KIND_VIDEO,
                ...(typeof durationSeconds === "number" ? { durationSeconds } : {}),
                ...(typeof capturedAtLocal === "string" && capturedAtLocal
                  ? { capturedAtLocal }
                  : {}),
              }
            : {}),
        };
      }),
    );
  } catch (err) {
    console.error("Failed to fetch memory candidates", err);
    throw err;
  }
};

export const fetchRandomResults = async (opts: {
  database: Database;
  pageSize: number;
  excludePaths?: string[];
}): Promise<SearchResultRow[]> => {
  const { database, pageSize, excludePaths = [] } = opts;

  try {
    const placeholders = excludePaths.map(() => "?").join(", ");
    // Scenes are excluded in the query (see fetchRecentResults): one scene in a
    // draw made a short page, which ended the random grid for good.
    const notScene = notSceneSql(searchMetadataColumns(database));
    const conditions = [
      excludePaths.length > 0 ? `images.path NOT IN (${placeholders})` : "",
      notScene,
    ].filter(Boolean);
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const randomResults = await exec(
      database,
      `SELECT ${IMAGE_COLUMN_SELECTS.join(", ")}
        FROM images
        ${notScene ? "LEFT JOIN metadata m ON m.path = images.path" : ""}
        ${whereClause}
        ORDER BY RANDOM()
        LIMIT ?`,
      [...excludePaths, pageSize],
    );

    const rows = await attachMediaMetadata(
      database,
      withoutScenes(mapImageRows(randomResults.data as unknown as any[][])),
    );

    return rows.map((row) => ({
      ...row,
      snippet: row.alt_text || row.subject || row.tags || row.filename,
    }));
  } catch (err) {
    console.error(`Failed to fetch random results`, err);
    throw err;
  }
};

export type RandomPhotoRow = {
  path: string;
  exif: string;
  geocode: string;
  colors?: string;
  /** "video" for a clip, whose slide is the poster frame extracted from it. */
  mediaKind?: string | undefined;
  durationSeconds?: number | undefined;
  /** When it was taken, from `metadata`: a clip has no date in its EXIF text. */
  capturedAtLocal?: string | undefined;
  /** Place-derived UTC offset at capture time. */
  captureOffset?: string | undefined;
  /** Where it was taken, from `metadata`: a clip has no GPS in its EXIF text. */
  latDeg?: number | undefined;
  lngDeg?: number | undefined;
};

export const fetchSlideshowPhotos = async (opts: {
  database: Database;
  filter?: string;
}): Promise<RandomPhotoRow[]> => {
  const { database, filter = "%" } = opts;

  try {
    const result = await exec(
      database,
      `SELECT path, exif, geocode, colors
      FROM images
      WHERE path LIKE ?`,
      [`../albums/${filter}/%`],
    );

    return attachMediaMetadata(
      database,
      withoutScenes(
        (result.data as unknown as string[][]).map((row) => ({
          path: row[0] ?? "",
          exif: row[1] ?? "",
          geocode: row[2] ?? "",
          colors: row[3] ?? "",
        })),
      ),
    );
  } catch (err) {
    console.error(`Failed to fetch slideshow photos`, err);
    throw err;
  }
};

export const fetchRandomPhoto = async (opts: {
  database: Database;
  filter?: string;
}): Promise<RandomPhotoRow[]> => {
  const { database, filter = "%" } = opts;

  try {
    const result = await exec(
      database,
      // A handful of rows rather than one, so that a scene landing on the draw
      // does not turn into an empty result.
      `SELECT path, exif, geocode
      FROM images
      WHERE path LIKE ?
      ORDER BY RANDOM()
      LIMIT 8`,
      [`../albums/${filter}/%`],
    );
    const rows = withoutScenes(
      (result.data as unknown as string[][]).map((values) => ({ path: values[0] ?? "", values })),
    );
    const row = rows[0]?.values;
    if (!row) {
      return [];
    }
    return [
      {
        path: row[0] ?? "",
        exif: row[1] ?? "",
        geocode: row[2] ?? "",
      },
    ];
  } catch (err) {
    console.error(`Failed to fetch random photo`, err);
    throw err;
  }
};

export type GuessRegionOption = { country: string; count: number };

/** Fetches distinct countries with GPS-tagged photo counts, sorted by count. */
export const fetchGuessRegions = async (opts: {
  database: Database;
}): Promise<GuessRegionOption[]> => {
  try {
    const result = await exec(
      opts.database,
      `SELECT images.geocode ${GUESS_FROM} WHERE ${guessPlacedWhere(opts.database)}`,
      [],
    );
    const counts = new Map<string, number>();
    for (const row of result.data as unknown as string[][]) {
      const country = getGeocodeCountry(row[0]);
      if (!country) continue;
      counts.set(country, (counts.get(country) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .filter(([, count]) => count >= 3)
      .map(([country, count]) => ({ country, count }))
      .sort((a, b) => b.count - a.count);
  } catch (err) {
    console.error("Failed to fetch guess regions", err);
    return [];
  }
};

// A Guess round is a photograph or a clip with a place. A photograph's place is
// in its EXIF text; a clip's is only in `metadata` (its EXIF text is "{}"), so
// drawing by EXIF alone never dealt a clip. A clip's minute moments carry its
// place but are not rounds of their own.
const GUESS_FROM = "FROM images LEFT JOIN metadata m ON m.path = images.path";
const GUESS_COLUMNS = "images.path, images.exif, images.geocode, m.lat_deg, m.lng_deg";
const guessPlacedWhere = (database: Database): string =>
  [
    "(images.exif LIKE '%GPSLatitude%' OR m.lat_deg IS NOT NULL)",
    notSceneSql(searchMetadataColumns(database)),
  ]
    .filter(Boolean)
    .join(" AND ");

const asText = (value: unknown): string => (typeof value === "string" ? value : "");

const toGuessRow = (row: unknown[]): RandomPhotoRow => {
  const latDeg = row[3];
  const lngDeg = row[4];
  return {
    path: asText(row[0]),
    exif: asText(row[1]),
    geocode: asText(row[2]),
    ...(typeof latDeg === "number" && typeof lngDeg === "number" ? { latDeg, lngDeg } : {}),
  };
};

/** Rows for the given paths, in that order; unknown paths are skipped. */
const fetchGuessRowsByPaths = async (
  database: Database,
  paths: readonly string[],
): Promise<RandomPhotoRow[]> => {
  if (paths.length === 0) return [];
  const result = await exec(
    database,
    `SELECT ${GUESS_COLUMNS} ${GUESS_FROM} WHERE images.path IN (${paths.map(() => "?").join(",")})`,
    [...paths],
  );
  const rowMap = new Map(
    (result.data as unknown as unknown[][]).map((row) => [asText(row[0]), toGuessRow(row)]),
  );
  return paths.flatMap((p) => {
    const row = rowMap.get(p);
    return row ? [row] : [];
  });
};

export const fetchGuessPhotos = async (opts: {
  database: Database;
  count: number;
  filter?: string;
  region?: string;
  seed?: string;
  /** Deal exactly these photographs, in this order, instead of drawing. */
  paths?: readonly string[];
}): Promise<RandomPhotoRow[]> => {
  const { database, count, filter = "%", region, seed, paths } = opts;
  if (paths) return fetchGuessRowsByPaths(database, paths.slice(0, count));

  const baseWhere = `images.path LIKE ? AND ${guessPlacedWhere(database)}`;
  const regionClause = region
    ? ` AND (images.geocode LIKE '%\n' || ? OR images.geocode LIKE '%\n' || ? || '\n%')`
    : "";
  const baseParams: (string | number)[] = [`../albums/${filter}/%`];
  if (region) {
    baseParams.push(region, region);
  }

  try {
    if (!seed) {
      const result = await exec(
        database,
        `SELECT ${GUESS_COLUMNS} ${GUESS_FROM}
         WHERE ${baseWhere}${regionClause}
         ORDER BY RANDOM() LIMIT ?`,
        [...baseParams, count],
      );
      return (result.data as unknown as unknown[][]).map(toGuessRow);
    }

    // Seeded: fetch all matching paths, shuffle deterministically, then
    // fetch full rows for the selected subset.
    const allResult = await exec(
      database,
      `SELECT images.path ${GUESS_FROM} WHERE ${baseWhere}${regionClause}`,
      baseParams,
    );
    const allPaths = (allResult.data as unknown as string[][])
      .map((r) => r[0])
      .filter((p): p is string => p !== undefined);
    return fetchGuessRowsByPaths(database, seededShuffle(allPaths, seed).slice(0, count));
  } catch (err) {
    console.error(`Failed to fetch guess photos`, err);
    throw err;
  }
};

/** Fisher-Yates shuffle with a seeded PRNG. Returns a new array. */
export const seededShuffle = <T>(arr: T[], seed: string): T[] => {
  const result = [...arr];
  const rng = mulberry32(hashSeed(seed));
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    // invariant: i and j are valid indices within result
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
};
