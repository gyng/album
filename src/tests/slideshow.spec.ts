import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import { gotoHydrated, waitForHydration } from "./hydrated";

/* Slideshow slide — the top slide element: the single <img> that loads a photo
 * (or a clip's poster frame), or the <video> that plays a clip. Every other
 * layer (the outgoing backdrop and its cells, and the drag preview) carries
 * aria-hidden="true" or no data-media-kind, so this matches exactly the visible
 * slide, just as `img[alt]:not([aria-hidden="true"])` did before clips played. */
const slideshowSlide = '[data-media-kind]:not([aria-hidden="true"])';
const clipPath = "../albums/test-simple/DSCF0159.MOV";

const waitForImageChange = (page: Page, previousSrc: string) =>
  page.waitForFunction(
    ([selector, prev]) => {
      const slide = document.querySelector(selector);
      const src = slide?.getAttribute("src");
      return !!src && src !== prev;
    },
    [slideshowSlide, previousSrc] as const,
  );

const revealControls = async (page: Page) => {
  // Two moves: the first into a fresh page has no distance to it.
  await page.mouse.move(180, 12);
  await page.mouse.move(200, 10);
  await expect(page.getByRole("group", { name: "Playback mode" })).toBeVisible();
};

const openSettings = async (page: Page) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("group", { name: "Display controls" })).toBeVisible();
};

const settleUi = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

/** Wait for the slideshow to fully load (title + image visible).
 *  The first assertion carries a generous timeout because the slideshow page is
 *  heavy — client-side sql.js WASM init before it can render and set its title —
 *  and when the full Chromium suite runs alongside the Firefox/WebKit smoke jobs
 *  on one runner, 15s was occasionally not enough and exhausted CI retries. The
 *  page load itself is not slow enough to mask a real hang: a genuinely broken
 *  page fails deterministically rather than passing on the next run. */
const waitForSlideshow = async (page: Page) => {
  await expect(page).toHaveTitle("Slideshow | Snapshots", { timeout: 30_000 });
  await expect(page.locator(slideshowSlide).first()).toBeVisible();
};

// Disable wall-clock cadence alignment in every slideshow test so the auto-
// advance timer can't fire mid-test when a quarter-hour boundary happens to
// land within the test's runtime. Production defaults to alignment on; tests
// need a fresh "now + delay" timer per advance for deterministic behaviour.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("slideshow-align-cadence", "false");
    } catch {
      // localStorage may be unavailable in some sandboxed contexts; ignore.
    }
  });
});

test.describe("Slideshow rendering", () => {
  // A controlling worker can serve a real photo ahead of the white fixture.
  test.use({ serviceWorkers: "block" });

  // Samples every painted frame of a 250ms dissolve, so it runs alone: beside
  // six other workers the same build failed about two runs in five.
  test(
    "rapid advances and reversals preserve the combined opacity",
    {
      tag: "@frame-timing",
    },
    async ({ page }) => {
      await gotoHydrated(
        page,
        "/slideshow?remix=0&clips=0&delay=86400&mode=random&filter=test-simple",
      );
      await waitForSlideshow(page);
      await expect(page.locator(slideshowSlide)).toHaveCSS("opacity", "1");
      const range = await page.evaluate(async () => {
        let minimum = 1;
        let maximum = 1;
        // Sample each frame through several presses inside the 250ms dissolve.
        for (const key of [
          "ArrowRight",
          "ArrowRight",
          "ArrowLeft",
          "ArrowRight",
          "ArrowRight",
          "ArrowLeft",
        ]) {
          window.dispatchEvent(new KeyboardEvent("keydown", { key }));
          const start = performance.now();
          do {
            await new Promise(requestAnimationFrame);
            const opacity = Array.from(document.querySelectorAll("[data-media-kind]")).reduce(
              (sum, el) => sum + Number(getComputedStyle(el).opacity),
              0,
            );
            minimum = Math.min(minimum, opacity);
            maximum = Math.max(maximum, opacity);
          } while (performance.now() - start < 135);
        }
        return { minimum, maximum };
      });
      expect(range.minimum).toBeGreaterThan(0.98);
      expect(range.maximum).toBeLessThan(1.02);
      await expect(page.locator("[data-media-kind]")).toHaveCount(1);
      await expect(page.locator(slideshowSlide)).toHaveCSS("opacity", "1");
    },
  );

  test("identical white slides stay white halfway through the cross-fade", async ({ page }) => {
    const white = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    await page.route("**/*.avif", (route) =>
      route.fulfill({ contentType: "image/png", body: white }),
    );
    await gotoHydrated(
      page,
      "/slideshow?remix=0&clips=0&delay=86400&mode=random&filter=test-simple",
    );
    await waitForSlideshow(page);
    await expect(page.locator(slideshowSlide)).toHaveCSS("opacity", "1");

    // Start both transitions halfway through and slow them down so screenshot
    // timing cannot miss the dip. Keep the toolbar out of the sample.
    await page.addStyleTag({
      content: `
        [data-paused] > :not([data-media-kind]) { visibility: hidden !important; }
        [data-media-kind] { transition: opacity 200s linear -100s !important; }
      `,
    });
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => {
      const slides = document.querySelectorAll("[data-media-kind]");
      return (
        slides.length === 2 &&
        Array.from(slides).every(
          (slide) => Math.abs(Number(getComputedStyle(slide).opacity) - 0.5) < 0.05,
        )
      );
    });
    const { width, height } = page.viewportSize()!;
    const sample = await page.screenshot({
      clip: { x: Math.floor(width / 2), y: Math.floor(height / 2), width: 1, height: 1 },
    });
    const pixel = await sharp(sample).removeAlpha().raw().toBuffer();
    expect(Math.min(...pixel)).toBeGreaterThan(250);
  });
});

