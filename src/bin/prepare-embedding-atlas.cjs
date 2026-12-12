// Packs every photograph into one contact sheet for the explore page's cloud.
//
// Run before the build, like the other prepasses: the payload that positions
// the cloud carries each photograph's slot on this sheet, so the sheet has to
// exist first.
//
// It reads the *already optimised* variants rather than the originals — the
// smallest one this site publishes — so this is a resize of an 800px image and
// not a decode of a 40-megapixel raw.

const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { atlasFingerprint, atlasManifest, planAtlas } = require("./embeddingAtlas.cjs");
const { siteConfig } = require("./siteConfig.cjs");

const RESIZED_DIR = ".resized_images";
/** Where `prepare-optimised-images.cjs` writes its variants. */
const PUBLIC_ALBUMS_DIR = path.join(__dirname, "..", "public", "data", "albums");
const SOURCE_SUFFIX = "@800.avif";
const OUTPUT_DIR = path.join(__dirname, "..", "public", "data");
const OUTPUT_PREFIX = "embedding-atlas";
/** What the sheet on disk was made from, beside the sheet. */
const FINGERPRINT_FILE = `${OUTPUT_PREFIX}.inputs`;

// Match the browser's centred square crop so sharpening never moves the subject.
const resizeAtlasCell = (source, cell) =>
  require("sharp")(source)
    .resize(cell, cell, { fit: "cover", position: "centre" })
    .png()
    .toBuffer();

// Cache the lossless crop independently of its position on the sheet. A new
// photograph can shift every slot without changing any existing crop.
const digest = (bytes) => createHash("sha256").update(bytes).digest();
const cellCache = (directory, plan, force = false) => {
  fs.mkdirSync(directory, { recursive: true });
  const used = new Set();
  let hits = 0;
  return {
    async read(source, file) {
      const key = digest(atlasFingerprint([source], plan)).toString("hex") + ".cell";
      used.add(key);
      const target = path.join(directory, key);
      if (!force && fs.existsSync(target)) {
        const bytes = fs.readFileSync(target);
        const png = bytes.subarray(32);
        if (digest(png).equals(bytes.subarray(0, 32))) {
          hits++;
          return png;
        }
      }
      const png = await resizeAtlasCell(file, plan.cell);
      const temp = target + ".tmp-" + randomUUID();
      try {
        fs.writeFileSync(temp, Buffer.concat([digest(png), png]));
        fs.renameSync(temp, target);
      } finally {
        fs.rmSync(temp, { force: true });
      }
      return png;
    },
    finish() {
      for (const key of fs.readdirSync(directory)) {
        if (/^[a-f0-9]{64}\.cell$/.test(key) && !used.has(key))
          fs.rmSync(path.join(directory, key), { force: true });
      }
      return hits;
    },
  };
};

/**
 * The photographs on disk, keyed the way the search database keys them.
 *
 * The variants live under `public/data/albums`, but the key is built with
 * `paths.albumsDir` — the same data-format constant the database uses — so the
 * key here is the key the payload joins on.
 */
