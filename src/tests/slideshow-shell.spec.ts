import { expect, test, type Locator } from "@playwright/test";
import { gotoHydrated } from "./hydrated";

// These cases replace network responses deliberately. A controlling worker
// bypasses page.route and can silently serve the real app instead of the fault.
// The real service-worker/offline journey lives in pwa-slideshow.spec.ts.
test.use({ serviceWorkers: "block" });

/* The top slide element inside the runtime frame: the <img> loading a photo (or
 * a clip's poster) or the <video> playing a clip. Non-top layers carry
 * aria-hidden="true", so this names the visible slide exactly as
 * `img[alt]:not([aria-hidden="true"])` did before clips could play. */
const slideshowSlide = '[data-media-kind]:not([aria-hidden="true"])';

// Linux WebKit decodes AVIF on the main thread: a 3200px variant, which an iPad
// viewport selects, blocks it for about half a second, and the slideshow keeps
// several decoded. Animation frames then barely run, so the shell never sees a
// photograph presented and Playwright's stability checks never settle. Safari
// on an iPad decodes off the main thread. These cases are about recovery, not
// resolution, so WebKit is served the 800px variant (about 50ms to decode)
// under the URL it asked for.
//
// Linux WebKit also composites in software, and a backdrop blur across an iPad
// Pro viewport at 2x costs it seconds a frame: measured, animation frames fell
// from ~40 a second to none within two seconds of the toolbar opening, with or
// without a photograph, and came back at 24-45 with the blur removed. With no
// frames, a click never sees its target "stable"; in CI it waited out the
// touch toolbar's 30-second dwell and landed on the photograph instead. Safari
// on an iPad blurs on the GPU, so the blur goes, in every frame, and nothing
// these cases check depends on it.
test.beforeEach(async ({ page, browserName }) => {
  if (browserName !== "webkit") return;
  await page.addInitScript(() => {
    const style = document.createElement("style");
    style.textContent =
      "*, *::before, *::after { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }";
    document.addEventListener("DOMContentLoaded", () => document.head.append(style), {
      once: true,
    });
  });
  // Variant URLs encode the "@" as %40.
  await page.route(/(@|%40)(1600|3200)\.avif(\?|$)/, (route) =>
    route.continue({
      url: route
        .request()
        .url()
        .replace(/(@|%40)(1600|3200)\.avif/, "$1800.avif"),
    }),
  );
});
const updateTestUrl = `/slideshow/shell?mode=random&filter=test-simple&delay=86400&photo=${encodeURIComponent("../albums/test-simple/DSCF2485-2.jpg")}`;

async function expectMenuCountingDown(button: Locator) {
  const ring = button.locator('[class*="hideProgressRing"]');
  const readRing = () =>
    ring.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        progress: Number.parseFloat(style.getPropertyValue("--hide-progress")),
        gradient: style.backgroundImage,
      };
    });
  const before = await readRing();
  expect(before.progress).toBeGreaterThan(0);
  expect(before.gradient).toContain("conic-gradient");
  await expect
    .poll(
      async () => {
        const after = await readRing();
        return after.progress < before.progress && after.gradient !== before.gradient;
      },
      { timeout: 5_000 },
    )
    .toBe(true);
}

