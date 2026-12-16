/** @jest-environment node */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const sharp = require("sharp");
const { prepareMapThumbnails } = require("./prepare-map-thumbnails.cjs");

it("keeps the bottom square, reuses fresh pins and removes retired ones", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "map-pins-"));
  try {
    const album = path.join(data, "albums", "trip", ".resized_images");
    fs.mkdirSync(album, { recursive: true });
    const file = path.join(album, "two colours.jpg@800.avif");
    const target = path.join(data, "map-thumbnails", "trip", "two colours.jpg.webp");
    await sharp({ create: { width: 240, height: 240, channels: 3, background: "blue" } })
      .extend({ top: 240, background: "red" })
      .avif()
      .toFile(file);
    expect(await prepareMapThumbnails(data)).toBe(1);
    const { data: pixels, info } = await sharp(target).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 240, height: 240 });
    expect(pixels[2]).toBeGreaterThan(230);
    expect(await prepareMapThumbnails(data)).toBe(0);
    fs.utimesSync(target, 1, 1);
    expect(await prepareMapThumbnails(data)).toBe(1);
    fs.unlinkSync(file);
    expect(await prepareMapThumbnails(data)).toBe(0);
    expect(fs.existsSync(target)).toBe(false);
  } finally {
    fs.rmSync(data, { force: true, recursive: true });
  }
});
