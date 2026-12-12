const sharp = require("sharp");
const { resizeAtlasCell } = require("./prepare-embedding-atlas.cjs");

it("keeps the central crop used by high-resolution cloud photographs", async () => {
  // Strong detail at the left must not pull the thumbnail away from the centre.
  const width = 144;
  const height = 48;
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      if (x < 48) pixels.fill((x + y) % 2 ? 255 : 0, offset, offset + 3);
      else pixels[offset + 1] = 180;
    }
  }
  const source = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
  const cell = await resizeAtlasCell(source, 48);
  const { data, info } = await sharp(cell).raw().toBuffer({ resolveWithObject: true });
  expect(info.width).toBe(48);
  expect(info.height).toBe(48);
  for (let offset = 0; offset < data.length; offset += info.channels) {
    expect([...data.subarray(offset, offset + 3)]).toEqual([0, 180, 0]);
  }
});

it("reuses unchanged crops, repairs corrupt cells and prunes old revisions", async () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { cellCache } = require("./prepare-embedding-atlas.cjs");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "atlas-"));
  try {
    const plan = { cell: 48, sheet: 2048 };
    const photo = { path: "a", mtimeMs: 1, size: 42 };
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "red" } })
      .png()
      .toBuffer();
    const first = await cellCache(dir, plan).read(photo, png);
    const warm = cellCache(dir, plan);
    expect(await warm.read(photo, null)).toEqual(first);
    expect(warm.finish()).toBe(1);
    fs.writeFileSync(path.join(dir, fs.readdirSync(dir)[0]), "broken");
    const repair = cellCache(dir, plan);
    expect(await repair.read(photo, png)).toEqual(first);
    expect(repair.finish()).toBe(0);
    const changed = cellCache(dir, plan);
    await changed.read({ ...photo, mtimeMs: 2 }, png);
    expect(changed.finish()).toBe(0);
    expect(fs.readdirSync(dir)).toHaveLength(1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
