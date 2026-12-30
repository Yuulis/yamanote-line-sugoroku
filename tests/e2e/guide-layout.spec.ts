import type { Locator, Page } from "@playwright/test";
import { serializeGame } from "../../src/features/game/engine";
import { itemScenario } from "./fixtures/itemScenarios";
import type { RailwayBundle } from "./fixtures/bundle";
import { expect, test } from "./fixtures";
import { gamePanel, openGameMenu, openTitle, titleScreen, writeSaveText } from "./support/app";

const WIDE = [
  { width: 820, height: 1180, nav: "above" },
  { width: 1180, height: 820, nav: "beside" },
  { width: 1280, height: 800, nav: "beside" },
  { width: 1440, height: 900, nav: "beside" },
] as const;
const SMALL = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
  { width: 844, height: 390 },
] as const;
/** The longest comfortable line, in characters of the text's own size. */
const MAX_LINE_EM = 42;
const TOLERANCE_PX = 1;

test.use({ dataset: "fixture" });

interface Box { x: number; y: number; width: number; height: number }

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`no box for ${locator.toString()}`);
  return box;
}

async function openTitleRules(page: Page): Promise<Locator> {
  await openTitle(page);
  await titleScreen(page).getByRole("button", { name: "遊び方", exact: true }).click();
  return page.locator(".title-screen__card");
}

async function openGameRules(page: Page, bundle: RailwayBundle): Promise<Locator> {
  await page.goto("/");
  await writeSaveText(page, serializeGame(itemScenario("double", bundle.network)));
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
  await expect(gamePanel(page)).toBeVisible();
  await openGameMenu(page);
  await gamePanel(page).getByRole("button", { name: "遊び方", exact: true }).click();
  return page.getByRole("dialog", { name: "遊び方" });
}

function currentEntry(panel: Locator): Locator {
  return panel.getByRole("navigation", { name: "ルールの目次" }).locator('[aria-current="true"]');
}