test.describe("touch slideshow controls", () => {
  test.use({ hasTouch: true });

  test("touch controls hide after a shell reload even when runtime painting stops", async ({
    page,
  }) => {
    test.setTimeout(80_000);
    await page.addInitScript(() => {
      const state = window as Window & { __stallAnimationFrames?: () => void };
      const requestFrame = window.requestAnimationFrame.bind(window);
      const cancelFrame = window.cancelAnimationFrame.bind(window);
      const pending = new Set<number>();
      window.requestAnimationFrame = (callback) => {
        let id = 0;
        id = requestFrame((time) => {
          pending.delete(id);
          callback(time);
        });
        pending.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        pending.delete(id);
        cancelFrame(id);
      };
      state.__stallAnimationFrames = () => {
        pending.forEach(cancelFrame);
        pending.clear();
        window.requestAnimationFrame = () => 0;
      };
    });
    await gotoHydrated(page, updateTestUrl);
    const frame = page.locator('iframe[title="Slideshow"]');
    await expect(frame).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    await expect(frame).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
    const runtime = await (await frame.elementHandle())!.contentFrame();
    expect(runtime).not.toBeNull();
    const controls = runtime!.locator("[data-controls-visible][data-paused]");
    await expect(controls).toHaveAttribute("data-controls-visible", "true");
    await runtime!.evaluate(() => {
      (window as Window & { __stallAnimationFrames?: () => void }).__stallAnimationFrames!();
    });
    // A deadline alone can hide the menu while the ring stays frozen at full.
    await expectMenuCountingDown(runtime!.locator('button[aria-label="Hide controls"]'));
    await expect(controls).toHaveAttribute("data-controls-visible", "false", { timeout: 35_000 });
    await expect(frame).toHaveAttribute("data-ready", "true");
  });
});

test("an automatic code swap leaves the menu shut under a parked cursor", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "needs a mouse");
  await gotoHydrated(page, updateTestUrl);
  const frame = page.locator('iframe[title="Slideshow"]');
  await expect(frame).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  // Permission for the toolbar's fullscreen button travels on the frame.
  const runtime = await (await frame.elementHandle())!.contentFrame();
  expect(await runtime!.evaluate(() => document.fullscreenEnabled)).toBe(true);
  await page.mouse.move(600, 90);
  await page.mouse.move(640, 60);

  await page.route("**/version.json", (route) =>
    route.fulfill({ json: { buildVersion: "future-build" } }),
  );
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(frame).toHaveAttribute("data-runtime-generation", "1");
  await expect(frame).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  const controls = page
    .frameLocator('iframe[title="Slideshow"]')
    .locator("[data-controls-visible][data-paused]");
  // The browser tells the new frame about the cursor a moment after it appears.
  await page.waitForTimeout(500);
  await expect(controls).toHaveAttribute("data-controls-visible", "false");

  // Moving it is still how the menu opens.
  await page.mouse.move(660, 50);
  await page.mouse.move(680, 40);
  await expect(controls).toHaveAttribute("data-controls-visible", "true");
});

test("a runtime that stops reporting health recovers without releasing the parent lock", async ({
  page,
}) => {
  test.setTimeout(110_000);
  await page.addInitScript(() => {
    const state = window as Window & { __dropHealth?: boolean; __wakeReleases?: number };
    state.__wakeReleases = 0;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () =>
          Object.assign(new EventTarget(), {
            released: false,
            release: async () => {
              state.__wakeReleases = (state.__wakeReleases ?? 0) + 1;
            },
          }),
      },
    });
    window.addEventListener(
      "message",
      (event) => {
        if (state.__dropHealth && event.data?.health) event.stopImmediatePropagation();
      },
      { capture: true },
    );
  });
  await gotoHydrated(page, updateTestUrl);
  const frame = page.locator('iframe[title="Slideshow"]');
  await expect(frame).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("slideshow-shell-status") ?? "null")?.runtimeHealth
            ?.health?.presentedAt,
      ),
    )
    .toBeTruthy();
  const generation = Number(await frame.getAttribute("data-runtime-generation"));
  const photo = page.getByAltText("Last displayed photograph");
  const source = await photo.getAttribute("src");
  await page.evaluate(() => {
    (window as Window & { __dropHealth?: boolean }).__dropHealth = true;
  });
  await expect
    .poll(async () => Number(await frame.getAttribute("data-runtime-generation")), {
      timeout: 65_000,
    })
    .toBeGreaterThan(generation);
  await expect(photo).toHaveAttribute("src", source!);
  await page.evaluate(() => {
    (window as Window & { __dropHealth?: boolean }).__dropHealth = false;
  });
  await expect(frame).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  expect(
    await page.evaluate(() => (window as Window & { __wakeReleases?: number }).__wakeReleases),
  ).toBe(0);
});

