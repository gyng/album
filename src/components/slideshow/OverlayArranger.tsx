import React from "react";
import {
  movePiece,
  type OverlayPiece,
  type OverlayPosition,
  placedPieces,
  POSITIONS,
  type SlideshowOverlaySettings,
} from "../../util/slideshowOverlay";
import styles from "./OverlayArranger.module.css";

const PIECE_LABEL: Record<OverlayPiece, string> = {
  map: "Map",
  clock: "Clock",
  details: "Details",
};
const columnOf = (at: OverlayPosition) => (at.endsWith("left") ? 0 : at.endsWith("right") ? 2 : 1);
const placeAt = (top: boolean, column: number) => POSITIONS[(top ? 0 : 3) + column]!;

/**
 * The slide in small: its pieces are dragged from place to place, and above or
 * below one another. Every piece stays the same element wherever it goes, since
 * a finger's drag ends when the element under it is taken away.
 */
export function OverlayArranger({
  overlay,
  names,
  onChange,
}: {
  overlay: SlideshowOverlaySettings;
  names: Record<OverlayPosition, string>;
  onChange: (change: Partial<SlideshowOverlaySettings>) => void;
}) {
  const frameRef = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<{
    piece: OverlayPiece;
    change: Partial<SlideshowOverlaySettings>;
  } | null>(null);
  const shown = { ...overlay, ...drag?.change };
  const pieces = placedPieces(shown);
  if (pieces.length === 0) return null;
  const depth = pieces.length;

  const moveTo = (piece: OverlayPiece, x: number, y: number) => {
    const frame = frameRef.current!;
    const room = frame.getBoundingClientRect();
    const column = Math.floor(((x - room.left) / room.width) * 3);
    const at = placeAt(y < room.top + room.height / 2, Math.max(0, Math.min(2, column)));
    const above = pieces.filter((other) => {
      if (other.at !== at || other.piece === piece) return false;
      const box = frame.querySelector(`[data-piece="${other.piece}"]`)!.getBoundingClientRect();
      return box.top + box.height / 2 < y;
    }).length;
    setDrag({ piece, change: movePiece(shown, piece, at, above) });
  };

  const step = (piece: OverlayPiece, at: OverlayPosition, key: string) => {
    const top = at.startsWith("top");
    const column = columnOf(at);
    const here = pieces.filter((other) => other.at === at);
    const index = here.findIndex((other) => other.piece === piece);
    const countAt = (place: OverlayPosition) => pieces.filter((other) => other.at === place).length;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const next = column + (key === "ArrowLeft" ? -1 : 1);
      if (next < 0 || next > 2) return;
      const place = placeAt(top, next);
      onChange(movePiece(overlay, piece, place, top ? countAt(place) : 0));
    } else if (key === "ArrowUp") {
      if (index > 0) onChange(movePiece(overlay, piece, at, index - 1));
      else if (!top) {
        const place = placeAt(true, column);
        onChange(movePiece(overlay, piece, place, countAt(place)));
      }
    } else if (index < here.length - 1) onChange(movePiece(overlay, piece, at, index + 1));
    else if (top) onChange(movePiece(overlay, piece, placeAt(false, column), 0));
  };

  return (
    <div
      ref={frameRef}
      className={styles.frame}
      role="group"
      aria-label="Arrangement"
      data-dragging={drag !== null}
      style={{ gridTemplateRows: `repeat(${depth}, auto) 1fr repeat(${depth}, auto)` }}
    >
      {POSITIONS.map((at) => (
        <span
          key={at}
          className={styles.place}
          data-target={drag !== null && pieces.some((p) => p.piece === drag.piece && p.at === at)}
          style={{
            gridColumn: columnOf(at) + 1,
            gridRow: at.startsWith("top") ? `1 / ${depth + 1}` : `${depth + 2} / -1`,
          }}
        />
      ))}
      {(["map", "clock", "details"] as const).map((piece) => {
        const at = pieces.find((other) => other.piece === piece)?.at;
        if (!at) return null;
        const here = pieces.filter((other) => other.at === at);
        const index = here.findIndex((other) => other.piece === piece);
        const label =
          piece === "map" && overlay.clock === "dial" ? "Map, clock" : PIECE_LABEL[piece];
        return (
          <button
            key={piece}
            type="button"
            className={styles.piece}
            data-piece={piece}
            data-held={drag?.piece === piece}
            aria-label={`${label}: ${names[at]}${
              here.length > 1 ? `, ${index + 1} of ${here.length}` : ""
            }`}
            aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
            style={{
              gridColumn: columnOf(at) + 1,
              gridRow: at.startsWith("top") ? index + 1 : 2 * depth + 2 - here.length + index,
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ piece, change: {} });
            }}
            onPointerMove={(event) => {
              if (drag?.piece === piece) moveTo(piece, event.clientX, event.clientY);
            }}
            onPointerUp={() => {
              if (drag?.piece !== piece) return;
              setDrag(null);
              if (Object.keys(drag.change).length > 0) onChange(drag.change);
            }}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(event) => {
              if (!event.key.startsWith("Arrow")) return;
              // The arrows also turn the slides.
              event.preventDefault();
              event.stopPropagation();
              step(piece, at, event.key);
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
