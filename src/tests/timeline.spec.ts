import { test, expect } from "@playwright/test";
import { gotoHydrated } from "./hydrated";

test.describe("Timeline", () => {
  let pageErrors: string[] = [];

  test.beforeEach(({ page }) => {
    pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
  });

  test.afterEach(() => {
    expect(pageErrors).toEqual([]);
  });

  test("heatmap preview and day selection work", async ({ page }) => {
    await gotoHydrated(page, "/timeline");
    await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();

    // Click a populated cell
    const populatedCells = page.locator('button[aria-disabled="false"]');
    await expect(populatedCells.first()).toBeVisible();

    const firstCell = populatedCells.first();
    await firstCell.hover();

    // Preview appears on hover
    const previewLink = page.locator('a[aria-label^="View "][aria-label$=" preview"]').first();
    await expect(previewLink).toBeVisible();
    await expect(previewLink.locator("img")).toBeVisible();

    // Clicking selects the day
    await firstCell.click();
    const selectedSection = page.locator('section[aria-label^="Photos from "]');
    await expect(selectedSection).toBeVisible();
    await expect(selectedSection.locator('a[href*="/album/"]').first()).toBeVisible();
  });

  test("weeks start on Sunday and dates stay aligned down each column", async ({ page }) => {
    await gotoHydrated(page, "/timeline");
    const firstWeek = page.locator('button[data-date$="-01-01"]').first();
    await expect(firstWeek).toBeVisible();
    const result = await firstWeek.evaluate((first) => {
      const days = Array.from(
        first.parentElement!.querySelectorAll<HTMLButtonElement>("button[data-date]"),
      );
      const rows = new Map<number, number>();
      let columns = 0;
      let lastX = -Infinity;
      for (const cell of days) {
        const weekday = new Date(cell.dataset.date + "T00:00:00Z").getUTCDay();
        const { x, y } = cell.getBoundingClientRect();
        if (weekday === 0 || columns === 0) {
          if (x <= lastX) return false;
          columns++;
          lastX = x;
        }
        if (Math.abs(x - lastX) > 1) return false;
        if (Math.abs((rows.get(weekday) ?? y) - y) > 1) return false;
        rows.set(weekday, y);
      }
      return rows.size === 7 && columns >= 53;
    });
    expect(result).toBe(true);
  });

  test("older years fill in empty dates without moving the photos", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 400 });
    await gotoHydrated(page, "/timeline");
    const year = page.locator('section[aria-label$=" timeline"]').last();
    const photo = year.locator('button[data-date][aria-disabled="false"]').first();
    const position = () =>
      photo.evaluate((cell: HTMLButtonElement) => [cell.offsetLeft, cell.offsetTop]);
    const empty = year.locator('button[data-date][aria-disabled="true"]').first();
    await expect(empty).toHaveCount(0);
    const before = await position();
    await year.scrollIntoViewIfNeeded();
    await expect(empty).toBeVisible();
    expect(await position()).toEqual(before);
    await empty.hover();
    await expect(page.locator('[class*="popupDetails"]')).toBeVisible();
  });

  test("mobile layout works", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHydrated(page, "/timeline");

    await expect(page.locator('section[aria-label^="Photos from "]')).toBeVisible();
    await page.getByRole("button", { name: /random/i }).click();
    await expect(page.locator('a[href*="/album/"]').first()).toBeVisible();
  });
});
