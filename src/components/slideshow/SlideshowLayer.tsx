import React, { memo, useCallback, useLayoutEffect, useRef } from "react";
import { getResizedAlbumVideoSrc } from "../../util/getResizedAlbumImageSrc";
import type { CrossfadeLayer } from "../../util/slideshowCrossfade";
import type { DragPeek } from "./SlideshowDragPreview";
import styles from "./SlideshowShared.module.css";

export type LayerDrag = {
  x: number;
  key?: string;
  settling: boolean;
  peek?: DragPeek;
};

type LayerProps = {
  layer: CrossfadeLayer;
  isTop: boolean;
  pressed: boolean;
  cover: boolean;
  muted: boolean;
  loop: boolean;
  alt: string;
  drag: LayerDrag | null;
  waitingForSwipe: boolean;
  topRef: React.RefObject<HTMLElement | null>;
  registerVideo: (key: string, element: HTMLVideoElement | null) => void;
  onClipError: (path: string) => void;
  onClipEnd: () => void;
  onFadeEnd: (key: string) => void;
  onSettle: () => void;
  handlers: Pick<
    React.HTMLAttributes<HTMLElement>,
    "onPointerDown" | "onPointerMove" | "onPointerCancel" | "onPointerUp" | "onClick"
  >;
};

// A layer's media node lives from preload through fade-out. Changing which
// layer receives gestures must not detach a video or interrupt its sound ramp.
export const SlideshowLayer = memo(function SlideshowLayer({
  layer,
  isTop,
  pressed,
  cover,
  muted,
  loop,
  alt,
  drag,
  waitingForSwipe,
  topRef,
  registerVideo,
  onClipError,
  onClipEnd,
  onFadeEnd,
  onSettle,
  handlers,
}: LayerProps) {
  const { key, slide, exit, loaded } = layer;
  const element = useRef<HTMLElement | null>(null);
  const attach = useCallback(
    (node: HTMLElement | null) => {
      if (node instanceof HTMLVideoElement) registerVideo(key, node);
      else if (element.current instanceof HTMLVideoElement) registerVideo(key, null);
      element.current = node;
    },
    [key, registerVideo],
  );

  useLayoutEffect(() => {
    if (!isTop) return;
    topRef.current = element.current;
    return () => {
      topRef.current = null;
    };
  }, [isTop, topRef]);

  // The finger writes transform directly. React takes over at release,
  // retaining each outgoing layer's offset independently of later gestures.
  const springBack = drag?.settling && drag.key === key && drag.x === 0;
  const live = isTop && drag && !drag.settling;
  const offset = live ? undefined : springBack ? 0 : loaded ? exit?.pendingX : exit?.targetX;
  const common = {
    ref: attach,
    className: [
      slide.remix ? styles.remixGrid : styles.image,
      !slide.remix && cover && styles.cover,
      !loaded && styles.layerHidden,
      (springBack || exit) && styles.layerSettling,
      !isTop && styles.backdropLayer,
    ]
      .filter(Boolean)
      .join(" "),
    style: {
      ...(isTop ? { touchAction: "none" as const } : {}),
      ...(offset !== undefined ? { transform: `translateX(${offset}px)` } : {}),
    },
    ...(pressed ? { "data-pressed": "true" } : {}),
    ...(isTop ? handlers : { "aria-hidden": true as const }),
    onTransitionEnd(event: React.TransitionEvent) {
      if (event.target !== event.currentTarget) return;
      if (event.propertyName === "opacity" && !isTop && !loaded) onFadeEnd(key);
      if (
        event.propertyName === "transform" &&
        drag?.settling &&
        !waitingForSwipe &&
        drag.key === key
      )
        onSettle();
    },
  };

  if (slide.remix) {
    return (
      <div {...common} data-count={slide.cells.length}>
        {slide.cells.map((cell, index) => (
          <div key={cell.path} className={styles.remixCell}>
            <img
              className={styles.remixImage}
              src={cell.src}
              data-media-kind="photo"
              alt={isTop && index === 0 ? alt : ""}
              {...(!isTop || index !== 0 ? { "aria-hidden": true } : {})}
              decoding="async"
            />
          </div>
        ))}
      </div>
    );
  }

  const seed = slide.cells[0]!;
  if (seed.mediaKind === "video") {
    return (
      // Personal clips have no caption track and start muted by default.
      // oxlint-disable-next-line jsx-a11y/media-has-caption
      <video
        {...common}
        data-media-kind="video"
        src={getResizedAlbumVideoSrc(seed.path)}
        poster={seed.src}
        muted={muted}
        playsInline
        loop={loop}
        preload="auto"
        {...(isTop
          ? { "aria-label": alt, onError: () => onClipError(seed.path), onEnded: onClipEnd }
          : {})}
      />
    );
  }
  return (
    <img
      {...common}
      data-media-kind="photo"
      src={seed.src}
      alt={isTop ? alt : ""}
      decoding="async"
    />
  );
});
