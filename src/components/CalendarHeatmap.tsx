import { formatMediaCountOf } from "../util/mediaCount";
import { AppLink as Link } from "./platform";
import React from "react";
import { useNearViewport } from "./useNearViewport";
import { getRelativeTimeString } from "../util/time";
import styles from "./CalendarHeatmap.module.css";
import type { TimelineEntry } from "../util/pageDataTypes";
import {
  formatCalendarLongDate,
  formatCalendarShortDate,
  formatCalendarWeekday,
  getCalendarDominantColor,
  getCalendarLevel,
  getCalendarPopupStyle,
  getCalendarWeekIndex,
  getCalendarYearDates,
} from "./calendarHeatmapModel";
const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const WEEKDAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];
const EMPTY_HIGHLIGHTED_DATES: string[] = [];
const EMPTY_HIGHLIGHTED_YEARS: number[] = [];
const EMPTY_DATE_SET = new Set<string>();

const LEVEL_CLASSES = [styles.level0, styles.level1, styles.level2, styles.level3, styles.level4];

const CalendarHeatmapYear = React.memo(
  ({
    dates,
    entriesByDate,
    effectiveTodayDate,
    highlightedDates,
    isHighlightedYear,
    onSelectDate,
    openPopup,
    closePopupSoon,
    selectedDate,
    showWeekdayLabels,
    year,
  }: {
    dates: string[];
    entriesByDate: Map<string, TimelineEntry[]>;
    effectiveTodayDate: string | null;
    highlightedDates: Set<string>;
    isHighlightedYear: boolean;
    onSelectDate: (date: string) => void;
    openPopup: (date: string, target: HTMLElement) => void;
    closePopupSoon: () => void;
    selectedDate: string | null;
    showWeekdayLabels: boolean;
    year: number;
  }) => {
    // Render every populated day up front for links, keyboard navigation and
    // selection. Older years need their hundreds of empty hover targets only
    // once they approach the viewport. The fixed 54 × 7 grid reserves the space.
    const grid = React.useRef<HTMLDivElement>(null);
    const near = useNearViewport(grid, { once: true });
    const fullGrid = showWeekdayLabels || near;
    const startOffset = new Date(Date.UTC(year, 0, 1)).getUTCDay();
    return (
      <section className={styles.yearSection} aria-label={`${year} timeline`}>
        <div className={styles.yearHeaderRow}>
          <h2
            data-year-heading={year}
            className={[
              styles.yearHeading,
              isHighlightedYear ? styles.highlightedYearHeading : "",
            ].join(" ")}
          >
            {year}
          </h2>
        </div>

        <div className={styles.yearTrack}>
          <div className={styles.weekdaySpacer} aria-hidden="true" />

          <div className={styles.months} aria-hidden="true">
            {MONTH_LABELS.map((monthLabel, monthIndex) => {
              const monthDate = new Date(Date.UTC(year, monthIndex, 1));
              return (
                <span
                  key={`${year}-${monthLabel}`}
                  className={styles.monthLabel}
                  style={{ gridColumnStart: getCalendarWeekIndex(monthDate) + 1 }}
                >
                  {monthLabel}
                </span>
              );
            })}
          </div>

          {showWeekdayLabels ? (
            <div className={styles.weekdays} aria-hidden="true">
              {WEEKDAY_LABELS.map((label, i) => (
                <span key={`${year}-weekday-${i}`} className={styles.weekdayLabel}>
                  {label}
                </span>
              ))}
            </div>
          ) : null}

          <div className={styles.grid} ref={grid}>
            {dates.map((date, index) => {
              const entries = entriesByDate.get(date);
              if (
                !fullGrid &&
                !entries &&
                date !== effectiveTodayDate &&
                date !== selectedDate &&
                !highlightedDates.has(date)
              )
                return null;
              const dateEntries = entries ?? [];
              const count = dateEntries.length;
              const formattedDate = formatCalendarShortDate(date);
              const isSelected = selectedDate === date;
              const isHighlighted = highlightedDates.has(date);
              const isToday = effectiveTodayDate != null && date === effectiveTodayDate;
              const isFuture = effectiveTodayDate != null && date > effectiveTodayDate;
              const isInteractive = count > 0 && !isFuture;

              const colour =
                isInteractive && !isToday ? getCalendarDominantColor(dateEntries, count) : null;
              // Sparse grids place each date explicitly. Once filled, column
              // flow only needs the weekday of New Year's Day.
              const slot = startOffset + index;
              const style =
                !fullGrid || index === 0 || colour
                  ? {
                      ...(!fullGrid ? { gridColumnStart: Math.floor(slot / 7) + 1 } : {}),
                      ...(!fullGrid || index === 0 ? { gridRowStart: (slot % 7) + 1 } : {}),
                      ...(colour ? { backgroundColor: colour } : {}),
                    }
                  : undefined;

              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  className={[
                    styles.cell,
                    isInteractive
                      ? LEVEL_CLASSES[getCalendarLevel(count)]
                      : isFuture
                        ? styles.future
                        : styles.level0,
                    isToday ? styles.today : "",
                    isSelected ? styles.selected : "",
                    isHighlighted ? styles.memoryHighlighted : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={style}
                  aria-label={
                    isInteractive
                      ? `${formattedDate}: ${formatMediaCountOf(dateEntries)}`
                      : `${formattedDate}: ${isFuture ? "future date" : "no photos"}`
                  }
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={isSelected}
                  aria-disabled={!isInteractive}
                  tabIndex={isInteractive ? undefined : -1}
                  onClick={isInteractive ? () => onSelectDate(date) : undefined}
                  onMouseEnter={(event) => openPopup(date, event.currentTarget)}
                  onMouseLeave={closePopupSoon}
                  onFocus={(event) => openPopup(date, event.currentTarget)}
                  onBlur={closePopupSoon}
                />
              );
            })}
          </div>
        </div>
      </section>
    );
  },
);

CalendarHeatmapYear.displayName = "CalendarHeatmapYear";

export const CalendarHeatmap = ({
  entries,
  selectedDate,
  onSelectDate,
  todayDate,
  highlightedDates = EMPTY_HIGHLIGHTED_DATES,
  highlightedYears = EMPTY_HIGHLIGHTED_YEARS,
  scrollToDate,
}: {
  entries: TimelineEntry[];
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
  todayDate?: string;
  highlightedDates?: string[];
  highlightedYears?: number[];
  scrollToDate?: string | null;
}) => {
  const entriesByDate = React.useMemo(() => {
    const grouped = new Map<string, TimelineEntry[]>();

    for (const entry of entries) {
      const existing = grouped.get(entry.date);
      if (existing) {
        existing.push(entry);
      } else {
        grouped.set(entry.date, [entry]);
      }
    }

    return grouped;
  }, [entries]);

  const years = React.useMemo(() => {
    return Array.from(
      new Set(entries.map((entry) => Number.parseInt(entry.date.slice(0, 4), 10))),
    ).sort((left, right) => right - left);
  }, [entries]);

  const yearGroups = React.useMemo(
    () => years.map((year) => ({ year, dates: getCalendarYearDates(year) })),
    [years],
  );
  // Completed years have no today or future cells. Keep their props stable
  // when hydration supplies the viewer's date.
  const todayYear = todayDate ? Number(todayDate.slice(0, 4)) : Infinity;
  const highlightedDatesByYear = React.useMemo(() => {
    const grouped = new Map<number, Set<string>>();

    for (const date of highlightedDates) {
      const year = Number.parseInt(date.slice(0, 4), 10);
      const existing = grouped.get(year);
      if (existing) {
        existing.add(date);
      } else {
        grouped.set(year, new Set([date]));
      }
    }

    return grouped;
  }, [highlightedDates]);
  const highlightedYearSet = React.useMemo(() => new Set(highlightedYears), [highlightedYears]);

  const [popupState, setPopupState] = React.useState<{
    date: string;
    rect: DOMRect;
  } | null>(null);
  const popupCloseTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (popupCloseTimer.current) {
        clearTimeout(popupCloseTimer.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (!scrollToDate) {
      return;
    }

    const target = document.querySelector<HTMLElement>(`[data-date="${scrollToDate}"]`);
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target?.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "nearest",
      inline: "nearest",
    });
  }, [scrollToDate]);

  const closePopupSoon = React.useCallback(() => {
    if (popupCloseTimer.current) {
      clearTimeout(popupCloseTimer.current);
    }

    popupCloseTimer.current = setTimeout(() => {
      setPopupState(null);
    }, 120);
  }, []);

  const openPopup = React.useCallback((date: string, target: HTMLElement) => {
    if (popupCloseTimer.current) {
      clearTimeout(popupCloseTimer.current);
    }

    setPopupState({ date, rect: target.getBoundingClientRect() });
  }, []);

  const popupEntries = popupState ? (entriesByDate.get(popupState.date) ?? []) : [];
  const popupPreview = popupEntries[0] ?? null;

  return (
    <div className={styles.heatmap}>
      <div className={styles.yearsScroller}>
        {yearGroups.map((group) => (
          <CalendarHeatmapYear
            key={group.year}
            year={group.year}
            dates={group.dates}
            entriesByDate={entriesByDate}
            effectiveTodayDate={group.year >= todayYear ? (todayDate ?? null) : null}
            highlightedDates={highlightedDatesByYear.get(group.year) ?? EMPTY_DATE_SET}
            isHighlightedYear={highlightedYearSet.has(group.year)}
            onSelectDate={onSelectDate}
            openPopup={openPopup}
            closePopupSoon={closePopupSoon}
            selectedDate={selectedDate?.startsWith(`${group.year}-`) ? selectedDate : null}
            showWeekdayLabels={group.year === yearGroups[0]?.year}
          />
        ))}
      </div>

      {popupState ? (
        <div
          className={styles.popup}
          style={getCalendarPopupStyle(popupState.rect, window.innerWidth)}
          onMouseEnter={() => {
            if (popupCloseTimer.current) {
              clearTimeout(popupCloseTimer.current);
            }
          }}
          onMouseLeave={() => setPopupState(null)}
        >
          {popupPreview ? (
            <>
              <Link
                href={popupPreview.href}
                className={styles.popupLink}
                aria-label={`View ${formatCalendarShortDate(popupState.date)} preview`}
              >
                <img
                  src={popupPreview.src.src}
                  className={styles.popupImage}
                  width={popupPreview.placeholderWidth}
                  height={popupPreview.placeholderHeight}
                  style={{ backgroundColor: popupPreview.placeholderColor }}
                  alt=""
                />

                <div className={styles.popupDetails}>
                  <strong>{popupPreview.album}</strong>
                  <br />
                  <span>{formatCalendarWeekday(popupState.date)}</span>
                  <br />
                  <span>{formatCalendarLongDate(popupState.date)}</span>
                  <br />
                  <span>{getRelativeTimeString(new Date(`${popupState.date}T12:00:00`))}</span>
                </div>
              </Link>

              {popupEntries.length > 1 ? (
                <button
                  type="button"
                  className={styles.moreButton}
                  onClick={() => {
                    onSelectDate(popupState.date);
                    setPopupState(null);
                  }}
                >
                  +{popupEntries.length - 1} more
                </button>
              ) : null}
            </>
          ) : (
            <div className={styles.popupDetails}>
              <strong>{formatCalendarWeekday(popupState.date)}</strong>
              <br />
              <span>{formatCalendarLongDate(popupState.date)}</span>
              <br />
              <span>{getRelativeTimeString(new Date(`${popupState.date}T12:00:00`))}</span>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