test.describe("Slideshow", () => {
  test("desktop controls auto-hide on idle and reveal on mouse-to-top", async ({ page }) => {
    await page.clock.install();
    await gotoHydrated(page, "/slideshow");
    await waitForSlideshow(page);

    const container = page.locator("[data-paused]");

    // Advance past CONTROLS_AUTO_HIDE_MS without paying three seconds of wall time.
    await page.clock.runFor(3100);
    await expect(container).toHaveAttribute("data-controls-visible", "false");

    // Moving the cursor to the top edge reveals them again.
    await revealControls(page);
    await expect(container).toHaveAttribute("data-controls-visible", "true");
  });

  test("next/previous navigation works", async ({ page }) => {
    await gotoHydrated(
      page,
      `/slideshow?mode=random&filter=test-simple&delay=86400&photo=${encodeURIComponent(clipPath)}`,
    );
    await waitForSlideshow(page);

    const image = page.locator(slideshowSlide).first();
    // A clip can return as a still in a remix grid. Its poster identifies
    // the same item in both presentations.
    const currentPhoto = () =>
      image.evaluate((slide) => slide.getAttribute("poster") ?? slide.getAttribute("src"));
    const firstSrc = await currentPhoto();
    expect(firstSrc).toBeTruthy();

    // Next
    await revealControls(page);
    await page.locator('button:has-text("Next")').click();
    await expect.poll(async () => (await currentPhoto()) ?? firstSrc).not.toBe(firstSrc);

    // The actual Previous control returns to the first photo; keyboard shortcut
    // dispatch is covered at the utility layer. The controls hide after three
    // idle seconds, and waiting for the next photo can take longer than that,
    // so they are shown again first — as a reader would have to.
    await revealControls(page);
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await expect.poll(currentPhoto).toBe(firstSrc);
  });

  test("switching playback mode keeps a photo on screen", async ({ page }) => {
    // Pin the starting photo: the random pool now also contains a clip, which
    // plays as a <video>, and this case asserts a still (an .avif) is carried
    // across modes. A pinned frame is what makes that deterministic.
    await gotoHydrated(
      page,
      `/slideshow?mode=random&filter=test-simple&photo=${encodeURIComponent("../albums/test-simple/DSCF2485-2.jpg")}`,
    );
    await waitForSlideshow(page);

    const image = page.locator(slideshowSlide).first();
    await expect(image).toHaveAttribute("src", /\.avif$/);
    const originalSrc = await image.getAttribute("src");

    // Switching mode must carry the CURRENT photo into the new mode's history,
    // not blank the slide or swap to a fresh random photo. Assert the SAME src
    // persists, and give any (regressed) pool refetch time to settle first.
    await revealControls(page);
    await page.locator('button:has-text("Similar")').click();
    await expect(page.locator('button:has-text("Similar")')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await settleUi(page);
    await expect(image).toBeVisible();
    expect(await image.getAttribute("src")).toBe(originalSrc);

    await revealControls(page);
    await page.locator('button:has-text("Recent")').click();
    await expect(page.locator('button:has-text("Recent")')).toHaveAttribute("aria-pressed", "true");
    await settleUi(page);
    await expect(image).toBeVisible();
    expect(await image.getAttribute("src")).toBe(originalSrc);
  });

  test("map display loads its route-scoped vendor stylesheet", async ({ page }) => {
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple&map=1&delay=86400");
    await waitForSlideshow(page);

    await expect(page.locator('link[href="/vendor/maplibre-gl.css"]')).toHaveCount(1);
    await expect(page.locator(".maplibregl-map")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("[data-map-pin]")).toHaveCount(0);
  });

  test("4-up remix positions each caption in its own pane", async ({ page }) => {
    // Force the remix layout roll to 3 companions (a 2×2 grid): rollRemix-
    // LayoutCount uses Math.random and returns 3 when r >= 0.95.
    await page.addInitScript(() => {
      Math.random = () => 0.99;
    });
    await gotoHydrated(
      page,
      "/slideshow?mode=random&filter=test-simple&details=1&remix=1&delay=86400",
    );
    await waitForSlideshow(page);

    await revealControls(page);
    await openSettings(page);
    await page.locator('button:has-text("Remix now")').click();

    const grid = page.locator('[data-count="4"]').first();
    await expect(grid).toBeVisible({ timeout: 8000 });
    const remixImages = page.locator(
      'div[class*="remixGrid"][data-count="4"]:not([aria-hidden="true"]) img[class*="remixImage"]',
    );
    await expect(remixImages).toHaveCount(4);
    await expect(remixImages.last()).toBeVisible();

    const geo = await page.evaluate(() => {
      const vh = window.innerHeight;
      const cells = Array.from(document.querySelectorAll('div[class*="descriptionCell"]')).slice(
        0,
        4,
      );
      const r = (i: number) => {
        const box = cells[i]!.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom };
      };
      return { vh, d0: r(0), d1: r(1), d2: r(2), d3: r(3) };
    });

    // The bug: all four captions piled up at the bottom. The fix pins the top
    // two captions to the top photo row and the bottom two to the bottom row.
    expect(geo.d0.bottom).toBeLessThan(geo.vh / 2);
    expect(geo.d1.bottom).toBeLessThan(geo.vh / 2);
    expect(geo.d2.top).toBeGreaterThan(geo.vh / 2);
    expect(geo.d3.top).toBeGreaterThan(geo.vh / 2);
  });

  test("auto-advances to the next photo after the configured delay", async ({ page }) => {
    // delay=1 → a 1-second cadence; align-cadence is off (beforeEach) so the
    // advance timer is a plain now+delay.
    await page.clock.install();
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple&delay=1");
    await waitForSlideshow(page);

    const image = page.locator(slideshowSlide).first();
    const firstSrc = await image.getAttribute("src");

    // The cadence timer should advance with no user interaction.
    await page.clock.runFor(1100);
    await waitForImageChange(page, String(firstSrc));
    expect(await image.getAttribute("src")).not.toBe(firstSrc);
  });

  test("pausing stops the auto-advance", async ({ page }) => {
    await page.clock.install();
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple&delay=1");
    await waitForSlideshow(page);

    const image = page.locator(slideshowSlide).first();

    await revealControls(page);
    await page.locator('button:has-text("Pause")').click();
    // Confirm pause took effect (timer torn down) before sampling the src.
    await expect(page.locator('button:has-text("Resume")')).toBeVisible();

    const pausedSrc = await image.getAttribute("src");
    // Well past the 1s cadence: a running timer would have advanced by now.
    await page.clock.runFor(2500);
    expect(await image.getAttribute("src")).toBe(pausedSrc);
  });

  test("a piece dragged in the settings moves on the photograph", async ({ page }) => {
    await gotoHydrated(page, "/slideshow?clock=digital&details=full&delay=86400&remix=0");
    await page.mouse.move(300, 300);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const room = page.getByRole("group", { name: "Arrangement" });
    const details = room.getByRole("button", { name: /^Details/ });
    await expect(details).toHaveAccessibleName("Details: Bottom, 1 of 2");
    const drag = async (x: number, y: number) => {
      // Brings it into view first: the settings scroll.
      await details.hover();
      const frame = (await room.boundingBox())!;
      await page.mouse.down();
      await page.mouse.move(frame.x + frame.width * x, frame.y + frame.height * y, { steps: 5 });
      await page.mouse.up();
    };
    await drag(0.5, 0.99);
    await expect(details).toHaveAccessibleName("Details: Bottom, 2 of 2");
    await drag(0.1, 0.1);
    await expect(details).toHaveAccessibleName("Details: Top left");
    await expect(page.locator('[data-at="top-left"]')).toBeVisible();
  });

  test("a chosen position persists across reloads", async ({ page }) => {
    await gotoHydrated(page, "/slideshow?details=1&remix=0");
    await waitForSlideshow(page);

    await revealControls(page);
    await openSettings(page);
    const position = page.getByLabel("Details position");
    await position.selectOption("bottom-right");
    await expect(position).toHaveValue("bottom-right");

    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForHydration(page);

    await revealControls(page);
    await openSettings(page);
    await expect(page.getByLabel("Details position")).toHaveValue("bottom-right");
    // The setting it replaced was remembered too, and never moved anything.
    const place = page.locator('[data-at="bottom-right"]');
    // In the right half of the room the open settings leave it.
    const [left, middle] = await place.evaluate((element) => {
      const room = element.parentElement!.getBoundingClientRect();
      return [element.getBoundingClientRect().left, room.left + room.width / 2];
    });
    expect(left).toBeGreaterThanOrEqual(middle! - 1);
  });
});

