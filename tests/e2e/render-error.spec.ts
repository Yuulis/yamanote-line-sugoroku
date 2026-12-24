import { expect, test } from "./fixtures";
import { gamePanel, openTitle, readSave, rollOnce, startNewGame, titleScreen } from "./support/app";

test.use({ dataset: "fixture" });

test("a render error mid-game shows the recovery screen, and reloading resumes the save @layout", async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  await rollOnce(page);
  const saved = await readSave(page);
  await page.reload();

  const resume = titleScreen(page).getByRole("button", { name: /つづきから/ });
  await expect(resume).toBeVisible();
  // Any browser API the app reads while rendering will do. Same task as the click: the title may re-render on its own.
  await resume.evaluate((button: HTMLElement) => {
    window.matchMedia = () => { throw new Error("e2e render failure"); };
    button.click();
  });

  const screen = page.getByRole("main", { name: "画面を表示できませんでした" });
  await expect(screen).toBeVisible();
  await expect(screen).toContainText("セーブは残っています");
  const reload = screen.getByRole("button", { name: "再読み込み" });
  await expect(reload).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await reload.click();
  await titleScreen(page).getByRole("button", { name: /つづきから/ }).click();
  await expect(gamePanel(page)).toBeVisible();
  expect(await readSave(page)).toEqual(saved);
});