test("the slideshow shell swaps code without releasing its wake lock", async ({ page }) => {
  test.setTimeout(45_000);
  // The corner status pill is opt-in — a kiosk shows photos, not a build hash —
  // and this test drives the panel behind it, so it asks for the pill the same
  // way the diagnostics page does.
  await page.addInitScript(() => {
    window.localStorage.setItem("slideshow-status-pill", "on");
  });
  await page.addInitScript(() => {
    const state = window as Window & {
      __wakeLockReleaseCount?: number;
      __wakeLockRequestCount?: number;
    };
    state.__wakeLockReleaseCount = 0;
    state.__wakeLockRequestCount = 0;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          state.__wakeLockRequestCount = (state.__wakeLockRequestCount ?? 0) + 1;
          const sentinel = new EventTarget() as EventTarget & { release: () => Promise<void> };
          sentinel.release = async () => {
            state.__wakeLockReleaseCount = (state.__wakeLockReleaseCount ?? 0) + 1;
            sentinel.dispatchEvent(new Event("release"));
          };
          return sentinel;
        },
      },
    });
  });

  await gotoHydrated(page, updateTestUrl);

  const diagnostics = page.getByRole("group", { name: "Slideshow diagnostics" });
  // Readiness now includes database/image decode, not just mounting JavaScript.
  await expect(diagnostics).toHaveAttribute("data-code-status", "current", { timeout: 20_000 });
  await page.getByRole("button", { name: "Slideshow diagnostics" }).focus();
  await page.keyboard.press("Enter");
  await expect(diagnostics.getByText("Screen awake")).toBeVisible();

  const runtime = page.frameLocator('iframe[title="Slideshow"]');
  const image = runtime.locator(slideshowSlide).first();
  await expect(image).toBeVisible({ timeout: 15_000 });
  const photoBeforeUpdate = await image.getAttribute("src");
  expect(
    await runtime
      .locator("body")
      .evaluate(
        () => (window as Window & { __wakeLockRequestCount?: number }).__wakeLockRequestCount ?? 0,
      ),
  ).toBe(0);
  await expect(runtime.getByRole("button", { name: "Staying awake" })).toBeVisible();

  // Serve a new build identity at the script boundary, retaining the real
  // runtime's decode/reveal acknowledgement and its genuine message source.
  const originalVersion = (await (await page.request.get("/version.json")).json())
    .buildVersion as string;
  await page.route("**/_next/static/**/*.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replaceAll(originalVersion, "future-build"),
    });
  });
  await page.route("**/version.json", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ buildVersion: "future-build" }),
    });
  });
  // WebKit can stop delivering the two frames Playwright's pointer stability
  // check requires. Keyboard activation still exercises the native button.
  await diagnostics.getByRole("button", { name: "Check for code update" }).focus();
  await page.keyboard.press("Enter");

  await expect(page.locator('iframe[title="Slideshow"]')).toHaveAttribute(
    "src",
    /shellVersion=future-build/,
  );
  await expect(image).toBeVisible({ timeout: 15_000 });
  await expect(image).toHaveAttribute("src", String(photoBeforeUpdate));
  await expect(page.locator('iframe[title="Slideshow"]')).toHaveAttribute("data-ready", "true");
  await expect(diagnostics).toHaveAttribute("data-code-status", "current");
  // Nobody touched anything, so the replacement does not open the menu.
  await expect(runtime.locator("[data-controls-visible][data-paused]")).toHaveAttribute(
    "data-controls-visible",
    "false",
  );
  expect(
    await page.evaluate(
      () => (window as Window & { __wakeLockReleaseCount?: number }).__wakeLockReleaseCount,
    ),
  ).toBe(0);
});