/* istanbul ignore next -- disk; the layout is what is tested */
const findOptimisedPhotos = (albumsDir) => {
  if (!fs.existsSync(albumsDir)) return [];

  return fs
    .readdirSync(albumsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((album) => {
      const resized = path.join(albumsDir, album.name, RESIZED_DIR);
      if (!fs.existsSync(resized)) return [];

      return fs
        .readdirSync(resized)
        .filter((file) => file.endsWith(SOURCE_SUFFIX))
        .map((file) => ({
          path: `${siteConfig.paths.albumsDir}/${album.name}/${file.slice(0, -SOURCE_SUFFIX.length)}`,
          file: path.join(resized, file),
        }));
    });
};

/* istanbul ignore next -- disk and an encoder */
const run = async (log = console.log, { force = false } = {}) => {
  const sharp = require("sharp");
  const photos = findOptimisedPhotos(PUBLIC_ALBUMS_DIR);

  if (photos.length === 0) {
    log("No optimised photographs; skipping the embedding atlas.");
    return null;
  }

  const plan = planAtlas(photos.map((photo) => photo.path));

  // Nothing to do when the inputs are the ones the sheet on disk was made from.
  // This is the single most expensive prepass — fifteen hundred resizes and an
  // AVIF encode, 113 seconds — and on a build that added no photographs it
  // produces a byte-identical sheet. `--force` rebuilds anyway.
  const sources = photos.map((photo) => {
    const stats = fs.statSync(photo.file);
    return { path: photo.path, size: stats.size, mtimeMs: stats.mtimeMs };
  });
  const fingerprint = atlasFingerprint(sources, plan);
  const fingerprintPath = path.join(OUTPUT_DIR, FINGERPRINT_FILE);
  const manifestPath = path.join(OUTPUT_DIR, `${OUTPUT_PREFIX}.json`);
  if (!force && fs.existsSync(manifestPath) && fs.existsSync(fingerprintPath)) {
    const previous = fs.readFileSync(fingerprintPath, "utf8");
    const previousManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const sheetsPresent =
      Array.isArray(previousManifest.files) &&
      previousManifest.files.length > 0 &&
      previousManifest.files.every((sheet) =>
        fs.existsSync(path.join(OUTPUT_DIR, path.basename(sheet))),
      );
    if (previous === fingerprint && sheetsPresent) {
      log(`Embedding atlas is current for ${photos.length} photographs; skipping.`);
      return { plan, files: null, skipped: true };
    }
  }
  const byPath = new Map(
    photos.map((photo, i) => [photo.path, { file: photo.file, source: sources[i] }]),
  );
  const cache = cellCache(path.join(__dirname, "../../.cache/embedding-atlas"), plan, force);
  let incomplete = false;
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const files = [];
  for (let sheet = 0; sheet < plan.sheets; sheet += 1) {
    const cells = plan.placements.filter((placement) => placement.sheet === sheet);

    const composites = [];
    for (let start = 0; start < cells.length; start += 4) {
      const batch = await Promise.all(
        cells.slice(start, start + 4).map(async (placement) => {
          const { source, file } = byPath.get(placement.path);
          try {
            return { input: await cache.read(source, file), left: placement.x, top: placement.y };
          } catch (error) {
            if (error.code && error.code !== "ENOENT") throw error;
            incomplete = true;
            log(`Skipping ${placement.path} in the atlas: ${error.message}`);
            return null;
          }
        }),
      );
      composites.push(...batch.filter(Boolean));
    }

    const name = `${OUTPUT_PREFIX}-${sheet}.avif`;
    await sharp({
      create: {
        width: plan.sheet,
        height: plan.sheet,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(composites)
      .avif({ quality: 55, effort: 4 })
      .toFile(path.join(OUTPUT_DIR, name));

    files.push(`/data/${name}`);
  }

  fs.writeFileSync(manifestPath, `${JSON.stringify(atlasManifest(plan, files))}\n`);
  if (incomplete) fs.rmSync(fingerprintPath, { force: true });
  else {
    fs.writeFileSync(fingerprintPath, fingerprint);
    log(`Reused ${cache.finish()} of ${photos.length} atlas cells.`);
  }

  const bytes = files.reduce(
    (total, file) => total + fs.statSync(path.join(OUTPUT_DIR, path.basename(file))).size,
    0,
  );
  log(
    `Wrote ${photos.length} photographs into ${files.length} atlas sheet(s), ${Math.round(bytes / 1024)}KB`,
  );

  return { plan, files };
};

module.exports = { cellCache, findOptimisedPhotos, resizeAtlasCell, run };

/* istanbul ignore next -- direct CLI dispatch */
if (require.main === module) {
  run(console.log, { force: process.argv.includes("--force") }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
