import { expect, test } from "@playwright/test";
import { gotoHydrated } from "./hydrated";

test("an album plays interactive pieces among its photographs", async ({ page }) => {
  await gotoHydrated(page, "/album/test-interactive");
  await expect(page.locator("iframe")).toHaveCount(0);

  await page.getByRole("button", { name: "Play Ripples" }).click();
  const canvas = page.frameLocator('iframe[title="Ripples"]').locator("canvas");
  await expect(canvas).toBeVisible();
  // Sealed: the piece is served by this site and still may not read it.
  const origin = await canvas.evaluate(() => window.origin);
  expect(origin).toBe("null");

  await page.getByRole("button", { name: "Stop Ripples" }).click();
  await expect(page.locator("iframe")).toHaveCount(0);
});
