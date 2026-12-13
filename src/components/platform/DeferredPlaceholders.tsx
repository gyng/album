import styles from "./DeferredPlaceholders.module.css";

export const MapPlaceholder = () => <p className={styles.map}>Loading map…</p>;
export const WorldPlaceholder = () => <p className={styles.world}>Loading map…</p>;
export const GuessPlaceholder = () => <div className={styles.guess} />;
export const SimilarPlaceholder = () => (
  <p className={styles.similarPhotosStatus}>Loading similar photos…</p>
);
