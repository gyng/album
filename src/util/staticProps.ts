import { inflateSync, strFromU8 } from "fflate";

export type StaticProps<T> = T | { deflatedPage: string };

// An ordinary trip thumbnail repeats its album and filename twice. Keep
// non-standard routes, escaped names and clip posters verbatim.
export function tripLinks(album: string, label: string) {
  return {
    src: `/data/albums/${album}/.resized_images/${label}%40800.avif`,
    href: `/album/${album}#${label}`,
  };
}

// Uint8Array.from(string, callback) iterates code points and allocates
// intermediate storage. atob returns exactly one character per byte.
function decodeBase64(encoded: string) {
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(encoded);
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function unpackStaticProps<T extends object>(props: StaticProps<T>): T {
  if (!("deflatedPage" in props)) return props;
  const bytes = decodeBase64(props.deflatedPage);
  const data = JSON.parse(strFromU8(inflateSync(bytes)));
  if (data.trips)
    for (const trip of data.trips)
      for (const day of trip.days)
        for (const photo of day.photos) {
          if (!("src" in photo)) Object.assign(photo, tripLinks(photo.album, photo.label));
        }
  return data;
}
