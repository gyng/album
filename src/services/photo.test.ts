/**
 * @jest-environment node
 */

import fs from "node:fs";
import sharp from "sharp";
import { monkeyExif } from "../test/fixtures/monkey_exif";
import { getNextJsSafeExif, getPhotoSize, optimiseImages, stripPublicFromPath } from "./photo";

describe("photo utilities", () => {
  describe("getPhotoSize", () => {
    it("gets dimensions of a photo", async () => {
      const input = "test/fixtures/monkey.jpg";
      const actual = await getPhotoSize(input);
      expect(actual).toEqual({ height: 50, width: 34 });
    });

    it("defaults to 100 x 100 for bad images", async () => {
      const input = "test/fixtures/missing.jpg";
      const actual = await getPhotoSize(input);
      expect(actual).toEqual({ height: 100, width: 100 });
    });
  });

  describe("getNextJsSafeExif", () => {
    it("gets an EXIF object safe for Next.js", async () => {
      const input = "test/fixtures/monkey.jpg";
      // EXIF dates don't actually have timezones and this fails on CI
      const actual = await getNextJsSafeExif(input);
      const expected = monkeyExif;
      actual.CreateDate = expected.CreateDate;
      actual.ModifyDate = expected.ModifyDate;
      actual.DateTimeOriginal = expected.DateTimeOriginal;
      expect(actual).toEqual(expected);
    });
  });

  describe("optimiseImages", () => {
    it("skips cached/already-optimised images", async () => {
      const actual = await optimiseImages("test/fixtures/monkey.jpg", "fixtures");
      expect(actual).toEqual([
        {
          src: "/fixtures/.resized_images/monkey.jpg%40800.avif",
          width: 800,
          height: 1176,
        },
        {
          src: "/fixtures/.resized_images/monkey.jpg%401600.avif",
          width: 1600,
          height: 2353,
        },
        {
          src: "/fixtures/.resized_images/monkey.jpg%403200.avif",
          width: 3200,
          height: 4706,
        },
      ]);
    });

    it("encodes all widths with public URLs, then reuses each AVIF without the original", async () => {
      // A shallow panorama exercises the production widths without upscaling
      // a tiny portrait to fifteen million pixels for a path regression.
      const root = fs.mkdtempSync(".photo-test-");
      const source = `${root}/fixtures/panorama.jpg`;
      try {
        fs.mkdirSync(`${root}/fixtures`);
        await sharp({ create: { width: 320, height: 16, channels: 3, background: "red" } })
          .jpeg()
          .toFile(source);
        const first = await optimiseImages(source, root);
        expect(first).toEqual(
          [800, 1600, 3200].map((width) => ({
            src: `/fixtures/.resized_images/panorama.jpg%40${width}.avif`,
            width,
            height: width / 20,
          })),
        );
        fs.unlinkSync(source);
        expect(await optimiseImages(source, root)).toEqual(first);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  });

  describe("stripPublicFromPath", () => {
    it("strips the first segment from paths", () => {
      const input = "public/data/albums/abc/1.jpg";
      const actual = stripPublicFromPath(input);
      const expected = "/data/albums/abc/1.jpg";
      expect(actual).toBe(expected);
    });
  });
});