/** Reads the guide as laid out: line length in em, item columns, and what leaves the panel or the page. */
function guideLayout(panel: Locator) {
  return panel.evaluate((element) => {
    const paragraphs = [...element.querySelectorAll<HTMLElement>(".rules-guide__section p")];
    const items = [...element.querySelectorAll<HTMLElement>(".rules-guide__items")][0]!;
    const body = element.querySelector<HTMLElement>(".rules-guide")!.parentElement!;
    return {
      longestLineEm: Math.max(...paragraphs.map((p) => p.getBoundingClientRect().width / Number.parseFloat(getComputedStyle(p).fontSize))),
      itemColumns: new Set([...items.children].map((item) => Math.round(item.getBoundingClientRect().left))).size,
      bodyOverflowX: body.scrollWidth - body.clientWidth,
      pageOverflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

/** `last`: the title also explains playing together, a game alone does not. */
async function expectWideGuide(panel: Locator, nav: "above" | "beside", back: string, last: string): Promise<void> {
  const layout = await guideLayout(panel);
  expect(layout.longestLineEm).toBeLessThanOrEqual(MAX_LINE_EM + 0.1);
  expect(layout).toMatchObject({ itemColumns: 2, bodyOverflowX: 0, pageOverflowX: 0 });

  const navigation = panel.getByRole("navigation", { name: "ルールの目次" });
  const [navBox, sectionBox] = [await boxOf(navigation), await boxOf(panel.locator(".rules-guide__section").first())];
  if (nav === "beside") expect(navBox.x + navBox.width).toBeLessThanOrEqual(sectionBox.x);
  else expect(navBox.y + navBox.height).toBeLessThanOrEqual(sectionBox.y);
  await expect(currentEntry(panel)).toHaveText("ゲームの流れ");

  // Every entry shows its section; the bar and the list stay where they are.
  const backButton = panel.getByRole("button", { name: back, exact: true });
  const backBox = await boxOf(backButton);
  for (const name of ["アイテム", last, "抽選のルール"]) {
    await navigation.getByRole("button", { name, exact: true }).click();
    const heading = panel.getByRole("heading", { level: 2, name, exact: true });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(currentEntry(panel)).toHaveText(name);
    expect(await boxOf(backButton)).toEqual(backBox);
    const [entries, headingBox] = [await boxOf(navigation), await boxOf(heading)];
    expect(Math.abs(entries.y - navBox.y)).toBeLessThanOrEqual(TOLERANCE_PX);
    if (nav === "above") expect(headingBox.y).toBeGreaterThanOrEqual(entries.y + entries.height);
  }

  // Scrolling moves the mark as well.
  const body = panel.locator(".rules-guide").locator("..");
  await body.evaluate((element) => { element.scrollTop = 0; });
  await expect(currentEntry(panel)).toHaveText("ゲームの流れ");
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(currentEntry(panel)).toHaveText(last);
}

for (const { nav, ...viewport } of WIDE) {
  test(`guide has one wide layout on the title and in the game at ${viewport.width}x${viewport.height}`, { tag: "@layout" }, async ({ page, railwayBundle }) => {
    await page.setViewportSize(viewport);
    const title = await openTitleRules(page);
    const titleBox = await boxOf(title);
    expect(titleBox.width).toBeGreaterThanOrEqual(Math.min(1040, viewport.width - 64));
    await expectWideGuide(title, nav, "タイトルへ戻る", "みんなで遊ぶ");

    const dialog = await openGameRules(page, railwayBundle);
    await expectWideGuide(dialog, nav, "ゲームに戻る", "セーブ");
    const dialogBox = await boxOf(dialog);
    for (const side of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(dialogBox[side] - titleBox[side]), side).toBeLessThanOrEqual(TOLERANCE_PX);
    }
  });

  test(`credits use the wide panel at ${viewport.width}x${viewport.height}`, { tag: "@layout" }, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openTitle(page);
    await titleScreen(page).getByRole("button", { name: "クレジット", exact: true }).click();
    const card = page.locator(".title-screen__card");

    expect((await boxOf(card)).width).toBeGreaterThanOrEqual(Math.min(1040, viewport.width - 64));
    const sources = await boxOf(card.getByRole("region", { name: "出典・ライセンス" }));
    const contact = await boxOf(card.getByRole("region", { name: "ソースコード・お問い合わせ" }));
    expect(contact.x).toBeGreaterThanOrEqual(sources.x + sources.width);
    await expect(card.getByRole("button", { name: "タイトルへ戻る" })).toBeInViewport({ ratio: 1 });
    await expect(card.getByText(/^アプリ v/)).toBeInViewport({ ratio: 1 });
    const consent = card.getByRole("checkbox", { name: "アクセス解析を許可する" });
    const checked = await consent.isChecked();
    await consent.click();
    await expect(consent).toBeChecked({ checked: !checked });
  });
}

for (const viewport of SMALL) {
  test(`small screens keep the narrow guide at ${viewport.width}x${viewport.height}`, { tag: "@layout" }, async ({ page, railwayBundle }) => {
    await page.setViewportSize(viewport);
    const title = await openTitleRules(page);
    const titleBox = await boxOf(title);
    expect(titleBox.width).toBeLessThanOrEqual(520);
    expect((await guideLayout(title)).itemColumns).toBe(1);
    await expect(title.locator(".rules-guide__group-heading").first()).toBeHidden();
    // The way back stays under the text, and moving to a section scrolls the text alone.
    const back = title.getByRole("button", { name: "タイトルへ戻る" });
    const body = await boxOf(title.locator(".title-screen__rules-body"));
    expect((await boxOf(back)).y).toBeGreaterThanOrEqual(body.y + body.height);
    await title.locator(".rules-guide__section").nth(2).evaluate((section) => section.scrollIntoView({ block: "start" }));
    expect(await boxOf(title)).toEqual(titleBox);
    await expect(back).toBeInViewport({ ratio: 1 });

    const dialog = await openGameRules(page, railwayBundle);
    const close = dialog.getByRole("button", { name: "閉じる", exact: true });
    const closeBox = await boxOf(close);
    await expect(dialog.getByText("閉じると、ゲームの続きに戻ります。")).toBeVisible();
    await dialog.locator(".rules-guide__section").nth(2).evaluate((section) => section.scrollIntoView({ block: "start" }));
    expect(await boxOf(close)).toEqual(closeBox);
    await expect(close).toBeInViewport({ ratio: 1 });
  });
}
