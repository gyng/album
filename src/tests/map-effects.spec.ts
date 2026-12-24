import { expect, type Page, test } from "@playwright/test";
import { gotoHydrated } from "./hydrated";

/** Opens the map on a basemap that moves, and collects what its shaders complain of. */
const openOn = async (page: Page, basemap: string): Promise<string[]> => {
  const complaints: string[] = [];
  page.on("console", (message) => {
    if (/shader|WebGL|GL_INVALID|finish/i.test(message.text()) && message.type() === "error") {
      complaints.push(message.text());
    }
  });
  await page.addInitScript((name) => localStorage.setItem("mapStyle", name), basemap);
  await page.route(/openfreemap\.org|elevation-tiles-prod/, (route) => route.abort());
  await gotoHydrated(page, "/map?lat=35.68&lon=139.77&zoom=14");

  return complaints;
};

for (const basemap of ["neon", "crt", "watercolour", "woodblock"]) {
  test(`${basemap} moves on a layer of its own, which goes when the basemap does`, async ({
    page,
  }) => {
    const complaints = await openOn(page, basemap);
    const light = page.locator("canvas[data-map-motion]");
    await expect(light).toHaveCount(1);

    // The sun button is the shortest way onto a basemap with no such layer.
    await page.getByRole("button", { name: "Sun and shadow" }).click();
    await expect(light).toHaveCount(0);
    expect(complaints).toEqual([]);
  });
}

test("a reader who asks for less motion gets the basemap without it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const complaints = await openOn(page, "neon");
  const light = page.locator("canvas[data-map-motion]");

  await expect(light).toHaveCount(1);
  await expect(light).toHaveCSS("opacity", "0");
  expect(complaints).toEqual([]);
});
