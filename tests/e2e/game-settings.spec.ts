import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  closeGameMenu,
  followSwitch,
  gamePanel,
  openGameMenu,
  openTitle,
  readMap,
  requestNewGame,
  rollOnce,
  settingOption,
  startNewGame,
} from "./support/app";
import { seedGameSettings } from "./support/settings";

test.use({ dataset: "fixture", reducedMotion: "no-preference" });

const FOLLOW_RESUME_VIEWPORT = { width: 1280, height: 800 } as const;
const REMOTE_CAMERA_CENTER: [number, number] = [-120, 30];
const REMOTE_CAMERA_ZOOM = 12;
const CAMERA_CENTER_TOLERANCE = 0.00001;
const MAP_PAN_START_X_RATIO = 0.6;
const MAP_PAN_START_Y_RATIO = 0.45;
const MAP_PAN_DISTANCE_PX = 72;

async function cameraCenter(page: Page): Promise<[number, number]> {
  return page.evaluate(() => {
    const map = (window as Window & {
      __sugorokuE2E?: { map?: { getCenter(): { lng: number; lat: number } } | null };
    }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must be available to inspect its camera");
    const center = map.getCenter();
    return [center.lng, center.lat];
  });
}

async function expectCameraAt(page: Page, target: [number, number]): Promise<void> {
  await expect.poll(async () => {
    const center = await cameraCenter(page);
    return Math.max(Math.abs(center[0] - target[0]), Math.abs(center[1] - target[1]));
  }).toBeLessThan(CAMERA_CENTER_TOLERANCE);
}

test("persists menu speed and follow through reload without the seed overwriting UI changes", async ({ page }) => {
  await seedGameSettings(page, { speedId: "normal", follow: true, presentationLevel: "important" });
  await openTitle(page);
  await startNewGame(page);
  const panel = gamePanel(page);
  await panel.getByRole("button", { name: "メニュー", exact: true }).click();
  await settingOption(page, "駒の速さ", "はやい").check();
  await followSwitch(page).click();
  await expect(settingOption(page, "駒の速さ", "はやい")).toBeChecked();
  await expect(followSwitch(page)).not.toBeChecked();
  const expected = { version: 1, speedId: "fast", follow: false, presentationLevel: "important" };
  const readPayload = (): Promise<unknown> => page.evaluate(() =>
    JSON.parse(localStorage.getItem("yamanote-line-sugoroku:settings:v1")!));
  await expect.poll(readPayload).toEqual(expected);

  await page.reload();
  await page.getByRole("button", { name: /^つづきから/ }).click();
  await panel.getByRole("button", { name: "メニュー", exact: true }).click();
  await expect(settingOption(page, "駒の速さ", "はやい")).toBeChecked();
  await expect(followSwitch(page)).not.toBeChecked();
  await expect.poll(readPayload).toEqual(expected);
});

test("現在地 recentres turn zero and resumes persisted following after a pan", async ({ page }) => {
  await page.setViewportSize(FOLLOW_RESUME_VIEWPORT);
  await seedGameSettings(page, { speedId: "normal", follow: false, presentationLevel: "important" });
  await openTitle(page);
  await startNewGame(page);
  await expect.poll(async () => (await readMap(page))?.marker).not.toBeNull();
  const snapshot = await readMap(page);
  if (!snapshot?.marker) throw new Error("Turn zero must expose its displayed marker");

  await page.evaluate(({ center, zoom }) => {
    const map = (window as Window & {
      __sugorokuE2E?: { map?: { jumpTo(options: { center: [number, number]; zoom: number }): void } | null };
    }).__sugorokuE2E?.map;
    if (!map) throw new Error("The map must be available before recentering");
    map.jumpTo({ center, zoom });
  }, { center: REMOTE_CAMERA_CENTER, zoom: REMOTE_CAMERA_ZOOM });
  await page.getByRole("button", { name: "現在地", exact: true }).click();
  await expectCameraAt(page, snapshot.marker);

  const expectedSettings = {
    version: 1,
    speedId: "normal",
    follow: true,
    presentationLevel: "important",
  };
  const readSettings = (): Promise<unknown> => page.evaluate(() =>
    JSON.parse(localStorage.getItem("yamanote-line-sugoroku:settings:v1")!));
  await openGameMenu(page);
  await expect(followSwitch(page)).toBeChecked();
  await expect.poll(readSettings).toEqual(expectedSettings);
  await closeGameMenu(page);

  await page.reload();
  await page.getByRole("button", { name: /^つづきから/ }).click();
  await expect(gamePanel(page)).toBeVisible();
  await openGameMenu(page);
  await expect(followSwitch(page)).toBeChecked();
  await expect.poll(readSettings).toEqual(expectedSettings);
  await closeGameMenu(page);

  const mapBox = await page.locator(".map-container").boundingBox();
  if (!mapBox) throw new Error("The map must be visible for the user pan");
  const dragStart = {
    x: mapBox.x + mapBox.width * MAP_PAN_START_X_RATIO,
    y: mapBox.y + mapBox.height * MAP_PAN_START_Y_RATIO,
  };
  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down();
  await page.mouse.move(dragStart.x + MAP_PAN_DISTANCE_PX, dragStart.y);
  await page.mouse.up();
  await openGameMenu(page);
  await expect(followSwitch(page)).not.toBeChecked();
  await closeGameMenu(page);

  await page.getByRole("button", { name: "現在地", exact: true }).click();
  await expectCameraAt(page, snapshot.marker);
  await openGameMenu(page);
  await expect(followSwitch(page)).toBeChecked();
  await closeGameMenu(page);

  await page.getByRole("button", { name: "現在地", exact: true }).click();
  await expectCameraAt(page, snapshot.marker);
  await openGameMenu(page);
  await expect(followSwitch(page)).toBeChecked();
  await expect.poll(readSettings).toEqual(expectedSettings);
});


test("very-fast menu speed survives reload with the existing settings payload", async ({ page }) => {
  await openTitle(page);
  await startNewGame(page);
  const panel = gamePanel(page);
  await panel.getByRole("button", { name: "メニュー", exact: true }).click();
  const speed = settingOption(page, "駒の速さ", "とても速い");
  await expect(speed).not.toBeChecked();
  await speed.check();
  const payload = { version: 1, speedId: "very-fast", follow: true, presentationLevel: "all" };
  const readPayload = (): Promise<unknown> => page.evaluate(() =>
    JSON.parse(localStorage.getItem("yamanote-line-sugoroku:settings:v1")!));
  await expect.poll(readPayload).toEqual(payload);
  await page.reload();
  await page.getByRole("button", { name: /^つづきから/ }).click();
  await panel.getByRole("button", { name: "メニュー", exact: true }).click();
  await expect(speed).toBeChecked();
  await expect.poll(readPayload).toEqual(payload);
});

for (const width of [1280, 390]) {
  test(`presentation survives reload and new game with one-line menu labels at ${width}px`, { tag: "@layout" }, async ({ page }, testInfo) => {
    // Takes up to 30 s on a slow CI runner.
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 800 });
    await openTitle(page);
    await startNewGame(page);
    const panel = gamePanel(page);
    const menu = panel.getByRole("button", { name: "メニュー", exact: true });
    const openSettings = async (): Promise<void> => {
      if (width === 390) await openGameMenu(page);
      else await menu.click();
    };
    await openSettings();
    await expect(settingOption(page, "演出", "すべて")).toBeChecked();
    for (const label of ["なし", "重要なときだけ"]) {
      await settingOption(page, "演出", label).check();
      await expect(settingOption(page, "演出", "すべて")).not.toBeChecked();
    }
    await settingOption(page, "駒の速さ", "とても速い").check();
    const optionLabels = await panel.locator(".segmented__option span").all();
    expect(optionLabels).toHaveLength(7);
    for (const optionLabel of optionLabels) {
      expect(await optionLabel.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return { lines: new Set([...range.getClientRects()].map((rect) => rect.top)).size, fits: element.scrollWidth <= element.clientWidth };
      })).toEqual({ lines: 1, fits: true });
    }
    await page.screenshot({ path: `.claude/logs/screenshots/tempo-s8/menu-${width}-${testInfo.project.name}.png` });
    const payload = { version: 1, speedId: "very-fast", follow: true, presentationLevel: "important" };
    const readPayload = (): Promise<unknown> => page.evaluate(() =>
      JSON.parse(localStorage.getItem("yamanote-line-sugoroku:settings:v1")!));
    await expect.poll(readPayload).toEqual(payload);
    await page.reload();
    await page.getByRole("button", { name: /^つづきから/ }).click();
    await openSettings();
    await expect(settingOption(page, "演出", "重要なときだけ")).toBeChecked();
    await menu.click();
    await rollOnce(page);
    await openSettings();
    await requestNewGame(page);
    await page.getByRole("alertdialog").getByRole("button", { name: "新しく始める", exact: true }).click();
    await openSettings();
    await expect(settingOption(page, "演出", "重要なときだけ")).toBeChecked();
    await expect.poll(readPayload).toEqual(payload);
  });
}

test("OS reduction disables presentation without changing the stored choice", async ({ page }) => {
  await seedGameSettings(page, { speedId: "normal", follow: true, presentationLevel: "important" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openTitle(page);
  await startNewGame(page);
  await gamePanel(page).getByRole("button", { name: "メニュー", exact: true }).click();
  const control = settingOption(page, "演出", "重要なときだけ");
  await expect(control).toBeDisabled();
  await expect(control).toBeChecked();
  await expect(gamePanel(page).getByText("アニメーションを省略しています。")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("yamanote-line-sugoroku:settings:v1")!).presentationLevel)).toBe("important");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(control).toBeEnabled();
  await expect(control).toBeChecked();
});
