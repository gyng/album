import { expect, test, type Page } from "@playwright/test";
import { gotoHydrated } from "./hydrated";
import { NAMED_THEMES } from "../util/theme";

/** Everything a theme could do to a photograph, as one comparable string. */
const photographFrame = (page: Page): Promise<string> =>
  page
    .locator("main img")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return [
        style.borderWidth,
        style.outlineStyle,
        style.outlineWidth,
        style.boxShadow,
        style.filter,
      ].join("|");
    });

const expectNoDocumentOverflow = async (page: Page) => {
  const dimensions = await page.locator("html").evaluate((root) => ({
    clientWidth: root.clientWidth,
    scrollWidth: root.scrollWidth,
  }));

  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
};

const doubleRenderedTextSize = async (page: Page) => {
  await page.locator("body").evaluate(() => {
    const elements = [...document.querySelectorAll<HTMLElement>("*")];
    const fontSizes = elements.map((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    );

    elements.forEach((element, index) => {
      element.style.fontSize = `${fontSizes[index]! * 2}px`;
    });
  });
};

test.describe("Responsive UI", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
  });

  test("home navigation aligns with the page content on a cold load", async ({ page }) => {
    await gotoHydrated(page, "/");

    const albums = page.getByRole("link", { name: "Albums", exact: true });
    const heading = page.getByRole("heading", { name: "Snapshots", exact: true });
    const [albumsBox, headingBox] = await Promise.all([
      albums.boundingBox(),
      heading.boundingBox(),
    ]);

    expect(albumsBox).not.toBeNull();
    expect(headingBox).not.toBeNull();
    expect(albumsBox!.x).toBeCloseTo(headingBox!.x, 0);
  });

  test("theme picker hover stays visually quiet", async ({ page }) => {
    await gotoHydrated(page, "/?theme=light");

    const picker = page.getByLabel("Theme");
    const resting = await picker.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        border: style.borderColor,
        colour: style.color,
      };
    });

    await picker.hover();
    await picker.evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );
    const hovered = await picker.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        border: style.borderColor,
        colour: style.color,
      };
    });

    expect(hovered).toEqual(resting);
  });

  test("iPad portrait keeps the theme picker visible and all navigation links reachable", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      ...(baseURL !== undefined ? { baseURL } : {}),
      hasTouch: true,
      isMobile: true,
      viewport: { width: 834, height: 1194 },
    });
    const tabletPage = await context.newPage();

    try {
      await gotoHydrated(tabletPage, "/");

      const picker = tabletPage.getByLabel("Theme");
      await expect(picker).toBeInViewport();
      const pickerBox = await picker.boundingBox();
      expect(pickerBox).not.toBeNull();
      expect(pickerBox!.x + pickerBox!.width).toBeLessThanOrEqual(834);
      expect(pickerBox!.height).toBeGreaterThanOrEqual(44);

      const lastLink = tabletPage
        .getByRole("navigation")
        .getByRole("link", { name: "Fun!", exact: true });
      await lastLink.scrollIntoViewIfNeeded();
      await expect(lastLink).toBeInViewport();
      await expect(picker).toBeInViewport();
      await expectNoDocumentOverflow(tabletPage);
    } finally {
      await context.close();
    }
  });

  test("iPad landscape brings the first album photograph into the opening viewport", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      ...(baseURL !== undefined ? { baseURL } : {}),
      hasTouch: true,
      isMobile: true,
      viewport: { width: 1194, height: 834 },
    });
    const tabletPage = await context.newPage();

    try {
      await gotoHydrated(tabletPage, "/album/test-simple");

      const photograph = tabletPage.getByTestId("photoblockel").first().getByRole("img");
      const photographBox = await photograph.boundingBox();
      expect(photographBox).not.toBeNull();
      expect(photographBox!.y).toBeLessThan(834 * 0.4);
      await expect(tabletPage.getByLabel("Photo details").first()).toBeInViewport();
      await expectNoDocumentOverflow(tabletPage);
    } finally {
      await context.close();
    }
  });

  test("iPad Split View retains the compact landscape album opening", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      ...(baseURL !== undefined ? { baseURL } : {}),
      hasTouch: true,
      isMobile: true,
      viewport: { width: 597, height: 834 },
    });
    const tabletPage = await context.newPage();

    try {
      await gotoHydrated(tabletPage, "/album/test-simple");

      const photograph = tabletPage.getByTestId("photoblockel").first().getByRole("img");
      const photographBox = await photograph.boundingBox();
      expect(photographBox).not.toBeNull();
      expect(photographBox!.y).toBeLessThan(834 * 0.4);
      const theme = tabletPage.getByRole("combobox", { name: "Theme", exact: true });
      await theme.scrollIntoViewIfNeeded();
      await expect(theme).toBeInViewport();
      await expectNoDocumentOverflow(tabletPage);
    } finally {
      await context.close();
    }
  });

  // The registry is the list, so a new theme is held to this without being
  // added here.
  test("every named theme loads its own faces and frames photographs only where it should", async ({
    page,
  }) => {
    // One page load per theme, against a budget meant for one journey.
    test.slow();
    const framed: readonly string[] = [
      "neobrutalism",
      "frutiger-aero",
      "memphis",
      "jazz",
      "illuminated",
      "desktop",
      "game-boy",
      "mosaic",
      "geocities",
      "bling",
      "ugly",
    ];
    await page.goto("/?theme=light", { waitUntil: "load" });
    const plainPhotograph = await photographFrame(page);

    for (const theme of NAMED_THEMES) {
      await page.goto(`/?theme=${theme}`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator("html")).toHaveClass(new RegExp(`theme-${theme}`));

      const appearance = await page
        .getByRole("heading", { name: "Snapshots", exact: true })
        .evaluate((element) => {
          // A stack may open with the reader's own copy of the face (Segoe UI,
          // San Francisco), so any bundled one that loaded will do.
          const families = (element: Element) =>
            getComputedStyle(element)
              .fontFamily.split(",")
              .map((family) => family.trim().replace(/^"|"$/g, ""));
          const loaded = (family: string) =>
            [...document.fonts].some(
              (face) => face.family.replace(/^"|"$/g, "") === family && face.status === "loaded",
            );
          const stacks = [families(document.body), families(element)];
          return {
            missing: stacks.filter((stack) => !stack.some(loaded)),
            // A repeating ground is on the body; a picture is pinned behind it.
            scenery: [null, "::before"]
              .map((layer) => getComputedStyle(document.body, layer).backgroundImage)
              .filter((image) => image !== "none"),
          };
        });

      expect(appearance.missing, theme).toEqual([]);
      // A teletext page is black, and nothing else.
      if (theme !== "teletext") expect(appearance.scenery, theme).not.toEqual([]);

      const frame = await photographFrame(page);
      if (framed.includes(theme)) expect(frame, theme).not.toBe(plainPhotograph);
      else expect(frame, theme).toBe(plainPhotograph);
      await expectNoDocumentOverflow(page);
    }
  });

  test("plain light and dark retain the original heading typography", async ({ page }) => {
    for (const theme of ["light", "dark"]) {
      await gotoHydrated(page, `/?theme=${theme}`);

      const typography = await page
        .getByRole("heading", { name: "Snapshots", exact: true })
        .evaluate((element) => ({
          bodyFamily: getComputedStyle(document.body).fontFamily,
          bodyWeight: getComputedStyle(document.body).fontWeight,
          headingFamily: getComputedStyle(element).fontFamily,
          headingWeight: getComputedStyle(element).fontWeight,
        }));

      expect(typography.headingFamily).toBe(typography.bodyFamily);
      expect(Number(typography.headingWeight)).toBeGreaterThan(Number(typography.bodyWeight));
    }
  });

  test("timeline shows each full year without nested horizontal scrolling", async ({ page }) => {
    await gotoHydrated(page, "/timeline");

    await expectNoDocumentOverflow(page);

    const cell = page.locator("button[data-date]").first();
    await expect(cell).toBeVisible();
    const yearScroll = await page
      .getByRole("region", { name: /^\d{4} timeline$/ })
      .first()
      .evaluate((year) => ({ clientWidth: year.clientWidth, scrollWidth: year.scrollWidth }));
    expect(yearScroll.scrollWidth).toBeLessThanOrEqual(yearScroll.clientWidth);
  });

  // The details panel is sized by its content, and the raw-EXIF block inside it
  // is one long unwrapped line. On a phone that used to stretch the panel to
  // 450px inside a 375px layout width. The document itself never overflowed —
  // the panel simply hung off the side — so expectNoDocumentOverflow cannot see
  // this and the panel has to be measured directly.
  test("photo details panel stays within a phone viewport when raw EXIF is open", async ({
    page,
  }) => {
    await gotoHydrated(page, "/album/test-simple");

    // Targets the summary's accessible name, which the control's contract
    // guarantees; <summary>'s implicit role differs between engines.
    await page.locator('summary[aria-label="Photo details"]').first().click();
    const panel = page.locator('[class*="mediaDetailsContent"]').first();
    await expect(panel).toBeVisible();

    const measurement = await panel.evaluate((element) => {
      const raw = [...element.querySelectorAll("details")].find((candidate) =>
        candidate.querySelector("summary")?.textContent?.includes("Raw EXIF"),
      );
      const pre = raw?.querySelector("pre");
      if (!raw || !pre) {
        return null;
      }

      raw.open = true;
      // The fixture album's EXIF is short, so the condition that caused the
      // overflow is created explicitly rather than left to the fixture.
      pre.textContent = `${"x".repeat(400)}\n${pre.textContent ?? ""}`;

      const box = element.getBoundingClientRect();
      return {
        left: box.left,
        right: box.right,
        viewportWidth: document.documentElement.clientWidth,
        preOverflows: pre.scrollWidth > pre.clientWidth,
      };
    });

    expect(measurement).not.toBeNull();
    expect(measurement!.left).toBeGreaterThanOrEqual(0);
    expect(measurement!.right).toBeLessThanOrEqual(measurement!.viewportWidth);
    // Non-vacuity: the long line must actually be contained, not merely fitting.
    expect(measurement!.preOverflows).toBe(true);
    await expectNoDocumentOverflow(page);
  });

  test("design catalogue contains wide token previews locally", async ({ page }) => {
    await gotoHydrated(page, "/design");

    await expect(page.getByRole("heading", { name: "Design", exact: true })).toBeVisible();
    await expectNoDocumentOverflow(page);
  });

  test("explore timeline tooltips stay inside the mobile viewport", async ({ page }) => {
    await page.goto("/explore", { waitUntil: "load" });

    await page.locator('nav[aria-label="Jump to section"] a[href="#colour"]').click();

    const segments = page.locator('#colour a[title*=" around "]');
    await expect(segments.last()).toBeVisible();
    await expectNoDocumentOverflow(page);

    // Both ends of a year: each runs off its own side of the screen.
    for (const segment of [segments.first(), segments.last()]) {
      await segment.focus();
      const tooltip = segment.locator("xpath=..").locator('[aria-hidden="true"] > *');
      const box = await tooltip.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.width).toBeGreaterThanOrEqual(200);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      await expectNoDocumentOverflow(page);
    }
  });

  test("explore filters reflow at the narrowest supported viewport", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      ...(baseURL !== undefined ? { baseURL } : {}),
      hasTouch: true,
      isMobile: true,
      viewport: { width: 320, height: 568 },
    });
    const mobilePage = await context.newPage();

    try {
      await gotoHydrated(mobilePage, "/explore");
      await expect(mobilePage.getByRole("heading", { name: "Shooting settings" })).toBeVisible();
      await expectNoDocumentOverflow(mobilePage);
    } finally {
      await context.close();
    }
  });

  test("an album between two others fits the narrowest supported viewport", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await gotoHydrated(page, "/album/test-simple");

    // Two thumbnails side by side, which is what did not fit.
    await expect(page.getByRole("link", { name: /^(Previous|Next) album/ })).toHaveCount(2);
    await expectNoDocumentOverflow(page);
  });

  for (const route of ["/search", "/slideshow/diagnostics"]) {
    test(`headings on ${route} descend one level at a time`, async ({ page }) => {
      await gotoHydrated(page, route);
      await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
      const levels = await page
        .getByRole("heading")
        .evaluateAll((all) => all.map((heading) => Number(heading.tagName.slice(1))));
      expect(levels.filter((level, index) => level > (levels[index - 1] ?? 0) + 1)).toEqual([]);
    });
  }

  test("the map is inside the page's main landmark", async ({ page }) => {
    await gotoHydrated(page, "/map");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveCount(1);
  });

  test("timeline date cells retain a focus indicator in forced colours", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await gotoHydrated(page, "/timeline");

    const cell = page.locator('button[data-date]:not([aria-disabled="true"])').first();
    await cell.focus();
    await expect(cell).toBeFocused();
    await expect
      .poll(() =>
        cell.evaluate((element) => {
          const style = getComputedStyle(element);
          return `${style.outlineStyle} ${style.outlineWidth}`;
        }),
      )
      .toMatch(/^solid (?!0px)/);
  });

  test("timeline day controls reflow at 200% text size", async ({ page }) => {
    await gotoHydrated(page, "/timeline");
    await doubleRenderedTextSize(page);

    await expect(page.getByRole("button", { name: "Newer" })).toBeInViewport();
    await expectNoDocumentOverflow(page);
  });

  test("album detail disclosures have comfortable touch targets", async ({ page }) => {
    await gotoHydrated(page, "/album/test-simple");

    const photo = page.getByTestId("photoblockel").first();
    const image = photo.getByRole("img");
    const summary = photo.getByLabel("Photo details");
    await expect(summary).toBeVisible();
    const [photoBox, imageBox, summaryBox] = await Promise.all([
      photo.boundingBox(),
      image.boundingBox(),
      summary.boundingBox(),
    ]);
    expect(photoBox).not.toBeNull();
    expect(imageBox).not.toBeNull();
    expect(summaryBox).not.toBeNull();
    expect(summaryBox!.width).toBeGreaterThanOrEqual(44);
    expect(summaryBox!.height).toBeGreaterThanOrEqual(44);
    expect(summaryBox!.y).toBeGreaterThanOrEqual(photoBox!.y);

    const rightEdgeOffset = photoBox!.x + photoBox!.width - (summaryBox!.x + summaryBox!.width);
    expect(rightEdgeOffset).toBeGreaterThanOrEqual(0);
    expect(rightEdgeOffset).toBeLessThanOrEqual(48);
    expect(summaryBox!.y + summaryBox!.height).toBeLessThanOrEqual(imageBox!.y);
    // A phone gives the photograph the whole width; the control keeps the gutter.
    expect(photoBox!.x).toBeCloseTo(0, 0);
    expect(imageBox!.x).toBeCloseTo(0, 0);
    expect(imageBox!.width).toBeCloseTo(photoBox!.width, 0);
    expect(rightEdgeOffset).toBeGreaterThan(0);
  });

  // The shared details rule pulls its control up by a negative margin; a clip
  // that lost the override to bundle order put its control above its own block.
  test("a clip's details control sits in the strip above it, as a photograph's", async ({
    page,
  }) => {
    await gotoHydrated(page, "/album/test-simple");

    const clip = page.getByTestId("videoblockel").first();
    const [blockBox, videoBox, summaryBox] = await Promise.all([
      clip.boundingBox(),
      clip.locator("video").boundingBox(),
      clip.getByLabel("Video details").boundingBox(),
    ]);
    expect(summaryBox!.y).toBeGreaterThanOrEqual(blockBox!.y);
    expect(summaryBox!.y + summaryBox!.height).toBeLessThanOrEqual(videoBox!.y);
  });

  test("album detail disclosures sit beside wide photos", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoHydrated(page, "/album/test-simple");

    const photo = page.getByTestId("photoblockel").first();
    const image = photo.getByRole("img");
    await expect
      .poll(() =>
        image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
      )
      .toBe(true);
    const [imageBox, summaryBox] = await Promise.all([
      image.boundingBox(),
      photo.getByLabel("Photo details").boundingBox(),
    ]);
    expect(imageBox).not.toBeNull();
    expect(summaryBox).not.toBeNull();
    expect(summaryBox!.x).toBeGreaterThanOrEqual(imageBox!.x + imageBox!.width);
    expect(summaryBox!.y).toBeCloseTo(imageBox!.y, 0);

    const summary = photo.getByLabel("Photo details");
    const glyphBox = await summary.locator("span").boundingBox();
    expect(glyphBox).not.toBeNull();
    expect(glyphBox!.y).toBeCloseTo(imageBox!.y, 0);

    await summary.click();
    const disclosure = summary.locator("xpath=..");
    const content = disclosure.locator(":scope > div");
    await expect(content).toBeVisible();
    const scrollLayout = await content.evaluate((element) => {
      return {
        contentClientHeight: element.clientHeight,
        contentOverflowY: getComputedStyle(element).overflowY,
        contentScrollHeight: element.scrollHeight,
        disclosureOverflowY: getComputedStyle(element.parentElement!).overflowY,
      };
    });

    expect(scrollLayout.disclosureOverflowY).not.toMatch(/auto|scroll/);
    expect(scrollLayout.contentOverflowY).toBe("auto");
    expect(scrollLayout.contentScrollHeight).toBeGreaterThan(scrollLayout.contentClientHeight);

    const triggerYBeforeScroll = (await summary.boundingBox())!.y;
    await content.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    expect((await summary.boundingBox())!.y).toBeCloseTo(triggerYBeforeScroll, 0);
  });

  test("guess lobby explains the daily challenge without mobile overflow", async ({ page }) => {
    await gotoHydrated(page, "/guess");

    const description = page.getByText("5 rounds · untimed");
    await expect(description).toBeVisible();
    const descriptionId = await description.getAttribute("id");
    expect(descriptionId).not.toBeNull();
    await expect(page.getByRole("button", { name: /^Daily #\d+$/ })).toHaveAttribute(
      "aria-describedby",
      descriptionId!,
    );
    await expectNoDocumentOverflow(page);
  });

  test("guess lobby aligns option controls and start actions", async ({ page }) => {
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoHydrated(page, "/guess");
      const region = page.getByRole("combobox", { name: "Region" });
      const timer = page.getByRole("radiogroup", { name: "Timer per round" });
      const rounds = page.getByRole("radiogroup", { name: "Number of rounds" });
      const controls = await Promise.all(
        [region, timer, rounds].map((control) => control.boundingBox()),
      );
      for (const box of controls.slice(1)) {
        expect(Math.abs(box!.x - controls[0]!.x)).toBeLessThan(1);
        expect(Math.abs(box!.width - controls[0]!.width)).toBeLessThan(1);
      }
      const daily = await page.getByRole("button", { name: /^Daily #\d+$/ }).boundingBox();
      const play = await page.getByRole("button", { name: /^Play/ }).boundingBox();
      expect(Math.abs(daily!.y - play!.y)).toBeLessThan(1);
      expect(Math.abs(daily!.height - play!.height)).toBeLessThan(1);
      await expectNoDocumentOverflow(page);
    }
  });
});