test.describe("Slideshow clips", () => {
  // The single real clip committed to the E2E search database. Address its row
  // by path so these cases never depend on the shuffle landing on it, and pin
  // remix off so the clip is the one single-slide element on screen.
  const clipVideoSrc =
    "/data/albums/test-simple/.resized_videos/DSCF0159.MOV%401920-q28.mp4?metadata=1";
  const clipPosterSrc = "/data/albums/test-simple/.resized_images/DSCF0159.MOV%403200.avif";
  const clipUrl = (extra = "") =>
    `/slideshow?mode=random&filter=test-simple&remix=0&delay=86400&photo=${encodeURIComponent(clipPath)}${extra}`;

  test("plays a clip once, muted, as a video whose time advances", async ({ page }) => {
    await gotoHydrated(page, clipUrl());
    await waitForSlideshow(page);

    const slide = page.locator(slideshowSlide).first();
    await expect(slide).toHaveAttribute("data-media-kind", "video");

    // Read the media element's own account of itself: a <video> pointing at the
    // transcoded clip, backed by the extracted poster frame.
    const media = await slide.evaluate((element) => {
      const video = element as HTMLVideoElement;
      return {
        tag: video.tagName,
        src: video.getAttribute("src"),
        poster: video.getAttribute("poster"),
        muted: video.muted,
        loop: video.loop,
        playsInline: video.playsInline,
        controls: video.controls,
      };
    });
    expect(media.tag).toBe("VIDEO");
    expect(media.src).toBe(clipVideoSrc);
    expect(media.poster).toBe(clipPosterSrc);
    expect(media.muted).toBe(true);
    expect(media.loop).toBe(true);
    expect(media.playsInline).toBe(true);
    expect(media.controls).toBe(false);

    // Proof it is actually playing, not merely a video element parked at 0.
    // The cadence is 24h, so the slide cannot advance out from under this.
    await expect
      .poll(() => slide.evaluate((element) => (element as HTMLVideoElement).currentTime))
      .toBeGreaterThan(0);
  });

  // Played once, a clip ends on its poster: the frame chosen to stand for it,
  // for the rest of a slide that lasts minutes. The 24h cadence means nothing
  // else can change the slide.
  test("with loop=0 a clip that has played once settles back to its poster", async ({ page }) => {
    await gotoHydrated(page, clipUrl("&loop=0"));
    await waitForSlideshow(page);

    const slide = page.locator(slideshowSlide).first();
    await expect(slide).toHaveAttribute("data-media-kind", "video");
    await expect
      .poll(() => slide.evaluate((element) => (element as HTMLVideoElement).currentTime))
      .toBeGreaterThan(0);
    await slide.evaluate((element) => {
      const video = element as HTMLVideoElement;
      video.currentTime = Math.max(0, video.duration - 0.3);
    });

    const settled = page.locator(slideshowSlide).first();
    await expect(settled).toHaveAttribute("data-media-kind", "photo");
    await expect(settled).toHaveAttribute("src", clipPosterSrc);
  });

  test("clips=0 shows the clip as its poster still with no video element", async ({ page }) => {
    await gotoHydrated(page, clipUrl("&clips=0"));
    await waitForSlideshow(page);

    const slide = page.locator(slideshowSlide).first();
    await expect(slide).toHaveAttribute("data-media-kind", "photo");
    expect(await slide.evaluate((element) => element.tagName)).toBe("IMG");
    await expect(slide).toHaveAttribute("src", clipPosterSrc);

    // Nothing anywhere on the page plays the clip.
    await expect(page.locator("video")).toHaveCount(0);
  });
});

