import { useLayoutEffect, useRef } from "react";
import { getResizedAlbumImageSrc } from "../../util/getResizedAlbumImageSrc";
import type { SlideshowHistoryState } from "../../util/slideshowHistory";
import styles from "./SlideshowFilmstrip.module.css";

export function SlideshowFilmstrip({
  state: { history, index },
  onSelect,
}: {
  state: SlideshowHistoryState;
  onSelect: (position: number) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = strip.current;
    const item = row?.children[index] as HTMLElement | undefined;
    if (row && item) row.scrollLeft = item.offsetLeft - (row.clientWidth - item.clientWidth) / 2;
  }, [index, history]);
  if (history.length < 2) return null;
  return (
    <div className={styles.strip} ref={strip} role="group" aria-label="Slideshow history">
      {history.map(({ seed, companions }, position) => {
        const name = seed.path.split("/").pop();
        return (
          <button
            type="button"
            key={position + "-" + seed.path}
            aria-label={`Slide ${position + 1}, ${name}${companions.length ? " and " + companions.length + " more" : ""}`}
            className={styles.slide}
            aria-current={position === index}
            tabIndex={position === index ? 0 : -1}
            onKeyDown={(event) => {
              const target = (
                {
                  ArrowLeft: position - 1,
                  ArrowRight: position + 1,
                  Home: 0,
                  End: history.length - 1,
                } as Record<string, number>
              )[event.key];
              if (typeof target === "number") {
                event.stopPropagation();
                event.preventDefault();
                (strip.current?.children[target] as HTMLElement | undefined)?.focus();
              }
            }}
            onClick={() => onSelect(position)}
          >
            {/* Keep small thumbnails out of the service worker's recent full-size photographs. */}
            <img
              src={getResizedAlbumImageSrc(seed.path)}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          </button>
        );
      })}
    </div>
  );
}
