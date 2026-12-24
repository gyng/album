import { expect, type Locator, type Page, test } from "@playwright/test";
import { gotoHydrated, waitForHydration } from "./hydrated";
import { stubExternalMapAssets } from "./map-network";

/**
 * A photo pin the reader can see on the map.
 *
 * An accessible name is no longer enough to pick one out: pins drawn on the GPU
 * have no element of their own, so the map also offers the photos in view as a
 * visually hidden list of buttons carrying exactly the same name. Both are real
 * affordances and both should keep their names — but only one of them is a pin
 * with a marker around it, and these tests are about the pin.
 */
const mapPin = (page: Page, name: RegExp): Locator =>
  page.getByRole("button", { name }).and(page.locator("[data-map-pin]"));

test.describe("World map interactions", () => {
  test.beforeEach(async ({ page }) => {
    await stubExternalMapAssets(page);
    await gotoHydrated(page, "/map");
    await expect(page.locator("canvas").first()).toBeVisible({ timeout: 10_000 });
  });

  for (const [width, height] of [
    [1440, 900],
    [834, 1112],
    [390, 844],
    [844, 390],
  ] as const) {
    test(`aligns map chrome and keeps date controls clear at ${width}x${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await gotoHydrated(page, "/map?from=2020-01-01&to=2025-01-01");
      const navLink = page
        .getByRole("navigation")
        .getByRole("link", { name: "Albums", exact: true });
      const zoom = page.getByRole("button", { name: "Zoom in", exact: true });
      const scale = page.locator(".maplibregl-ctrl-bottom-left .maplibregl-ctrl-scale");
      const legend = page.locator('[data-map-legend="recency"]');
      const panel = page.locator("#map-date-controls");
      const rail = page.locator(".maplibregl-ctrl-top-right");
      await expect(zoom).toBeVisible();
      await expect
        .poll(async () => {
          const n = await navLink.boundingBox(),
            z = await zoom.boundingBox();
          return n && z ? Math.abs(n.y - z.y) : Infinity;
        })
        .toBeLessThan(2);
      await expect
        .poll(async () => {
          const p = await panel.boundingBox(),
            s = await scale.boundingBox();
          return p && s ? Math.abs(p.y - s.y - s.height - 8) : Infinity;
        })
        .toBeLessThanOrEqual(1);
      const n = (await page.getByRole("navigation").boundingBox())!,
        p = (await panel.boundingBox())!,
        s = (await scale.boundingBox())!,
        l = (await legend.boundingBox())!,
        z = (await zoom.boundingBox())!;
      expect(Math.abs(n.x - p.x)).toBeLessThan(2);
      expect(Math.abs(n.x - s.x)).toBeLessThan(2);
      expect(Math.abs(n.x - l.x)).toBeLessThan(2);
      const railBox = (await rail.boundingBox())!;
      expect(Math.abs(p.x + p.width - railBox.x - railBox.width)).toBeLessThan(2);
      expect(z.width).toBeGreaterThanOrEqual(44);
      expect(z.height).toBeGreaterThanOrEqual(44);
      const search = (await page.locator('[role="search"]').boundingBox())!;
      expect(search.x + search.width).toBeLessThan(railBox.x);
      const attribution = (await page.locator(".maplibregl-ctrl-bottom-right").boundingBox())!;
      expect(attribution.y - railBox.y - railBox.height).toBeGreaterThanOrEqual(7);
      await page.getByRole("button", { name: "Clear date filter" }).click();
      await expect
        .poll(async () => {
          const p = await panel.boundingBox(),
            s = await scale.boundingBox();
          return p && s ? Math.abs(p.y - s.y - s.height - 8) : Infinity;
        })
        .toBeLessThanOrEqual(1);
    });
  }

  test("keeps the search field still while the result count changes under it", async ({ page }) => {
    // The count sits beside the field and the Fit/Tour actions hang below the
    // box, precisely so neither can move or resize the field. Typing swings the
    // count between "N photos", "N/M" and "No matches"; an earlier version of
    // this box grew 273→362px and reflowed 2→3 rows on a keystroke, and the
    // first cut of this one slid 8px sideways because a flex item's default
    // `min-width: auto` let the longest count push past its own width.
    const input = page.getByRole("searchbox", { name: "Search photos on the map" });
    const count = page.getByRole("status");
    const field = page.locator('[role="search"]');

    await expect(count).toHaveText(/photos$/);
    const box = await field.boundingBox();
    const countBox = await count.boundingBox();

    const indexResponse = page.waitForResponse((response) =>
      response.url().includes("map-search-index.json"),
    );
    await input.focus();
    await indexResponse;

    await input.fill("test-simple");
    await expect(count).toHaveText(/^\d+\/\d+$/);
    // The actions appear below the box rather than inside it, so the box keeps
    // its height as well as its width.
    await expect(page.getByRole("button", { name: "Fit the map to the results" })).toBeVisible();
    expect(await field.boundingBox()).toEqual(box);
    expect(await count.boundingBox()).toEqual(countBox);

    await input.fill("a phrase that cannot exist in the fixture archive");
    await expect(count).toHaveText("No matches");
    expect(await field.boundingBox()).toEqual(box);
    expect(await count.boundingBox()).toEqual(countBox);
  });

  test("switches the basemap and remembers it", async ({ page }) => {
    // The picker sits in the nav between the search field and the site theme —
    // the two appearance choices together. It opens on matching the theme, and
    // every choice is either ours or the free provider's, so no page view costs
    // a quota. The port applies a change with `setStyle` and re-adds our
    // layers, so the pins survive it.
    const picker = page.getByRole("combobox", { name: "Map style" });
    await expect(picker).toHaveValue("auto");

    const styleRequest = page.waitForRequest((request) =>
      request.url().includes("tiles.openfreemap.org/styles/dark"),
    );
    await picker.selectOption("dark");
    await styleRequest;
    await expect(page.locator('[data-map-status="loaded"]')).toBeVisible();

    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expect(page.getByRole("combobox", { name: "Map style" })).toHaveValue("dark");

    // And back: following the theme is a choice of its own, so a pinned basemap
    // is reversible.
    await page.getByRole("combobox", { name: "Map style" }).selectOption("auto");
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expect(page.getByRole("combobox", { name: "Map style" })).toHaveValue("auto");
  });

  test("on a phone the appearance pickers share the links' row", async ({ page }) => {
    // Pinned beside the theme picker, the basemap picker made the pair wider
    // than a phone's nav row: they wrapped to a band of their own, and with the
    // search field below that the map opened under three rows of chrome. On a
    // narrow viewport the pair joins the end of the scrolling list instead, so
    // the chrome is the links' row and the search field.
    await page.setViewportSize({ width: 390, height: 844 });
    // Scoped to the nav: the map's fullscreen overlay carries a theme picker too.
    const nav = page.getByRole("navigation");
    const links = (await nav.getByRole("link", { name: "Search" }).boundingBox())!;
    const centre = (box: { y: number; height: number }) => box.y + box.height / 2;
    for (const name of ["Map style", "Theme"]) {
      const picker = (await nav.getByRole("combobox", { name }).boundingBox())!;
      expect(Math.abs(centre(picker) - centre(links))).toBeLessThan(4);
    }
    const field = (await page.locator('[role="search"]').boundingBox())!;
    expect(field.y).toBeGreaterThan(links.y + links.height);
    expect(field.y - (links.y + links.height)).toBeLessThan(24);
  });

  // The legend positions itself by hand rather than sitting in a MapLibre
  // control container, so it did not follow when the date panel lifted the
  // scale and attribution: the years it explains ended up behind the histogram.
  test("the date panel clears the recency legend", async ({ page }) => {
    const legend = page.locator("[data-map-legend='recency']");
    const panel = page.locator("#map-date-controls");
    await expect(legend).toBeVisible();

    await page.getByRole("button", { name: "Choose dates" }).first().click();
    await expect(panel).toBeVisible();

    // Polled rather than measured once: the legend eases up to its new place,
    // so a single read catches it mid-flight. What matters is where it settles —
    // wholly above the panel, not merely not-centred on it.
    await expect
      .poll(async () => {
        const legendBox = await legend.boundingBox();
        const panelBox = await panel.boundingBox();
        if (!legendBox || !panelBox) return null;
        return Math.round(legendBox.y + legendBox.height - panelBox.y);
      })
      .toBeLessThanOrEqual(0);
  });

  test("filters mapped photos with the lightweight index", async ({ page }) => {
    const input = page.getByRole("searchbox", { name: "Search photos on the map" });
    expect(
      await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .some(({ name }) => name.includes("map-search-index") || name.includes("search.sqlite")),
      ),
    ).toBe(false);

    const indexResponse = page.waitForResponse((response) =>
      response.url().includes("map-search-index.json"),
    );
    await input.focus();
    await indexResponse;

    await input.fill("test-simple");
    await expect(mapPin(page, /Photo from test-simple/i).first()).toBeVisible();

    await input.fill("a phrase that cannot exist in the fixture archive");
    // Deliberately unscoped: with nothing left to show, neither a pin nor a
    // hidden keyboard entry should be offering a photo.
    await expect(page.getByRole("button", { name: /^Photo from / })).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        performance.getEntriesByType("resource").some(({ name }) => name.includes("search.sqlite")),
      ),
    ).toBe(false);
  });

  test("aligns the map legends and uses the site typeface for search previews", async ({
    page,
  }) => {
    const dateLegend = page.locator('[data-map-legend="recency"]');
    const distanceLegend = page.locator(".maplibregl-ctrl-bottom-left .maplibregl-ctrl-scale");
    const [dateLegendBox, distanceLegendBox] = await Promise.all([
      dateLegend.boundingBox(),
      distanceLegend.boundingBox(),
    ]);

    expect(dateLegendBox).not.toBeNull();
    expect(distanceLegendBox).not.toBeNull();
    expect(dateLegendBox!.x).toBeCloseTo(distanceLegendBox!.x, 0);

    const input = page.getByRole("searchbox", { name: "Search photos on the map" });
    const indexResponse = page.waitForResponse((response) =>
      response.url().includes("map-search-index.json"),
    );
    await input.focus();
    await indexResponse;
    await input.fill("test-simple");

    // The map's own chrome is held to the same typeface: MapLibre ships a
    // Helvetica stack, and the scale, attribution and recency legend were the
    // only text not in the site's themeable face.
    const bodyFont = await page
      .locator("body")
      .evaluate((body) => getComputedStyle(body).fontFamily);
    for (const chrome of [
      '[data-map-legend="recency"]',
      ".maplibregl-ctrl-scale",
      ".maplibregl-ctrl-attrib-inner",
    ]) {
      expect(
        await page
          .locator(chrome)
          .first()
          .evaluate((el) => getComputedStyle(el).fontFamily),
      ).toBe(bodyFont);
    }

    const previewLabel = mapPin(page, /Photo from test-simple/i)
      .first()
      .locator("..")
      .locator('span[aria-hidden="true"]');
    await expect(previewLabel).toBeVisible();
    const typefaces = await previewLabel.evaluate((label) => ({
      body: getComputedStyle(document.body).fontFamily,
      preview: getComputedStyle(label).fontFamily,
    }));

    expect(typefaces.preview).toBe(typefaces.body);
  });
});

test("bottom map chrome shares a theme-aware surface", async ({ page }) => {
  // Three visits to the map, each drawing it from nothing.
  test.setTimeout(45_000);
  await stubExternalMapAssets(page);
  const surfaces = new Set<string>();
  for (const theme of ["light", "dark", "solarized-dark"]) {
    await gotoHydrated(page, `/map?theme=${theme}&from=2020-01-01&to=2025-01-01`);
    const legend = page.locator('[data-map-legend="recency"]');
    await expect(legend).toBeVisible();
    const appearance = (selector: string) =>
      page.locator(selector).evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          surface: style.backgroundColor,
          ink: style.color,
          radius: style.borderRadius,
          typeSize: style.fontSize,
        };
      });
    const key = await appearance('[data-map-legend="recency"]');
    surfaces.add(key.surface);
    for (const selector of ["#map-date-controls", ".maplibregl-ctrl-attrib"]) {
      expect(await appearance(selector)).toEqual(key);
    }
    const ruler = await appearance(".maplibregl-ctrl-bottom-left .maplibregl-ctrl-scale");
    // A calibrated distance bar keeps its ruler shape, but shares the surface
    // and typography of the other bottom overlays.
    expect(ruler.surface).toBe(key.surface);
    expect(ruler.ink).toBe(key.ink);
    expect(ruler.typeSize).toBe(key.typeSize);
  }
  expect(surfaces.size).toBe(3);
});

test.describe("Map chrome inside the photo details panel", () => {
  // The attribution's (i) is a <summary>, and the details panel the mini-map
  // sits inside styles `summary` by descent for its own disclosures. That
  // reached into the map: a 44px tap target on a button pinned to the top of a
  // 24px bar put the (i) 10px below the bar's centre. Measured in a browser
  // because a cascade is the thing under test.
  test("centres the attribution button in its bar", async ({ page }) => {
    await stubExternalMapAssets(page);
    await gotoHydrated(page, "/album/test-simple");

    await page.locator('summary[aria-label="Photo details"]').first().click();
    const button = page.locator(".maplibregl-ctrl-attrib-button").first();
    await expect(button).toBeVisible();

    const geometry = await button.evaluate((element) => {
      const bar = element.closest(".maplibregl-ctrl-attrib")!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return {
        offset: box.top + box.height / 2 - (bar.top + bar.height / 2),
        height: box.height,
        barHeight: bar.height,
      };
    });

    expect(geometry.height).toBe(geometry.barHeight);
    expect(geometry.offset).toBe(0);
  });

  // The bar's state is `open` (the browser's) and `maplibregl-compact-show`
  // (the control's CSS). Collapsing it by the attribute alone left the credit
  // hidden inside a bar still padded to hold it, and inverted the control:
  // MapLibre toggles the class while the browser toggles the attribute under
  // it, so the first tap shrank the empty stub and only the second opened it.
  test("opens the credit on the first tap and closes it on the next", async ({ page }) => {
    await stubExternalMapAssets(page);
    await gotoHydrated(page, "/album/test-simple");

    await page.locator('summary[aria-label="Photo details"]').first().click();
    const bar = page.locator(".maplibregl-ctrl-attrib").first();
    const button = bar.locator(".maplibregl-ctrl-attrib-button");
    const credit = bar.locator(".maplibregl-ctrl-attrib-inner");
    await expect(button).toBeVisible();

    // Collapsed is the button and nothing else — no room held for credit that
    // is not being shown.
    await expect(credit).toBeHidden();
    const collapsed = await bar.boundingBox();
    expect(collapsed!.width).toBe((await button.boundingBox())!.width);

    await button.click();
    await expect(credit).toBeVisible();
    expect((await bar.boundingBox())!.width).toBeGreaterThan(collapsed!.width);

    await button.click();
    await expect(credit).toBeHidden();
    expect((await bar.boundingBox())!.width).toBe(collapsed!.width);
  });
});