test.describe("Slideshow touch mode", () => {
  test.use({ hasTouch: true });
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Synthetic pointer-event dispatch is reliable only on Chromium",
  );

  // Force coarse-pointer detection and stub pointer capture so synthetic
  // PointerEvents can drive the slideshow gesture handlers without throwing.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const orig = window.matchMedia.bind(window);
      window.matchMedia = (query: string): MediaQueryList => {
        if (query.includes("hover: none") || query.includes("pointer: coarse")) {
          return {
            matches: true,
            media: query,
            onchange: null,
            addEventListener: () => {},
            removeEventListener: () => {},
            addListener: () => {},
            removeListener: () => {},
            dispatchEvent: () => false,
          } as MediaQueryList;
        }
        return orig(query);
      };
      Element.prototype.setPointerCapture = function () {};
      Element.prototype.releasePointerCapture = function () {};
      Element.prototype.hasPointerCapture = function () {
        return false;
      };
    });
  });

  const dispatchPointer = async (
    page: Page,
    type: "down" | "move" | "up",
    x: number,
    y: number,
  ) => {
    await page.evaluate(
      ({ type, x, y, selector }) => {
        const el = document.querySelector(selector) as HTMLElement | null;
        if (!el) throw new Error(`element ${selector} not found`);
        const ev = new PointerEvent(`pointer${type}`, {
          pointerId: 1,
          pointerType: "touch",
          clientX: x,
          clientY: y,
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          button: 0,
          buttons: type === "up" ? 0 : 1,
        });
        el.dispatchEvent(ev);
      },
      { type, x, y, selector: slideshowSlide },
    );
  };

  const imageCentre = async (page: Page) => {
    const box = await page.locator(slideshowSlide).first().boundingBox();
    if (!box) throw new Error("Slideshow image has no bounding box");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
  };

  const swipe = async (page: Page, dx: number, dy: number, steps = 6): Promise<void> => {
    const { x, y } = await imageCentre(page);
    await dispatchPointer(page, "down", x, y);
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await dispatchPointer(page, "move", x + dx * t, y + dy * t);
    }
    await dispatchPointer(page, "up", x + dx, y + dy);
  };

  // Dragging the slide aside used to reveal the page behind it — a black void
  // the width of the gesture — rather than the photograph the swipe leads to.
  test("a drag uncovers the photograph it is heading towards", async ({ page }) => {
    // This checks the single-image transform; a randomly chosen remix moves its grid.
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple&remix=0");
    await waitForSlideshow(page);
    await page.getByRole("button", { name: "Hide controls", exact: true }).click();
    await expect(page.locator("[data-paused]")).toHaveAttribute("data-controls-visible", "false");

    const image = page.locator(slideshowSlide).first();
    const currentSrc = await image.getAttribute("src");
    const peek = page.locator("[data-drag-peek]");
    await expect(peek).toHaveCount(0);

    // Hold the gesture open mid-drag rather than releasing it.
    const { x, y } = await imageCentre(page);
    await dispatchPointer(page, "down", x, y);
    await dispatchPointer(page, "move", x - 16, y);
    // Follow before the 24px hint threshold, including the actual browser
    // transform rather than just the gesture resolver's desired offset.
    await expect(image).toHaveCSS("transform", "matrix(1, 0, 0, 1, -16, 0)");
    for (const dx of [-20, -60, -110]) {
      await dispatchPointer(page, "move", x + dx, y);
    }

    await expect(peek).toHaveCount(1);
    expect(await peek.getAttribute("src")).not.toBe(currentSrc);
    // Check the rendered treatment: the old preview was already 85% opaque
    // here, and a missing/invalid opacity rule would make it fully opaque.
    const previewStyle = await peek.evaluate((el) => {
      const style = getComputedStyle(el);
      return { opacity: Number(style.opacity), scale: Number(style.scale) };
    });
    expect(previewStyle.opacity).toBeGreaterThan(0);
    expect(previewStyle.opacity).toBeLessThanOrEqual(0.42);
    expect(previewStyle.scale).toBeGreaterThan(0.9);
    expect(previewStyle.scale).toBeLessThan(1);

    // Returning through the centre must make the retained preview invisible,
    // then reveal it again without a transition trailing the finger.
    await dispatchPointer(page, "move", x, y);
    await expect(peek).toHaveCSS("opacity", "0");
    await dispatchPointer(page, "move", x - 110, y);
    await expect
      .poll(() => peek.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBeCloseTo(previewStyle.opacity, 3);
    const cue = page.locator('[class*="touchSideAffordanceRight"]');
    await expect(cue).toHaveCSS("backdrop-filter", "none");

    // Once the swipe settles the incoming layer is the picture itself.
    await dispatchPointer(page, "up", x - 110, y);
    await waitForImageChange(page, String(currentSrc));
    await expect(peek).toHaveCount(0);
    // And nothing it leaves behind shows: the retained preview once kept the
    // gesture's opacity and, holding the photograph after the new one, showed
    // through a portrait's letterbox until the next touch.
    for (const buffer of await page.locator("[data-drag-buffer]").all()) {
      await expect(buffer).toHaveCSS("opacity", "0");
    }
  });

  test("a committed swipe follows through while waiting for decode", async ({ page }) => {
    await gotoHydrated(
      page,
      "/slideshow?mode=random&filter=test-simple&remix=0&clips=0&delay=86400",
    );
    await waitForSlideshow(page);
    const slide = page.locator(slideshowSlide);
    await expect(slide).toHaveCSS("opacity", "1");
    const src = await slide.getAttribute("src");
    await page.evaluate(() => {
      const release = new Promise<void>((resolve) =>
        window.addEventListener("release-decode", () => resolve(), { once: true }),
      );
      // The proxy calls the original with its image as the receiver.
      // oxlint-disable-next-line typescript/unbound-method
      HTMLImageElement.prototype.decode = new Proxy(HTMLImageElement.prototype.decode, {
        async apply(decode, image: HTMLImageElement) {
          if (image.hasAttribute("data-media-kind")) await release;
          await decode.call(image);
        },
      });
    });
    await swipe(page, -90, 0);
    await waitForImageChange(page, String(src));
    const outgoing = page.locator('[data-media-kind][aria-hidden="true"]');
    await expect(outgoing).toHaveCSS("transform", "matrix(1, 0, 0, 1, -118, 0)");
    await expect(outgoing).toHaveCSS("opacity", "1");
    await expect(slide).toHaveCSS("opacity", "0");
    await expect(page.locator("[data-drag-peek]")).toHaveAttribute("data-settling", "false");
    await page.evaluate(() => window.dispatchEvent(new Event("release-decode")));
    await expect(slide).toHaveCSS("opacity", "1");
    await expect(outgoing).toHaveCount(0);
    await expect(page.locator("[data-drag-peek]")).toHaveCount(0);
  });

  test("horizontal swipe past commit advances to next photo", async ({ page }) => {
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple");
    await waitForSlideshow(page);

    const image = page.locator(slideshowSlide).first();
    const firstSrc = await image.getAttribute("src");

    // Swipe left past the 48px commit threshold → next photo.
    await swipe(page, -90, 0);
    await waitForImageChange(page, String(firstSrc));
    expect(await image.getAttribute("src")).not.toBe(firstSrc);
  });

  test("the controls come in under the finger that pulls them", async ({ page }) => {
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple&delay=86400");
    await waitForSlideshow(page);
    const container = page.locator("[data-paused]");
    await swipe(page, 0, -100, 10);
    await expect(container).toHaveAttribute("data-controls-visible", "false");

    const toolbar = page.locator("[data-settings-open]");
    await expect(toolbar).toHaveCSS("opacity", "0");
    const { x, y } = await imageCentre(page);
    await dispatchPointer(page, "down", x, y);
    await dispatchPointer(page, "move", x, y + 40);
    await dispatchPointer(page, "move", x, y + 90);
    await expect(toolbar).toHaveCSS("opacity", "1");
    await expect(container).toHaveAttribute("data-controls-visible", "false");
    await dispatchPointer(page, "move", x, y + 2);
    await expect(toolbar).toHaveCSS("opacity", "0");
    await dispatchPointer(page, "up", x, y + 2);
  });

  test("rebound touches do what they were bound to", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "slideshow-touch",
        JSON.stringify({ tap: "pause", swipeLeft: "controls", swipeDown: "none", hold: "next" }),
      );
    });
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple&remix=0&delay=86400");
    await waitForSlideshow(page);
    const container = page.locator("[data-paused]");
    const image = page.locator(slideshowSlide).first();
    const { x, y } = await imageCentre(page);

    await swipe(page, 0, -100, 10);
    await expect(container).toHaveAttribute("data-controls-visible", "false");
    const first = await image.getAttribute("src");
    await swipe(page, 0, 100, 10);
    await expect(container).toHaveAttribute("data-controls-visible", "false");

    await dispatchPointer(page, "down", x, y);
    await dispatchPointer(page, "up", x, y);
    await expect(container).toHaveAttribute("data-paused", "true");
    await swipe(page, -90, 0);
    await expect(container).toHaveAttribute("data-controls-visible", "true");
    expect(await image.getAttribute("src")).toBe(first);

    await dispatchPointer(page, "down", x, y);
    await waitForImageChange(page, String(first));
    const held = await image.getAttribute("src");
    await dispatchPointer(page, "up", x, y);
    await expect(container).toHaveAttribute("data-paused", "true");
    expect(await image.getAttribute("src")).toBe(held);
  });

  test("pull up with controls hidden forces a remix advance", async ({ page }) => {
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple");
    await waitForSlideshow(page);

    const container = page.locator("[data-paused]");
    const image = page.locator(slideshowSlide).first();

    // First pull-up hides the (initially visible) controls.
    await swipe(page, 0, -100, 10);
    await expect(container).toHaveAttribute("data-controls-visible", "false");

    // Second pull-up with controls hidden forces the next advance to be a
    // remix (mirrors the "Remix now" button), which moves to a new seed photo.
    const beforeSrc = await image.getAttribute("src");
    await swipe(page, 0, -100, 10);
    await waitForImageChange(page, String(beforeSrc));
    expect(await image.getAttribute("src")).not.toBe(beforeSrc);
  });

  // Real iPad Safari fires a click event after every touch pointerup. The
  // chromium PointerEvent dispatch in our tests does NOT, so we have to
  // synthesise it explicitly to validate the suppression logic.
  const dispatchClick = async (page: Page, x: number, y: number) => {
    await page.evaluate(
      ({ x, y, selector }) => {
        const el = document.querySelector(selector) as HTMLElement | null;
        if (!el) throw new Error(`element ${selector} not found`);
        el.dispatchEvent(
          new MouseEvent("click", {
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
            button: 0,
          }),
        );
      },
      { x, y, selector: slideshowSlide },
    );
  };

  test("synthetic click after a mid-distance touch gesture does not advance the photo", async ({
    page,
  }) => {
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple");
    await waitForSlideshow(page);

    const image = page.locator(slideshowSlide).first();
    const firstSrc = await image.getAttribute("src");

    const { x, y } = await imageCentre(page);
    await dispatchPointer(page, "down", x, y);
    // 30px: above the 12px tap threshold, below the 48px swipe commit
    // threshold — the cancelled-gesture fall-through.
    await dispatchPointer(page, "move", x - 30, y);
    await dispatchPointer(page, "up", x - 30, y);
    await dispatchClick(page, x - 30, y);

    await settleUi(page);
    expect(await image.getAttribute("src")).toBe(firstSrc);
  });

  test("side affordances stay hidden during touch when controls are visible", async ({ page }) => {
    await gotoHydrated(page, "/slideshow?mode=random&filter=test-simple");
    await waitForSlideshow(page);

    const container = page.locator("[data-paused]");
    await expect(container).toHaveAttribute("data-controls-visible", "true");

    const { x, y } = await imageCentre(page);
    await dispatchPointer(page, "down", x, y);

    // The idle-peek opacity (0.32) outranks the controls-visible hide rule on
    // raw specificity grounds. Without the data-controls-visible="false"
    // qualifier on the peek selector, the side chevrons flash whenever the
    // user touches the image with the toolbar open. Verify they stay hidden.
    const opacities = await page.evaluate(() => {
      const pick = (sel: string) => {
        const el = document.querySelector(sel);
        return el ? Number(getComputedStyle(el).opacity) : null;
      };
      return {
        left: pick('[class*="touchSideAffordanceLeft"]'),
        right: pick('[class*="touchSideAffordanceRight"]'),
      };
    });
    // Guard against a silent pass if CSS Modules ever changes its hash format
    // and the substring selector misses — `null < 0.05` would otherwise be
    // truthy because null coerces to 0.
    expect(opacities.left).not.toBeNull();
    expect(opacities.right).not.toBeNull();
    expect(opacities.left).toBeLessThan(0.05);
    expect(opacities.right).toBeLessThan(0.05);

    await dispatchPointer(page, "up", x, y);
  });
});

