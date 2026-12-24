import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { InteractiveBlock } from "../services/types";
import { Button, Caption, Heading, Icon } from "./ui";
import styles from "./InteractiveBlock.module.css";

type FullscreenHost = HTMLElement & { webkitRequestFullscreen?: () => void };

const enterFullscreen = (host: FullscreenHost) => {
  if (host.requestFullscreen) host.requestFullscreen().catch(() => {});
  else host.webkitRequestFullscreen?.();
};

// One runs at a time: two WebGL pieces at once can stall a phone.
let running: string | null = null;
const listeners = new Set<() => void>();
const run = (id: string | null) => {
  running = id;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * A piece that runs in the page, shown as its still until it is started. Its
 * frame has an origin of its own (no `allow-same-origin`), so it can reach
 * neither this page nor its storage, and it is removed, not hidden, when stopped.
 */
export const InteractiveBlockEl = ({ block }: { block: InteractiveBlock }) => {
  const { id, data, _build: build } = block;
  const playing = useSyncExternalStore(
    subscribe,
    () => running === id,
    () => false,
  );
  // A new key is a new frame, which is what starting again means.
  const [attempt, setAttempt] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const canFill = useSyncExternalStore(
    () => () => {},
    // An iPhone can fill its screen with a video and nothing else.
    () => document.fullscreenEnabled || "webkitRequestFullscreen" in document.body,
    () => true,
  );
  useEffect(
    () => () => {
      if (running === id) run(null);
    },
    [id],
  );

  return (
    <div
      id={id}
      className={styles.block}
      style={{ "--piece-ratio": build.width / build.height } as React.CSSProperties}
    >
      <div ref={stageRef} className={styles.stage}>
        {playing ? (
          <iframe
            key={attempt}
            src={build.src}
            title={data.title}
            sandbox="allow-scripts allow-pointer-lock"
            allow="fullscreen; autoplay"
            referrerPolicy="no-referrer"
            onLoad={(event) => event.currentTarget.focus({ preventScroll: true })}
          />
        ) : (
          // The same as Play below, for a pointer: named and focused once, there.
          <button
            type="button"
            className={styles.start}
            onClick={() => run(id)}
            tabIndex={-1}
            aria-hidden="true"
          >
            <img
              alt=""
              loading="lazy"
              decoding="async"
              width={build.width}
              height={build.height}
              src={build.srcset[0]?.src}
              srcSet={build.srcset.map(({ src, width }) => `${src} ${width}w`).join(", ")}
              sizes={`min(100vw, ${Math.round((80 * build.width) / build.height)}vh)`}
            />
            <span className={styles.playMark}>
              <Icon kind="play" />
            </span>
          </button>
        )}
      </div>
      <div className={styles.label}>
        <div className={styles.controls}>
          <Button
            onClick={() => run(playing ? null : id)}
            aria-label={`${playing ? "Stop" : "Play"} ${data.title}`}
          >
            <Icon kind={playing ? "close" : "play"} /> {playing ? "Stop" : "Play"}
          </Button>
          <Button
            aria-label={`Restart ${data.title}`}
            disabled={!playing}
            onClick={() => setAttempt((count) => count + 1)}
          >
            Restart
          </Button>
          {canFill ? (
            <Button
              aria-label={`Fullscreen ${data.title}`}
              onClick={() => {
                run(id);
                if (stageRef.current) enterFullscreen(stageRef.current);
              }}
            >
              <Icon kind="expand" /> Fullscreen
            </Button>
          ) : null}
        </div>
        <div className={styles.words}>
          <Heading level={2} as="h2">
            <a href={`#${encodeURIComponent(id)}`}>{data.title}</a>
          </Heading>
          {data.description ? <p>{data.description}</p> : null}
          <Caption>{[data.date?.slice(0, 4), data.medium].filter(Boolean).join(" · ")}</Caption>
          <div className={styles.links}>
            <a href={build.src} target="_blank" rel="noopener noreferrer">
              Open on its own
            </a>
            {data.code ? (
              <a href={data.code} target="_blank" rel="noopener noreferrer">
                Source code
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
