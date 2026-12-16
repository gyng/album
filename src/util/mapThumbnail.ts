// Mirrors prepare-map-thumbnails.cjs. Preserve URL escaping in both names.
// Other image providers and arbitrary preview URLs pass through unchanged.
export const mapThumbnailSrc = (source: string): string =>
  source.replace(
    /^\/data\/albums\/([^/]+)\/\.resized_images\/([^/]+)(?:%40|@)800\.avif$/,
    "/data/map-thumbnails/$1/$2.webp",
  );
