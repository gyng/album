// The preparation scripts and static page workers inspect the same files.
// Keep parsed headers outside public/ and recheck file identity
// on every lookup. A missing or unreadable cache falls back to the original readers.
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Exif } from "./types";
import type { Stats } from "node:fs";

type Header = { width: number; height: number; orientation?: number; exif?: Exif };
type Entry = Header & { fingerprint: string };

export const headerCachePath = (kind: "variants" | "originals") =>
  path.resolve("..", ".cache", "image-headers", kind + ".json");

const fingerprint = (stat: Stats) =>
  [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":");

// One file per album lets workers publish complete, independent snapshots.
// Invalidate parsed EXIF when the reader, dependencies or local zone changes.
let readerKey: string | undefined;
export function albumHeaders(directory: string) {
  try {
    if (!readerKey) {
      const hash = createHash("sha256").update(Intl.DateTimeFormat().resolvedOptions().timeZone);
      hash.update(fs.readFileSync("package-lock.json"));
      hash.update(fs.readFileSync("services/photo.ts"));
      hash.update(fs.readFileSync("util/exifTime.ts"));
      readerKey = hash.digest("hex");
    }
    const name = createHash("sha256").update(path.resolve(directory)).digest("hex");
    return imageHeaders(path.resolve("..", ".cache", "image-headers", name + ".json"), readerKey);
  } catch {
    return undefined;
  }
}

export function imageHeaders(file: string, version = "2") {
  let previous: Record<string, Entry> = {};
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    if (saved?.version === version && saved.entries) previous = saved.entries;
  } catch {
    // Cold cache.
  }
  const next: Record<string, Entry> = Object.create(null);
  let changed = false;
  return {
    lookup(source: string, stat: Stats): Header | undefined {
      const key = path.resolve(source);
      const entry = previous[key];
      if (!entry || entry.fingerprint !== fingerprint(stat)) return;
      if (
        !Number.isSafeInteger(entry.width) ||
        entry.width <= 0 ||
        !Number.isSafeInteger(entry.height) ||
        entry.height <= 0 ||
        (entry.orientation !== undefined && !Number.isInteger(entry.orientation))
      )
        return;
      next[key] = entry;
      return entry;
    },
    // Sharp also exposes a raw EXIF buffer. Only retain explicitly supplied,
    // parsed EXIF from the album reader.
    record(
      source: string,
      stat: Stats,
      { width, height, orientation }: Omit<Header, "exif">,
      exif?: Exif,
    ) {
      changed = true;
      next[path.resolve(source)] = {
        fingerprint: fingerprint(stat),
        width,
        height,
        ...(exif ? { exif } : {}),
        ...(orientation === undefined ? {} : { orientation }),
      };
    },
    save() {
      if (!changed && Object.keys(previous).length === Object.keys(next).length) return;
      const temporary = file + ".tmp-" + randomUUID();
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(temporary, JSON.stringify({ version, entries: next }), { mode: 0o600 });
        fs.renameSync(temporary, file);
      } catch (error) {
        console.warn("Could not cache image headers", error);
      }
    },
  };
}
