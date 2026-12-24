import type { CSSProperties } from "react";
import type { MapStyleName } from "../util/mapStyles";
import type { PointInk, PointMark, PointPass } from "./map";

/**
 * How a photograph is marked on each basemap: a ring on a road map, a lit tube
 * on neon, a wash of paint on watercolour.
 *
 * Only the drawing changes. The colour is always the photograph's age, so every
 * mark is mostly its own colour and the legend holds on all of them.
 */

/** Every mark's body reaches this far, so a pin is as easy to hit on any map. */
export const PIN_REACH = 7;

const shadow: PointPass = {
  radius: 9,
  fill: "#141008",
  fillOpacity: 0.34,
  blur: 0.5,
  offset: [0, 1],
};

const RING: PointMark = {
  under: [shadow, { radius: 8, fill: "#ffffff", fillOpacity: 0.9 }],
  body: { radius: 3.8, fill: "#ffffff", ring: { ink: "own", width: 3.2 } },
};

/** Light on a dark map adds up, so the places with most photographs shine. */
const LAMP: PointMark = {
  under: [{ radius: 17, fill: "own", fillOpacity: 0.26, blur: 1 }],
  body: { radius: 5, fill: "own", ring: { ink: "#0c0d10", width: 2, opacity: 0.75 } },
};

const INK: PointMark = {
  under: [{ radius: 9, fill: "own", fillOpacity: 0.32, blur: 0.6 }],
  body: { radius: 5.5, fill: "own", ring: { ink: "#fbf5e6", width: 1.5 } },
};

const MARKS: Partial<Record<MapStyleName, PointMark>> = {
  neon: {
    under: [{ radius: 20, fill: "own", fillOpacity: 0.3, blur: 1 }],
    body: { radius: 4.6, fill: "#05060b", ring: { ink: "own", width: 2.4 } },
  },
  crt: {
    under: [{ radius: 15, fill: "own", fillOpacity: 0.3, blur: 1 }],
    body: { radius: 2.6, fill: "#e6ffd9", ring: { ink: "own", width: 4.4, opacity: 0.75 } },
  },
  dark: LAMP,
  darkroom: LAMP,
  watercolour: {
    under: [{ radius: 11, fill: "own", fillOpacity: 0.28, blur: 0.35, offset: [1.5, 1.2] }],
    body: {
      radius: 5.6,
      fill: "own",
      fillOpacity: 0.7,
      ring: { ink: "own", width: 1.4, opacity: 0.9 },
    },
  },
  // A key block and a colour block, a hair out of register.
  woodblock: {
    under: [{ radius: 7.2, fill: "own", fillOpacity: 0.4, offset: [1.6, 1.2] }],
    body: { radius: 5.7, fill: "own", ring: { ink: "#22283a", width: 1.3 } },
  },
  // A pencil goes round twice and never lands on the same line.
  sketch: {
    under: [
      {
        radius: 6.6,
        fill: "own",
        fillOpacity: 0,
        offset: [1.3, -1],
        ring: { ink: "own", width: 1, opacity: 0.7 },
      },
    ],
    body: { radius: 5, fill: "#f4efe2", ring: { ink: "own", width: 2 } },
  },
  // Two plates, a little out of register.
  halftone: {
    under: [{ radius: 7, fill: "#2a2622", fillOpacity: 0.85, offset: [2, 1.6] }],
    body: { radius: 7, fill: "own" },
  },
  laminate: {
    under: [{ radius: 7, fill: "#16130f", offset: [1.2, 1.4] }],
    body: { radius: 5.8, fill: "own", ring: { ink: "#16130f", width: 1.2 } },
  },
  survey: {
    under: [{ radius: 8.4, fill: "#f6ecd8", fillOpacity: 0.85 }],
    body: { radius: 5.6, fill: "own", ring: { ink: "#2b2620", width: 1.4 } },
  },
  blueprint: {
    under: [
      {
        radius: 9.4,
        fill: "own",
        fillOpacity: 0,
        ring: { ink: "own", width: 0.9, opacity: 0.55 },
      },
    ],
    body: { radius: 4.8, fill: "#0d2b4d", ring: { ink: "own", width: 2.2 } },
  },
  paper: INK,
  herbarium: INK,
};

export const pinMarkFor = (style: MapStyleName | null | undefined): PointMark =>
  (style ? MARKS[style] : undefined) ?? RING;

const cssInk = (ink: PointInk, opacity = 1): string => {
  const colour = ink === "own" ? "currentColor" : ink;
  return opacity === 1 ? colour : `color-mix(in srgb, ${colour} ${opacity * 100}%, transparent)`;
};

/**
 * The same mark for a pin that is an element, which is what a photograph gets
 * once the map is close enough to show its thumbnail. A pass with no fill of
 * its own has no counterpart in a shadow and is left out.
 */
export const pinMarkStyle = ({ under = [], body }: PointMark): CSSProperties => ({
  background: cssInk(body.fill, body.fillOpacity),
  boxShadow: [
    ...(body.ring
      ? [`inset 0 0 0 ${body.ring.width}px ${cssInk(body.ring.ink, body.ring.opacity)}`]
      : []),
    ...under
      .filter((pass) => pass.fillOpacity !== 0)
      .toReversed()
      .map(({ radius, fill, fillOpacity, blur = 0, offset: [x, y] = [0, 0] }) => {
        const soft = radius * blur;
        return `${x}px ${y}px ${soft}px ${radius - PIN_REACH - soft / 2}px ${cssInk(fill, fillOpacity)}`;
      }),
  ].join(", "),
});
