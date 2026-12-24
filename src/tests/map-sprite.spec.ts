import { expect, test } from "@playwright/test";
import { gotoHydrated } from "./hydrated";
import { expectMapLoaded } from "./map-loaded";

test.use({ deviceScaleFactor: 2, serviceWorkers: "block" });
for (const [sheet, icon] of [
  ["gallery", "circle"],
  ["patterns", "grain"],
] as const)
  test(`retina maps load the ${sheet} sprite index and image`, async ({ page }) => {
    await page.route(
      (url) => /^\/map-styles\/[^/]+\.json$/.test(url.pathname),
      (route) => {
        const origin = new URL(route.request().url()).origin;
        return route.fulfill({
          json: {
            version: 8,
            sprite: `${origin}/map-styles/${sheet}/sprite`,
            sources: {
              fixture: {
                type: "geojson",
                data: {
                  type: "FeatureCollection",
                  features: [
                    {
                      type: "Feature",
                      properties: {},
                      geometry: { type: "Point", coordinates: [0, 0] },
                    },
                  ],
                },
              },
            },
            layers: [
              { id: "background", type: "background", paint: { "background-color": "#eeeeee" } },
              {
                id: "symbols",
                type: "symbol",
                source: "fixture",
                layout: { "icon-image": icon },
              },
            ],
          },
        });
      },
    );
    const index = page.waitForResponse((response) =>
      response.url().endsWith(`/map-styles/${sheet}/sprite@2x.json`),
    );
    const image = page.waitForResponse((response) =>
      response.url().endsWith(`/map-styles/${sheet}/sprite@2x.png`),
    );
    await gotoHydrated(page, "/map");
    expect((await index).status()).toBe(200);
    expect((await image).status()).toBe(200);
    await expectMapLoaded(page);
  });
