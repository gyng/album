const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { findOptimisedPhotos } = require("./prepare-embedding-atlas.cjs");

// Match .photoMarkerImage's bottom-centred cover crop at 3x its 80px size.
// Keep the popup's 800px source and the image optimiser's cache independent.
const prepareMapThumbnails = async (data, force = false) => {
  const photos = findOptimisedPhotos(path.join(data, "albums"));
  const root = path.join(data, "map-thumbnails");
  const active = new Set();
  const jobs = [];
  for (const { file } of photos) {
    const album = path.basename(path.dirname(path.dirname(file)));
    const target = path.join(root, album, path.basename(file, "@800.avif") + ".webp");
    active.add(target);
    const cached = fs.statSync(target, { throwIfNoEntry: false });
    if (!force && cached?.size && cached.mtimeMs >= fs.statSync(file).mtimeMs) continue;
    jobs.push({ file, target });
  }

  const count = jobs.length;
  const worker = async () => {
    while (jobs.length) {
      const { file, target } = jobs.pop();
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const temp = target + ".tmp-" + randomUUID();
      try {
        await require("sharp")(file)
          .resize(240, 240, { fit: "cover", position: "south" })
          .webp({ quality: 85 })
          .toFile(temp);
        fs.renameSync(temp, target);
      } finally {
        fs.rmSync(temp, { force: true });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, count) }, worker));

  // A removed photograph must not remain publishable via its pin.
  if (fs.existsSync(root)) {
    for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".webp")) continue;
      const file = path.join(entry.parentPath, entry.name);
      if (!active.has(file)) fs.rmSync(file, { force: true });
    }
  }
  return count;
};

module.exports = { prepareMapThumbnails };
if (require.main === module) {
  prepareMapThumbnails(
    path.join(__dirname, "..", "public", "data"),
    process.argv.includes("--force"),
  )
    .then((count) => console.log(`Generated ${count} map thumbnails.`))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
