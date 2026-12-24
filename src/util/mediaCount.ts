import type { Block } from "../services/types";

const amount = (count: number, one: string) =>
  `${count.toLocaleString("en")} ${one}${count === 1 ? "" : "s"}`;

/**
 * "12 photos", "3 clips", "12 photos and 3 clips". A clip is media too, so it
 * belongs in a count shown to readers — but as a clip: counted as a photo, a
 * day of five clips read "5 photos". So is an interactive piece.
 */
export const formatMediaCount = (photoCount: number, clipCount: number, pieceCount = 0): string => {
  const parts = [
    ...(clipCount > 0 ? [amount(clipCount, "clip")] : []),
    ...(pieceCount > 0 ? [amount(pieceCount, "interactive piece")] : []),
  ];
  if (photoCount > 0 || parts.length === 0) parts.unshift(amount(photoCount, "photo"));
  const last = parts.pop();
  return parts.length > 0 ? `${parts.join(", ")} and ${last}` : `${last}`;
};

/** The same, for a list whose clips are marked `mediaKind: "video"`. */
export const formatMediaCountOf = (items: ReadonlyArray<{ mediaKind?: string }>): string => {
  const clipCount = items.filter((item) => item.mediaKind === "video").length;
  return formatMediaCount(items.length - clipCount, clipCount);
};

/** An album's size as its card and header give it: "52 snaps", or "3 pieces" with none taken. */
export const formatSnapCount = (count: number, blocks: readonly Block[]): string => {
  const media = blocks.filter((block) => block.kind !== "text");
  const allPieces = media.length > 0 && media.every((block) => block.kind === "interactive");
  return amount(count, allPieces ? "piece" : "snap");
};
