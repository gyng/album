import { useRef } from "react";
import type { StatsWorldMapProps } from "./StatsWorldMap";
import styles from "./StatsWorldMap.module.css";
import { useClientComponents } from "./platform";
import { useNearViewport } from "./useNearViewport";

// Reserve the map's full height before the reader reaches Places. Once mounted,
// keep their zoom and pan when they scroll away or switch to a chart.
export const StatsWorldMapDeferred = (props: StatsWorldMapProps) => {
  const { StatsWorldMap } = useClientComponents();
  const box = useRef<HTMLDivElement>(null);
  const visited = useNearViewport(box, { once: true });

  return (
    <div ref={box} className={styles.container}>
      <div className={styles.shell}>
        <div className={styles.map}>{visited && <StatsWorldMap {...props} />}</div>
      </div>
    </div>
  );
};
