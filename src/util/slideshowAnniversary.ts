import type { RandomPhotoRow } from "../components/search/api";
import { extractRowDate } from "./extractExifFromDb";

export function anniversaryPhotos(photos: RandomPhotoRow[], today: Date) {
  return photos.filter((row) => {
    const taken = extractRowDate(row);
    return (
      taken !== null &&
      taken.getFullYear() < today.getFullYear() &&
      taken.getMonth() === today.getMonth() &&
      taken.getDate() === today.getDate()
    );
  });
}
