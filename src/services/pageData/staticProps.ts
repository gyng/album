import { deflateRawSync } from "node:zlib";
import { tripLinks, type StaticProps } from "../../util/staticProps";
import type { TripsPageData } from "./trips";

export function packStaticProps<T extends object>(props: T): StaticProps<T> {
  let json = JSON.stringify(props);
  if (Buffer.byteLength(json) < 100_000) return props;
  if ("trips" in props) {
    const { trips } = props as TripsPageData;
    json = JSON.stringify({
      ...props,
      trips: trips.map((trip) => ({
        ...trip,
        days: trip.days.map((day) => ({
          ...day,
          photos: day.photos.map(({ src, href, ...rest }) => {
            const links = tripLinks(rest.album, rest.label);
            return links.src === src && links.href === href ? rest : { src, href, ...rest };
          }),
        })),
      })),
    });
  }
  return { deflatedPage: deflateRawSync(json, { level: 9 }).toString("base64") };
}
