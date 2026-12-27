import { expect, test } from "./fixtures";
import { openTitle, titleScreen } from "./support/app";

/** Git-ignored; for looking at the result. */
const SCREENSHOT_DIRECTORY = ".claude/logs/screenshots/release-notes";
const VIEWPORTS = [
  { width: 320, height: 568 }, { width: 390, height: 844 }, { width: 568, height: 320 }, { width: 768, height: 1024 }, { width: 1280, height: 800 },
] as const;

test.use({ dataset: "fixture" });

for (const viewport of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;
  test(`the release notes can be opened and read at ${label}`, { tag: "@layout" }, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openTitle(page);
    await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/title-${label}.png` });
    // Short landscape has no height for the version line, so the way there is through the credits.
    const version = titleScreen(page).getByRole("button", { name: /^v[\d.]+ 更新情報$/ });
    if (viewport.height <= 500) {
      await expect(version).toBeHidden();
      await titleScreen(page).getByRole("button", { name: "クレジット", exact: true }).click();
      await page.locator(".title-screen__credits-releases").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/credits-${label}.png` });
      await page.locator(".title-screen__credits-screen").getByRole("button", { name: "更新情報", exact: true }).click();
    } else {
      await version.click();
    }

    const card = page.locator(".title-screen__card");
    await expect(card.getByRole("heading", { name: "更新情報", level: 1 })).toBeFocused();
    await expect(card.getByRole("button", { name: "タイトルへ戻る" })).toBeInViewport({ ratio: 1 });
    const overflow = await card.evaluate((element) => Math.max(...[element, ...element.querySelectorAll(".releases-screen__body, .releases-screen__release")]
      .map((node) => node.scrollWidth - node.clientWidth)));
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SCREENSHOT_DIRECTORY}/releases-${label}.png` });

    const all = card.getByRole("link", { name: "これより前の更新も見る（GitHub Releases）" });
    await all.scrollIntoViewIfNeeded();
    await expect(all).toBeInViewport({ ratio: 0.95 });
    await expect(all).toHaveAttribute("href", "https://github.com/Yuulis/yamanote-line-sugoroku/releases");
    await card.getByRole("button", { name: "タイトルへ戻る" }).click();
    await expect(titleScreen(page).getByRole("button", { name: "はじめから", exact: true })).toBeVisible();
  });
}