test("a blank code update keeps the last photograph and recovers without releasing the lock", async ({
  page,
}) => {
  // Initial presentation (20s), readiness deadline + backoff (40s), and
  // recovered presentation (20s) each retain their own bounded assertion.
  test.setTimeout(100_000);
  await page.addInitScript(() => {
    localStorage.setItem("slideshow-status-pill", "on");
    const state = window as Window & { __wakeReleases?: number };
    state.__wakeReleases = 0;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () =>
          Object.assign(new EventTarget(), {
            release: async () => {
              state.__wakeReleases = (state.__wakeReleases ?? 0) + 1;
            },
          }),
      },
    });
  });
  await gotoHydrated(page, updateTestUrl);
  const diagnostics = page.getByRole("group", { name: "Slideshow diagnostics" });
  const frame = page.locator('iframe[title="Slideshow"]');
  await expect(diagnostics).toHaveAttribute("data-code-status", "current", { timeout: 20_000 });
  const lastPhoto = page.getByAltText("Last displayed photograph");
  await expect
    .poll(() => lastPhoto.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  const source = await lastPhoto.getAttribute("src");
  const originalVersion = (await (await page.request.get("/version.json")).json())
    .buildVersion as string;
  let advertisedVersion = "synthetic-update";
  await page.route("**/version.json", (route) =>
    route.fulfill({ json: { buildVersion: advertisedVersion } }),
  );
  let broken = true;
  await page.route("**/slideshow?**shellVersion=**", async (route) => {
    if (!broken) {
      await route.continue();
      return;
    }
    // Mimic the original bug: JavaScript boots and reports its build, but the
    // photo/database part never arrives. A wake-lock shim alone cannot catch it.
    await route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><body style="background:black"><script>
      parent.postMessage({type:"snapshots:slideshow-ready",buildVersion:"synthetic-update"},location.origin);
    </script></body></html>`,
    });
  });
  await page.getByRole("button", { name: "Slideshow diagnostics" }).focus();
  await page.keyboard.press("Enter");
  await diagnostics.getByRole("button", { name: "Check for code update" }).focus();
  await page.keyboard.press("Enter");
  await expect(frame).toHaveAttribute("src", /shellVersion=synthetic-update/);
  await expect(frame).toHaveAttribute("data-ready", "false");
  await expect(frame).toHaveCSS("opacity", "0");
  await expect(lastPhoto).toHaveAttribute("src", source!);
  await expect(lastPhoto).toBeVisible();
  await expect(diagnostics).not.toHaveAttribute("data-code-status", "current");
  await page.screenshot({
    path: test.info().outputPath("retained-photo-during-broken-update.png"),
  });

  // Let the real readiness deadline run, without sleeps or pretending a photo
  // has decoded. It must recover even though boot already acknowledged JS.
  const generation = Number(await frame.getAttribute("data-runtime-generation"));
  await expect
    .poll(async () => Number(await frame.getAttribute("data-runtime-generation")), {
      // 20s readiness deadline plus the first 15s retry backoff.
      timeout: 40_000,
    })
    .toBeGreaterThan(generation);
  await expect(lastPhoto).toHaveAttribute("src", source!);

  broken = false;
  advertisedVersion = originalVersion;
  await diagnostics.getByRole("button", { name: "Check for code update" }).focus();
  await page.keyboard.press("Enter");
  await expect(frame).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  await expect(diagnostics).toHaveAttribute("data-code-status", "current");
  expect(
    await page.evaluate(() => (window as Window & { __wakeReleases?: number }).__wakeReleases),
  ).toBe(0);
});

test("wake-lock failure never blocks the embedded slideshow", async ({ page }) => {
  // This case reads the panel's own account of the failure, so it opts into the
  // pill that opens it.
  await page.addInitScript(() => {
    window.localStorage.setItem("slideshow-status-pill", "on");
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request: async () => Promise.reject(new Error("wake lock denied")) },
    });
  });

  await gotoHydrated(page, "/slideshow/shell?mode=random&delay=86400");
  const prompt = page.getByRole("button", {
    name: "Keep slideshow awake",
  });
  await expect(prompt).toBeVisible();
  await prompt.click();
  // A refused request remains visible as a small recovery button, not a
  // full-screen interception layer. The diagnostics control must stay usable.
  await expect(prompt).toBeVisible();

  const runtime = page.frameLocator('iframe[title="Slideshow"]');
  await expect(runtime.locator(slideshowSlide).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Slideshow diagnostics" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Wake lock off")).toBeVisible();
});

test("slideshow exit controls leave the outer shell", async ({ page }) => {
  // The slide alone may take 15s, and a document navigation follows it — the
  // same journey as the context-link case below, so the same budget.
  test.setTimeout(45_000);
  await gotoHydrated(page, "/slideshow/shell?mode=random&delay=86400");
  const runtime = page.frameLocator('iframe[title="Slideshow"]');
  await expect(runtime.locator(slideshowSlide).first()).toBeVisible({ timeout: 15_000 });
  await runtime.getByRole("link", { name: "Snapshots", exact: true }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('iframe[title="Slideshow"]')).toHaveCount(0);
});

test("slideshow context links leave the outer shell", async ({ page }) => {
  // This journey includes the photo-ready shell (up to 20s) followed by a
  // second document navigation; the default 15s budget cannot cover both.
  test.setTimeout(45_000);
  // This case proves the outer-document handoff, not album rendering (covered
  // by smoke.spec.ts). Keep the destination minimal: native video controls in
  // Linux iPad-emulated WebKit can stall even a script-disabled album document.
  await page.route("**/album/test-simple", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Album destination</title><h1>Album destination</h1>",
    }),
  );
  await gotoHydrated(page, updateTestUrl);
  const runtime = page.frameLocator('iframe[title="Slideshow"]');
  await expect(runtime.locator(slideshowSlide).first()).toBeVisible({ timeout: 15_000 });

  const arrived = page.waitForURL(/\/album\/test-simple#/, { waitUntil: "domcontentloaded" });
  await runtime.getByRole("button", { name: "Settings", exact: true }).click();
  await runtime.getByRole("link", { name: / in / }).last().click();
  await arrived;
  await expect(page.locator('iframe[title="Slideshow"]')).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Album destination" })).toBeVisible();
});

test("the shell retains a clip's poster still while the runtime plays the clip", async ({
  page,
  browserName,
}) => {
  // The premise is that the clip actually plays: the runtime reveals a clip only
  // once its first frame is available (readyState >= 2) and otherwise skips it
  // rather than stalling, so a browser that cannot decode the transcoded H.264
  // MP4 (Linux WebKit, as the album video work already notes) has no poster
  // presenting to retain.
  test.skip(browserName !== "chromium", "The clip's H.264 MP4 may not decode outside Chromium");
  // The readiness deadline (a clip that never reaches readyState >= 2 must still
  // not stall the show), plus the reveal, can take longer than a photo's; the
  // clip plays only once its layer is revealed.
  test.setTimeout(60_000);
  // The one real clip in the E2E database, addressed by path so the shuffle
  // cannot choose it, with remix off so it is the single slide on screen.
  const clipPath = "../albums/test-simple/DSCF0159.MOV";
  const clipVideoSrc =
    "/data/albums/test-simple/.resized_videos/DSCF0159.MOV%401920-q28.mp4?metadata=1";
  const clipPosterSrc = "/data/albums/test-simple/.resized_images/DSCF0159.MOV%403200.avif";
  await gotoHydrated(
    page,
    `/slideshow/shell?mode=random&filter=test-simple&remix=0&delay=86400&photo=${encodeURIComponent(clipPath)}`,
  );
  const frame = page.locator('iframe[title="Slideshow"]');
  await expect(frame).toHaveAttribute("data-ready", "true", { timeout: 40_000 });
  await expect(frame).toHaveAttribute("data-retained", "true");

  // The runtime renders the clip as a <video> pointing at the transcoded file…
  const runtime = page.frameLocator('iframe[title="Slideshow"]');
  const video = runtime.locator('video[data-media-kind="video"]:not([aria-hidden="true"])');
  await expect(video).toHaveAttribute("src", clipVideoSrc);

  // …while the shell itself keeps only a still: the poster frame, exactly as it
  // would for a photograph. A playing <video> never replaces the retained image.
  await expect(page.locator("video")).toHaveCount(0);
  const retained = page.getByAltText("Last displayed photograph");
  await expect(retained).toHaveAttribute("src", clipPosterSrc);
  await expect(retained).toBeVisible();
});
