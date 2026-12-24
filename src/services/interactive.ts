// Loaded by bin/prepare-video-posters.cjs through Node's TypeScript stripping,
// so this module may gain no runtime relative import.

/** Where an album's own pieces are served from, inside its public folder. */
export const INTERACTIVE_DIR = ".interactive";

/** The folder a piece kept in the album lives in; null when `href` is not one. */
export const localPieceFolder = (href: string): string | null => {
  const parts = href.split("/");
  // At least one folder deep: the whole of it is published, and the album's own
  // folder holds the original photographs.
  if (parts.length < 2 || href.includes("\\") || href.includes(":")) return null;
  if (parts.some((part) => part === "" || part.startsWith("."))) return null;
  return parts[0]!;
};

/** The address a piece runs from, or null when it has none that is allowed. */
export const interactiveSrc = (albumName: string, href: string): string | null => {
  if (href.startsWith("https://")) return URL.canParse(href) ? href : null;
  if (!localPieceFolder(href)) return null;
  return ["", "data", "albums", albumName, INTERACTIVE_DIR, ...href.split("/")]
    .map(encodeURIComponent)
    .join("/");
};