test("the history filmstrip jumps back and only exists with the menu open", async ({ page }) => {
  await gotoHydrated(page, "/slideshow?filter=test-simple&mode=random&remix=0&delay=86400");
  await waitForSlideshow(page);
  const image = page.locator(slideshowSlide).first();
  const first = await image.getAttribute("src");
  await revealControls(page);
  await page.locator('button:has-text("Next")').click();
  await waitForImageChange(page, String(first));
  await openSettings(page);
  const strip = page.locator('[aria-label="Slideshow history"]');
  await expect(strip.getByRole("button")).toHaveCount(2);
  await strip.getByRole("button").first().click();
  await expect(image).toHaveAttribute("src", String(first));
  await expect(strip.getByRole("button").first()).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "Hide controls", exact: true }).click();
  await expect(strip).toHaveCount(0);
});

test("presets restore the selection, timing and display, including On this day", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2027-11-06T12:00:00"));
  await gotoHydrated(
    page,
    "/slideshow?mode=random&filter=test-simple&delay=123&clock=1&anniversary=1&remix=0",
  );
  await waitForSlideshow(page);
  await expect(page.locator(slideshowSlide).first()).toHaveAttribute("src", /DSCF0506-2/);
  await revealControls(page);
  await openSettings(page);
  await expect(page.getByRole("button", { name: "On this day" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByLabel("Preset name").fill("November");
  await page.getByRole("button", { name: "Save preset" }).click();
  await expect(page.getByLabel("Saved presets")).toHaveValue("November");
  await gotoHydrated(page, "/slideshow?mode=weighted&clock=0&delay=240");
  await waitForSlideshow(page);
  await revealControls(page);
  await openSettings(page);
  await page.getByLabel("Saved presets").selectOption("November");
  await page.getByRole("button", { name: "Load preset" }).click();
  await expect(page).toHaveURL(/anniversary=1/);
  await waitForSlideshow(page);
  await revealControls(page);
  await openSettings(page);
  await expect(page.getByRole("combobox", { name: "Clock", exact: true })).toHaveValue("digital");
  expect(new URL(page.url()).searchParams.get("delay")).toBe("123");
  expect(new URL(page.url()).searchParams.get("filter")).toBe("test-simple");
  await page.getByLabel("Saved presets").selectOption("November");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete preset" }).click();
  await expect(page.getByLabel("Saved presets")).toHaveCount(0);
});

test("On this day follows the local date after a kiosk resumes", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-11-05T12:00:00"));
  await gotoHydrated(
    page,
    "/slideshow?mode=random&filter=test-simple&delay=86400&anniversary=1&remix=0",
  );
  await waitForSlideshow(page);
  await revealControls(page);
  await expect(page.getByText(/No anniversaries today/)).toBeVisible();
  for (const [day, filename] of [
    ["06", /DSCF0506-2/],
    ["07", /DSCF0593/],
  ] as const) {
    await page.clock.setFixedTime(new Date("2027-11-" + day + "T12:00:00"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.locator(slideshowSlide).first()).toHaveAttribute("src", filename);
    await expect(page.getByText(/No anniversaries today/)).toHaveCount(0);
  }
});
