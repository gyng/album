import { expect, test } from "@playwright/test";
import { gotoHydrated } from "./hydrated";

test("the sun button lights the map, says when for, and gives the last basemap back", async ({
  page,
}) => {
  // A shader that does not compile says so on the console and nowhere else.
  const complaints: string[] = [];
  page.on("console", (message) => {
    if (/shader|WebGL|GL_INVALID/i.test(message.text())) complaints.push(message.text());
  });
  const styles: string[] = [];
  page.on("request", (request) => {
    if (/\/map-styles\/[\w-]+\.json/.test(request.url())) styles.push(request.url());
  });
  // Nothing here needs a tile, and the suite does not depend on the hosts.
  await page.route(/openfreemap\.org|elevation-tiles-prod/, (route) => route.abort());

  await gotoHydrated(page, "/map?lat=35.68&lon=139.77&zoom=15");
  const sun = page.getByRole("button", { name: "Sun and shadow" });
  await sun.click();
  await expect(sun).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => styles.some((url) => url.endsWith("/sun.json"))).toBe(true);

  await page.getByLabel("Date").fill("2026-06-21");
  await page.getByLabel("Time of day").fill("720");
  await expect(page.getByLabel("Time of day")).toHaveAttribute(
    "aria-valuetext",
    /^12:00, Sun 7\d° up/,
  );
  await expect(page.getByRole("list", { name: "In the sky" })).toContainText("Moon");

  await sun.click();
  await expect(sun).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Time of day")).toHaveCount(0);
  expect(complaints).toEqual([]);
});
