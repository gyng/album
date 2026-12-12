// https://www.builder.io/blog/relative-time

// ICU formatter construction is expensive enough to stall slideshow drags.
// Cache the formatters, not their output: relative ages must keep advancing.
const relativeTimeFormatters = new Map<string, Intl.RelativeTimeFormat>();

const DAY_SECONDS = 86_400;
const cutoffs = [60, 3600, DAY_SECONDS, DAY_SECONDS * 7, DAY_SECONDS * 30, Infinity];
const units = ["second", "minute", "hour", "day", "week", "month"] as const;

const completedYears = (startMs: number, endMs: number): number => {
  const anniversary = new Date(startMs);
  const endYear = new Date(endMs).getUTCFullYear();
  const years = endYear - anniversary.getUTCFullYear();
  const month = anniversary.getUTCMonth();
  anniversary.setUTCFullYear(endYear);
  // A leap-day anniversary falls on the last day of February in other years.
  if (anniversary.getUTCMonth() !== month) anniversary.setUTCDate(0);
  return anniversary.getTime() > endMs ? years - 1 : years;
};

/**
 * Convert a date to a relative time string, such as
 * "a minute ago", "in 2 hours", "yesterday", "3 months ago", etc.
 * using Intl.RelativeTimeFormat
 */
export function getRelativeTimeString(
  date: Date | number,
  options?: { lang?: string; short?: boolean },
): string | null {
  const timeMs = typeof date === "number" ? date : date.getTime();
  if (!Number.isFinite(timeMs)) {
    return null;
  }

  // Use the document language by default. Inferring from `navigator` makes
  // statically rendered text differ between the build server and visitors.
  const { lang = "en-GB", short = false } = options ?? {};

  const now = Date.now();
  const elapsed = Math.abs(timeMs - now) / 1000;
  const direction = timeMs < now ? -1 : 1;
  const unitIndex = cutoffs.findIndex((cutoff) => elapsed < cutoff);
  const unit = units[unitIndex];
  if (unit === undefined) return null;
  const divisor = cutoffs[unitIndex - 1] ?? 1;
  const years =
    elapsed >= DAY_SECONDS * 365 ? completedYears(Math.min(timeMs, now), Math.max(timeMs, now)) : 0;
  const wholeUnits = Math.floor(elapsed / divisor);

  const key = JSON.stringify([lang, short]);
  let rtf = relativeTimeFormatters.get(key);
  if (!rtf) {
    rtf = new Intl.RelativeTimeFormat(lang, {
      numeric: "auto",
      style: short ? "narrow" : "long",
    });
    relativeTimeFormatters.set(key, rtf);
  }

  if (years > 0) return rtf.format(direction * years, "year");
  return rtf.format(direction * (unit === "month" ? Math.min(wholeUnits, 11) : wholeUnits), unit);
}
