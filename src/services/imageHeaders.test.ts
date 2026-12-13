import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { imageHeaders } from "./imageHeaders";

it("reuses verified headers across workers and drops stale or missing entries", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "image-headers-"));
  try {
    const file = path.join(root, "cache", "headers.json");
    const source = path.join(root, "photo.jpg");
    fs.writeFileSync(source, "first");
    const stat = fs.statSync(source);
    const cold = imageHeaders(file);
    expect(cold.lookup(source, stat)).toBeUndefined();
    const header = { width: 600, height: 400, orientation: 6 };
    const metadata = { ...header, exif: Buffer.from("raw camera metadata") };
    cold.record(source, stat, metadata);
    cold.save();
    expect(fs.readFileSync(file, "utf8")).not.toContain("exif");
    const exif = { DateTimeOriginal: "2026-02-27T10:52:10" };
    cold.record(source, stat, header, exif);
    cold.save();

    const warm = imageHeaders(file);
    expect(warm.lookup(source, stat)).toMatchObject({ ...header, exif });
    expect(imageHeaders(file, "other-reader").lookup(source, stat)).toBeUndefined();
    warm.save();
    expect(imageHeaders(file).lookup(source, stat)).toMatchObject(header);

    const replacement = path.join(root, "replacement.jpg");
    fs.writeFileSync(replacement, "other");
    fs.renameSync(replacement, source);
    const next = imageHeaders(file);
    expect(next.lookup(source, fs.statSync(source))).toBeUndefined();
    next.save();
    expect(imageHeaders(file).lookup(source, stat)).toBeUndefined();

    fs.writeFileSync(file, "{");
    expect(imageHeaders(file).lookup(source, stat)).toBeUndefined();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
