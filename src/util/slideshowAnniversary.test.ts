import { anniversaryPhotos } from "./slideshowAnniversary";
it("matches camera-local anniversaries in earlier years, including clips and leap days", () => {
  const base = { path: "a", geocode: "", exif: "" };
  const photo = {
    ...base,
    exif: "EXIF DateTimeOriginal: 2016:02:29 23:59:30\nEXIF OffsetTime: -08:00",
  };
  const clip = { ...base, capturedAtLocal: "2020-02-29T00:03:00", mediaKind: "video" };
  const rows = [
    photo,
    base,
    clip,
    { ...base, capturedAtLocal: "2024-02-29T10:00:00" },
    { ...base, capturedAtLocal: "2028-02-29T10:00:00" },
  ];
  expect(anniversaryPhotos(rows, new Date(2024, 1, 29))).toEqual([photo, clip]);
  expect(anniversaryPhotos(rows, new Date(2025, 2, 1))).toEqual([]);
});
