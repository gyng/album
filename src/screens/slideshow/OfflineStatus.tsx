import { useEffect, useState } from "react";
import { usePublicConfig } from "../../components/platform";
import { Card, Heading, Caption } from "../../components/ui";
import { readOfflineStatus, type OfflineReading } from "../../util/slideshowOffline";
import styles from "./SlideshowDiagnosticsScreen.module.css";

export function OfflineStatus() {
  const { searchDatabaseUrl, searchEmbeddingsDatabaseUrl } = usePublicConfig();
  const [reading, setReading] = useState<OfflineReading>();
  useEffect(() => {
    let generation = 0;
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      const id = ++generation;
      void readOfflineStatus(searchDatabaseUrl, searchEmbeddingsDatabaseUrl).then((next) => {
        if (generation === id) setReading(next);
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      generation++;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [searchDatabaseUrl, searchEmbeddingsDatabaseUrl]);
  const available = reading?.availableBytes;
  return (
    <Card as="section" className={styles.section} role="group" aria-label="Offline readiness">
      <Heading level={2} as="h2">
        Offline readiness
      </Heading>
      {reading ? (
        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>Slideshow pages</dt>
            <dd>{reading.shell === null ? "Unknown" : reading.shell ? "Cached" : "Unavailable"}</dd>
          </div>
          <div className={styles.row}>
            <dt>Recent photographs</dt>
            <dd>{reading.photos ?? "Unknown"}</dd>
          </div>
          <div className={styles.row}>
            <dt>Photo database</dt>
            <dd>{reading.catalogue}</dd>
          </div>
          <div className={styles.row}>
            <dt>Embeddings</dt>
            <dd>{reading.embeddings}</dd>
          </div>
          <div className={styles.row}>
            <dt>Estimated site storage left</dt>
            <dd>
              {available == null
                ? "Unknown"
                : new Intl.NumberFormat("en-GB", {
                    style: "unit",
                    unit: "megabyte",
                    maximumFractionDigits: 1,
                  }).format(available / 1e6)}
            </dd>
          </div>
        </dl>
      ) : (
        <Caption>Checking browser storage…</Caption>
      )}
      <Caption>
        Only recent photographs in the active selection can play from the offline buffer. Clips use
        their posters.
      </Caption>
    </Card>
  );
}
