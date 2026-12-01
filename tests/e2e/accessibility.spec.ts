import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";
import { PRODUCT_ANNOUNCEMENT_GAME_SEED, PRODUCT_HUB_GAME_SEED } from "./fixtures/seeds";
import { itemScenario } from "./fixtures/itemScenarios";
import { playItemTurn, serializeGame } from "../../src/features/game/engine";
import { ANIMATION_SPEEDS, DEFAULT_ANIMATION_SPEED, DEFAULT_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { buildGeometryIndex, buildMovePlan } from "../../src/features/game/animation/movePath";
import { hopDurationMs, MAX_MOVE_DURATION_MS } from "../../src/features/game/animation/timeline";
import { createGame, playTurn } from "./fixtures/productGame";
import { NARROW_LANDSCAPE_PANEL_GUTTER_PX, NARROW_LANDSCAPE_RIGHT_CLEARANCE_PX } from "../../src/features/map/mapConfig";
import {
  closeGameMenu,
  diceButton,
  diceMoment,
  freezeClock,
  gamePanel,
  openGameMenu,
  openGameLog,
  openTitle,
  panelStat,
  readMap,
  readSave,
  readSaveText,
  rollOnce,
  stampsExpected,
  titleScreen,
  writeSaveText,
  useInventoryItem,
} from "./support/app";
import { advanceLotteryFlip, advanceLotterySettle, advanceArrival, advanceMovement, advancePickup, advanceStamps, advanceTumble } from "./support/turnMoments";

/** Per-hop duration of the default animation speed. */
const STEP_MS =
  ANIMATION_SPEEDS.find((speed) => speed.id === DEFAULT_ANIMATION_SPEED)?.stepMs ?? 0;

test.use({ dataset: "real", gameSeed: PRODUCT_HUB_GAME_SEED });

test.describe("game keyboard shortcuts", () => {
  test.use({ reducedMotion: "no-preference" });

  for (const [rollKey, skipKey, focus] of [
    ["Space", "s", "heading"], ["Enter", "Escape", "body"],
  ] as const) {
    test(`${rollKey} rolls from ${focus} and ${skipKey} skips only the presentation`, { tag: "@layout" }, async ({ page }) => {
      await openTitle(page);
      await page.getByRole("button", { name: "はじめから" }).click();
      await freezeClock(page);
      const panel = gamePanel(page);
      const heading = panel.getByRole("heading", { name: "山手線すごろく" });
      const focusTarget = focus === "heading" ? heading : page.locator("body");
      if (focus === "heading") await heading.focus();
      else await heading.evaluate((element) => (element as HTMLElement).blur());
      await expect(focusTarget).toBeFocused();
      const initial = await readSaveText(page);
      await page.keyboard.press(skipKey);
      expect(await readSaveText(page)).toBe(initial);
      const scrollBefore = await panel.evaluate((element) => element.scrollTop);
      await page.keyboard.press(rollKey);
      await expect(diceMoment(page)).toBeVisible();
      await expect(diceButton(page)).toHaveAttribute("aria-disabled", "true");
      expect((await readSave(page))?.turn).toBe(1);
      expect(await panel.evaluate((element) => element.scrollTop)).toBe(scrollBefore);
      const committed = await readSaveText(page);
      // Ordinary buttons permit Skip, while their native roll activation stays independent.
      await diceButton(page).focus();
      await page.keyboard.press(skipKey);
      await expect(diceMoment(page)).toHaveCount(0);
      await expect(diceButton(page)).toHaveAttribute("aria-disabled", "false");
      expect(await readSaveText(page)).toBe(committed);
      await page.keyboard.press(skipKey);
      expect(await readSaveText(page)).toBe(committed);
    });
  }

  for (const key of ["Space", "Enter"]) {
    test(`native dice ${key} activation commits exactly one roll`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openTitle(page);
      await page.getByRole("button", { name: "はじめから" }).click();
      await diceButton(page).focus();
      await page.keyboard.press(key);
      await expect.poll(async () => (await readSave(page))?.turn).toBe(1);
      await expect(diceButton(page)).toHaveAttribute("aria-disabled", "false");
      expect((await readSave(page))?.movementHistory).toHaveLength(1);
    });
  }

  test("the menu owns shortcuts and its hint adds no tab stop", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await openGameMenu(page);
    const panel = gamePanel(page);
    const hint = panel.locator(".game-panel__shortcut-hint");
    await expect(hint).toHaveText("Space / Enter：サイコロを振る　S / Escape：演出をスキップ");
    expect(await hint.evaluate((element) => (element as HTMLElement).tabIndex)).toBe(-1);
    await panel.getByRole("heading", { name: "山手線すごろく" }).focus();
    const initial = await readSaveText(page);
    for (const key of ["Space", "Enter", "s"]) await page.keyboard.press(key);
    expect(await readSaveText(page)).toBe(initial);
    await page.keyboard.press("Escape");
    await expect(panel.locator(".game-panel__menu")).toBeHidden();
    await expect(panel.getByRole("button", { name: "メニュー", exact: true })).toBeFocused();
    expect(await readSaveText(page)).toBe(initial);
  });
});

test("item card Escape closes before the staged draft can be cleared", async ({ page, railwayBundle }) => {
  await page.goto("/");
  await writeSaveText(page, serializeGame(itemScenario("double", railwayBundle.network)));
  await page.reload();
  await page.getByRole("button", { name: /つづきから/ }).click();
  const saveBefore = await readSaveText(page);
  await useInventoryItem(page, "倍速券");
  const slot = gamePanel(page).locator(".item-slot").filter({ has: page.getByRole("heading", { name: "倍速券" }) });
  await expect(slot).toHaveClass(/item-slot--selected/);
  await expect(gamePanel(page).getByRole("status")).toContainText("倍速券を選択中");
  await slot.getByRole("button").click();
  const card = gamePanel(page).getByRole("dialog", { name: "倍速券" });
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(slot.getByRole("button")).toBeFocused();
  await expect(slot).toHaveClass(/item-slot--selected/);
  await expect(gamePanel(page).getByRole("status")).toContainText("倍速券を選択中");
  expect(await readSaveText(page)).toBe(saveBefore);
  await page.keyboard.press("Escape");
  await expect(gamePanel(page).locator(".item-staged-summary")).toHaveCount(0);
});

test.describe("animated roll focus", () => {
  test.use({ reducedMotion: "no-preference" });

  test("keeps keyboard focus on the dice while a move is running and after it finishes", async ({ page, railwayBundle }) => {
    // Oracle for the movement length: replay the first turn offline and sum the
    // distance-based hop durations (P1 movement modules, not the P2 planner),
    // capped like the app. Hops are not `physicalHops * STEP_MS`.
    if (!railwayBundle.data.geometry.ok) throw new Error("Product geometry is required for the movement duration");
    const expected = playTurn(createGame(DEFAULT_GAME_CONFIG, PRODUCT_HUB_GAME_SEED, railwayBundle.network), railwayBundle.network);
    const plan = buildMovePlan(expected.events, railwayBundle.network, buildGeometryIndex(railwayBundle.data.geometry.value));
    const moveMs = Math.min(plan.reduce((sum, step) => sum + hopDurationMs(step, STEP_MS), 0), MAX_MOVE_DURATION_MS);

    // Frozen clock: each checkpoint below is reached by advancing time on
    // purpose, never by waiting out a real-clock window.
    await page.clock.install();
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await freezeClock(page);
    const dice = gamePanel(page).locator(".game-panel__roll");
    await dice.focus();
    await page.keyboard.press("Enter");

    // Pre-move checkpoint: the roll is accepted, no time has passed.
    await expect(dice).toHaveText("移動中…");
    await expect(dice).toHaveAttribute("aria-disabled", "true");
    await expect(dice).toBeFocused();
    const move = (await readSave(page))?.movementHistory[0];
    if (!move) throw new Error("the roll was not committed");
    // The offline replay must be the move the app made, or moveMs is meaningless.
    expect({ rawRoll: move.rawRoll, toStationId: move.toStationId })
      .toEqual({ rawRoll: expected.record.rawRoll, toStationId: expected.record.toStationId });

    // Pre-move checkpoint (S11): the tumble overlay never takes focus; the dice keeps it through the stages.
    await expect(diceMoment(page)).toBeVisible();
    await advanceTumble(page);
    if (stampsExpected(move)) await advanceStamps(page);
    await expect(diceMoment(page)).toHaveCount(0);
    await expect(dice).toHaveAttribute("aria-disabled", "true");
    await expect(dice).toBeFocused();

    // Movement checkpoint: half a hop in, still moving, focus unchanged.
    await advanceMovement(page, STEP_MS / 2);
    await expect(dice).toHaveText("移動中…");
    await expect(dice).toHaveAttribute("aria-disabled", "true");
    await expect(dice).toBeFocused();

    // Post checkpoint: advance exactly the rest of the movement (total minus the
    // half hop already advanced). The helper's own priming and trailing frames
    // add only 32 ms of overshoot, so this lands on the real end, not on slack.
    // S12-S15 add their explicit stage advances (arrival, lottery, pickup)
    // before this point as they activate.
    await advanceMovement(page, moveMs - STEP_MS / 2);
    // Arrival checkpoint (S12): the banner is decorative and never takes focus;
    // the dice keeps it, still locked, until the arrival ends.
    await expect(page.locator(".turn-moment-host .arrival-banner")).toBeVisible();
    await expect(dice).toHaveAttribute("aria-disabled", "true");
    await expect(dice).toBeFocused();
    await advanceArrival(page);
    const landingCandidates = move.landingSnapshot?.services;
    if ((landingCandidates?.length ?? 0) > 1 || (landingCandidates?.find((candidate) => candidate.serviceId === move.landing?.serviceId)?.directions.length ?? 0) > 1) {
      await expect(dice).toBeFocused();
      await advanceLotteryFlip(page);
      await expect(dice).toBeFocused();
      await expect(diceButton(page)).toHaveAttribute("aria-disabled", "true");
      await advanceLotterySettle(page);
    }
    if (move.kind === "item-ride" && move.itemEvents.some((event) => event.type === "pickup-retained" || event.type === "pickup-pending-discard")) {
      await expect(page.locator('.turn-moment-host [data-stage="pickup"]')).toBeVisible();
      await expect(dice).toHaveAttribute("aria-disabled", "true");
      await expect(dice).toBeFocused();
      await advancePickup(page);
    }
    await expect(page.locator(".turn-moment-host .arrival-banner")).toHaveCount(0);
    await expect(dice).toHaveText("サイコロを振る");
    await expect(dice).toHaveAttribute("aria-disabled", "false");
    await expect(dice).toBeFocused();
  });
});

test.describe("game accessibility and text navigation", () => {
  test.use({ reducedMotion: "reduce", gameSeed: PRODUCT_ANNOUNCEMENT_GAME_SEED });

  test("focus moves to each new screen heading and the title map is inert", async ({ page }) => {
    await openTitle(page);
    await expect(titleScreen(page).getByRole("heading", { name: "山手線すごろく" })).not.toBeFocused();
    await expect.poll(() => page.locator(".map-container").evaluate((element) => Boolean(element.closest("[inert]")))).toBe(true);

    await page.getByRole("button", { name: "はじめから" }).click();
    const panelHeading = gamePanel(page).getByRole("heading", { name: "山手線すごろく" });
    await expect(panelHeading).toBeFocused();
    await expect(page.getByRole("main", { name: "ゲーム操作" })).toBeVisible();
    await expect.poll(() => page.locator(".map-container").evaluate((element) => Boolean(element.closest("[inert]")))).toBe(false);
    const mapAfterPanel = await page.evaluate(() => {
      const panel = document.querySelector(".game-panel");
      const map = document.querySelector(".map-container");
      return Boolean(panel && map && (panel.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    expect(mapAfterPanel).toBe(true);

    await rollOnce(page);
    await openGameMenu(page);
    await gamePanel(page).getByRole("button", { name: "タイトル" }).click();
    const titleHeading = titleScreen(page).getByRole("heading", { name: "山手線すごろく" });
    await expect(titleHeading).toBeFocused();
    await expect.poll(() => page.locator(".map-container").evaluate((element) => Boolean(element.closest("[inert]")))).toBe(true);

    await titleScreen(page).getByRole("button", { name: /つづきから/ }).click();
    await expect(panelHeading).toBeFocused();
    await expect.poll(() => page.locator(".map-container").evaluate((element) => Boolean(element.closest("[inert]")))).toBe(false);
  });

  test("the failed map can be retried from the inert title screen", async ({ page, mapStub }) => {
    mapStub.failStyle = true;
    await openTitle(page);
    const error = page.getByRole("alert").filter({ hasText: "地図の読み込みに失敗しました。" });
    const retry = error.getByRole("button", { name: "再試行" });
    await expect(error).toBeVisible();
    await expect(retry).toBeEnabled();
    expect(await retry.evaluate((element) => Boolean(element.closest("[inert]")))).toBe(false);

    mapStub.failStyle = false;
    await retry.click();
    await expect(error).toBeHidden();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
  });

  test("a turn summary announces the same roll again with turn, arrival and progress", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    const summary = gamePanel(page).locator(".visually-hidden[role=status][aria-live=polite]");
    await expect(summary).toHaveCount(1);
    await expect(summary).toHaveText("サイコロを振れます");
    const rolls: number[] = [];
    await page.evaluate(() => {
      const region = document.querySelector<HTMLElement>(".visually-hidden[role=status][aria-live=polite]");
      if (!region) throw new Error("turn announcement region is missing");
      const changes: string[] = [];
      let previous = region.textContent ?? "";
      new MutationObserver(() => {
        const current = region.textContent ?? "";
        if (current !== previous) {
          previous = current;
          if (/^\d+ターン目/.test(current)) changes.push(current);
        }
      }).observe(region, { childList: true, characterData: true, subtree: true });
      (window as unknown as { __announcementChanges?: string[] }).__announcementChanges = changes;
    });

    await openGameMenu(page);
    await gamePanel(page).getByRole("button", { name: "追尾: ON" }).click();
    await closeGameMenu(page);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __announcementChanges?: string[] }).__announcementChanges?.length ?? -1)).toBe(0);

    for (let turn = 1; turn <= 5; turn += 1) {
      await rollOnce(page);
      const save = await readSave(page);
      if (!save) throw new Error("turn was not saved");
      const move = save.movementHistory.at(-1);
      if (!move || move.kind !== "item-ride") throw new Error("turn summary has no matching move");
      rolls.push(move.rawRoll);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __announcementChanges?: string[] }).__announcementChanges?.length ?? -1)).toBe(turn);
      const arrival = panelStat(page, "現在駅");
      await expect(summary).toContainText(`${turn}ターン目：出目${move.rawRoll}`);
      await expect(summary).toContainText(await arrival.innerText());
      await expect(summary).toContainText(`踏破 ${save.completedSegmentIds.filter((id) => id.startsWith("jr-yamanote:")).length}/30`);
    }

    expect(rolls[1]).toBe(rolls[2]);
    const lastSummary = await summary.innerText();
    expect(lastSummary).toContain("5ターン目");
    expect(lastSummary).not.toContain("4ターン目");
    await openGameLog(page);
    await expect(gamePanel(page).locator(".game-panel__lottery")).not.toHaveAttribute("aria-live", /.+/);
  });

  test("restart clears the previous turn announcement and announces the new session", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    const summary = gamePanel(page).locator(".visually-hidden[role=status][aria-live=polite]");
    await rollOnce(page);
    await rollOnce(page);
    await expect(summary).toContainText("2ターン目");

    await openGameMenu(page);
    await gamePanel(page).getByRole("button", { name: "新規" }).click();
    await page.getByRole("alertdialog", { name: "新しく始めますか？" }).getByRole("button", { name: "新しく始める" }).click();
    await expect(panelStat(page, "ターン数")).toHaveText("0");
    await expect(summary).toHaveText("サイコロを振れます");

    await rollOnce(page);
    await expect(summary).toContainText("1ターン目");
    await expect(summary).not.toContainText("2ターン目");
  });

  test("restoring a game announces the saved item turn and each new finished turn", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await rollOnce(page);
    await page.reload();
    await expect(titleScreen(page)).toBeVisible();
    await titleScreen(page).getByRole("button", { name: /つづきから/ }).click();

    const summary = gamePanel(page).locator(".visually-hidden[role=status][aria-live=polite]");
    await expect(summary).toContainText("1ターン目");
    await page.evaluate(() => {
      const region = document.querySelector<HTMLElement>(".visually-hidden[role=status][aria-live=polite]");
      if (!region) throw new Error("turn announcement region is missing");
      const changes: string[] = [];
      let previous = region.textContent ?? "";
      new MutationObserver(() => {
        const current = region.textContent ?? "";
        if (current !== previous) {
          previous = current;
          if (/^\d+ターン目/.test(current)) changes.push(current);
        }
      }).observe(region, { childList: true, characterData: true, subtree: true });
      (window as unknown as { __announcementChanges?: string[] }).__announcementChanges = changes;
    });

    await openGameMenu(page);
    await gamePanel(page).getByRole("button", { name: "追尾: ON" }).click();
    await closeGameMenu(page);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __announcementChanges?: string[] }).__announcementChanges?.length ?? -1)).toBe(0);
    await rollOnce(page);
    await expect(summary).toContainText("2ターン目");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __announcementChanges?: string[] }).__announcementChanges?.length ?? -1)).toBe(1);
    await rollOnce(page);
    await expect(summary).toContainText("3ターン目");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __announcementChanges?: string[] }).__announcementChanges?.length ?? -1)).toBe(2);
  });

  test("the text route view lists remaining Yamanote sections and upcoming stations", async ({ page, railwayBundle }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await openGameLog(page);
    const route = gamePanel(page).locator(".game-panel__route-summary");
    await route.getByText("地図なしで確認").click();

    const remaining = route.getByRole("region", { name: "山手線の未踏破区間" });
    await expect(remaining.getByRole("heading")).toHaveText("山手線の未踏破区間（30）");
    await expect(remaining.getByRole("listitem")).toHaveCount(30);

    const currentService = railwayBundle.network.servicesById.get("jr-yamanote");
    if (!currentService) throw new Error("Yamanote service is missing");
    const nextId = currentService.stationIds[currentService.stationIds.indexOf("shimbashi") + 1];
    const nextName = nextId ? railwayBundle.network.stationsById.get(nextId)?.name : undefined;
    if (!nextName) throw new Error("the next Yamanote station is missing");
    await expect(route.getByRole("region", { name: "乗車中の次の駅" })).toContainText(nextName);
  });

  test("resume and clear transitions focus their headings and keep the clear sheet at its top", { tag: "@layout" }, async ({ page }) => {
    await openTitle(page);
    const savedGame = readFileSync("tests/e2e/fixtures/tokyo-suburban-before-clear-save.json", "utf8").trimEnd();
    await writeSaveText(page, savedGame);
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    await expect(gamePanel(page).getByRole("heading", { name: "山手線すごろく" })).toBeFocused();

    await rollOnce(page);
    const clear = page.getByRole("region", { name: "クリア！" });
    await expect(clear).toBeVisible();
    const heading = clear.getByRole("heading", { name: "クリア！" });
    await expect(heading).toBeFocused();
    const clearScrollTop = await clear.evaluate((element) => element.scrollTop);
    expect(clearScrollTop).toBe(0);
    await expect(heading).toBeInViewport();
  });

  test("the clear history dialog takes focus, isolates the card, and returns focus and scroll on close", { tag: "@layout" }, async ({ page }) => {
    await openTitle(page);
    await writeSaveText(page, readFileSync("tests/e2e/fixtures/tokyo-suburban-before-clear-save.json", "utf8").trimEnd());
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    await rollOnce(page);
    const clear = page.getByRole("region", { name: "クリア！" });
    await expect(clear.getByRole("heading", { name: "クリア！" })).toBeFocused();

    const launcher = clear.getByRole("button", { name: "移動履歴を見る" });
    await launcher.scrollIntoViewIfNeeded();
    const scrollBefore = await clear.evaluate((element) => element.scrollTop);
    await launcher.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "移動履歴" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "移動履歴" })).toBeFocused();
    expect(await dialog.evaluate((element) => element.matches(":modal")), "the history is a native modal").toBe(true);
    // The card behind is inert: the topmost element at its play-again button is not the button itself.
    const covered = await clear.getByRole("button", { name: "もう一度遊ぶ" }).evaluate((button) => {
      const box = button.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return top !== button;
    });
    expect(covered, "the card's actions cannot be reached while the dialog is open").toBe(true);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(launcher).toBeFocused();
    expect(await clear.evaluate((element) => element.scrollTop)).toBe(scrollBefore);

    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "閉じる" }).click();
    await expect(dialog).toBeHidden();
    await expect(launcher).toBeFocused();
    expect(await clear.evaluate((element) => element.scrollTop)).toBe(scrollBefore);
  });
});

test.describe("game menu disclosure", () => {
  test.use({ dataset: "fixture", reducedMotion: "reduce" });

  test("starts closed and keeps hidden menu controls out of keyboard navigation", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    const panel = gamePanel(page);
    const trigger = panel.getByRole("button", { name: "メニュー", exact: true });
    const region = panel.locator("section.game-panel__menu");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(region).toBeHidden();
    await trigger.focus();
    for (let tabIndex = 0; tabIndex < 12; tabIndex += 1) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".game-panel__menu")))).toBe(false);
    }
  });

  test("opens with Enter and Space, closes on Escape, and restores visible keyboard focus", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    const panel = gamePanel(page);
    const trigger = panel.getByRole("button", { name: "メニュー", exact: true });
    const region = panel.getByRole("region", { name: "メニュー", exact: true });
    for (const key of ["Enter", "Escape", "Space", "Escape"]) {
      await trigger.focus();
      await page.keyboard.press(key);
      const isOpen = key === "Enter" || key === "Space";
      await expect(trigger).toHaveAttribute("aria-expanded", String(isOpen));
      if (isOpen) {
        await expect(region).toBeVisible();
        await expect(trigger).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(panel.getByRole("button", { name: "追尾: ON" })).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(trigger).toHaveAttribute("aria-expanded", "false");
        await expect(trigger).toBeFocused();
        expect(await trigger.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
      }
    }
  });

  test("keeps legend expansion and filter state after the menu closes", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await openGameMenu(page);
    const panel = gamePanel(page);
    const trigger = panel.getByRole("button", { name: "メニュー", exact: true });
    const legendToggle = panel.locator(".game-panel__legend-toggle").first();
    const operator = panel.locator(".game-panel__legend-operator").first();
    await operator.locator("summary").click();
    const groupFilter = operator.getByRole("checkbox").last();
    await groupFilter.uncheck();
    await expect(groupFilter).not.toBeChecked();
    const initial = await legendToggle.getAttribute("aria-expanded");
    await legendToggle.click();
    const expanded = await legendToggle.getAttribute("aria-expanded");
    expect(expanded).not.toBe(initial);
    await closeGameMenu(page);
    await openGameMenu(page);
    await expect(legendToggle).toHaveAttribute("aria-expanded", expanded!);
    if (expanded !== "true") await legendToggle.click();
    if (!(await operator.evaluate((element) => (element as HTMLDetailsElement).open))) {
      await operator.locator("summary").click();
    }
    await expect(operator.getByRole("checkbox").last()).not.toBeChecked();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  test("returns keyboard focus visibly to the menu trigger after cancelling 新規", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await rollOnce(page);
    const panel = gamePanel(page);
    await openGameMenu(page);
    const trigger = panel.getByRole("button", { name: "メニュー", exact: true });
    const newGame = panel.getByRole("button", { name: "新規", exact: true });
    await newGame.focus();
    await page.keyboard.press("Enter");
    const confirmation = page.getByRole("alertdialog", { name: "新しく始めますか？" });
    await expect(confirmation).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    expect(await trigger.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
  });

  test("Escape closes a native adjust dialog before the open menu", async ({ page, railwayBundle }) => {
    const game = itemScenario("adjust", railwayBundle.network);
    await page.goto("/");
    await writeSaveText(page, serializeGame(game));
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    const panel = gamePanel(page);
    await openGameMenu(page);
    await diceButton(page).click();
    const adjustment = page.getByRole("dialog", { name: "出目を調整しますか？" });
    await expect(adjustment).toBeVisible();
    await expect(adjustment.getByRole("heading", { name: "出目を調整しますか？" })).toBeFocused();
    const zoomIn = page.getByRole("button", { name: "Zoom in", exact: true });
    let reachedMapControl = false;
    for (let tab = 0; tab < 40; tab += 1) {
      await page.keyboard.press("Tab");
      if (await zoomIn.evaluate((element) => element === document.activeElement)) {
        reachedMapControl = true;
        break;
      }
    }
    expect(reachedMapControl).toBe(true);
    await page.keyboard.press("Escape");
    await expect(adjustment).toBeHidden();
    await expect(panel.getByRole("button", { name: "メニュー", exact: true })).toHaveAttribute("aria-expanded", "true");
  });

  test("Escape closes 新規 confirmation before the roll adjustment", async ({ page, railwayBundle }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const game = itemScenario("adjust", railwayBundle.network);
    await page.goto("/");
    await writeSaveText(page, serializeGame(game));
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    const panel = gamePanel(page);
    await openGameMenu(page);
    await diceButton(page).click();

    const adjustment = page.getByRole("dialog", { name: "出目を調整しますか？" });
    await expect(adjustment).toBeVisible();
    expect((await readSave(page))?.pending?.kind).toBe("roll");

    const newGame = panel.getByRole("button", { name: "新規", exact: true });
    await newGame.evaluate((element) => (element as HTMLButtonElement).click());
    const confirmation = page.getByRole("alertdialog", { name: "新しく始めますか？" });
    await expect(confirmation).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(confirmation).toBeHidden();
    await expect(adjustment).toBeVisible();
    expect((await readSave(page))?.pending?.kind).toBe("roll");

    await page.keyboard.press("Escape");
    await expect(adjustment).toBeHidden();
    await expect.poll(async () => (await readSave(page))?.pending).toBeNull();
    expect((await readSave(page))?.movementHistory).toHaveLength(game.movementHistory.length + 1);
  });

  test("新規 confirmation Escape preserves the staged item before the next Escape clears it", async ({ page, railwayBundle }) => {
    const game = itemScenario("double", railwayBundle.network);
    await page.goto("/");
    await writeSaveText(page, serializeGame(game));
    await page.reload();
    await page.getByRole("button", { name: /つづきから/ }).click();
    const panel = gamePanel(page);
    const trigger = panel.getByRole("button", { name: "メニュー", exact: true });
    const slot = panel.locator(".item-slot").filter({ has: page.getByRole("heading", { name: "倍速券", exact: true }) });
    await useInventoryItem(page, "倍速券");
    await expect(slot).toHaveClass(/item-slot--selected/);
    await expect(panel.getByText("倍速券を選択中")).toBeVisible();
    await openGameMenu(page);
    const newGame = panel.getByRole("button", { name: "新規", exact: true });
    await newGame.focus();
    await page.keyboard.press("Enter");
    const confirmation = page.getByRole("alertdialog", { name: "新しく始めますか？" });
    await expect(confirmation).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(confirmation).toBeHidden();
    await expect(panel.getByText("倍速券を選択中")).toBeVisible();
    await expect(trigger).toBeFocused();
    expect(await trigger.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(panel.getByText("倍速券を選択中")).toBeHidden();
  });
});

test.describe("turn log disclosure", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows canonical countdown sentences as visible log text", async ({ page, railwayBundle }) => {
    const game = playItemTurn(itemScenario("delay", railwayBundle.network), {}, railwayBundle.network).state;
    await page.goto("/");
    await writeSaveText(page, serializeGame(game));
    await page.reload();
    await titleScreen(page).getByRole("button", { name: /つづきから/ }).click();
    await openGameLog(page);
    const log = gamePanel(page).getByRole("region", { name: "ターンのログ", exact: true });
    const explanation = log.getByRole("region", { name: "効果の説明", exact: true });
    await expect(explanation).toContainText("遅延：8ターン目に発動（あと3ターン）");
    await expect(explanation).toBeVisible();
    await expect(explanation.locator("[hidden], .visually-hidden")).toHaveCount(0);
  });

  test("shows the pending oversleep sentence as visible log text, not only in the chip tooltip", async ({ page, railwayBundle }) => {
    const game = playItemTurn(itemScenario("oversleep-pickup", railwayBundle.network), {}, railwayBundle.network).state;
    expect(game.effects.oversleepPending).toBe(true);
    await page.goto("/");
    await writeSaveText(page, serializeGame(game));
    await page.reload();
    await titleScreen(page).getByRole("button", { name: /つづきから/ }).click();
    await expect(gamePanel(page).locator(".effect-chip__label")).toContainText(["寝過ごし"]);
    // The chip is a button whose accessible name is the full effect sentence.
    await expect(gamePanel(page).getByRole("button", { name: "寝過ごし：次のターンは終点まで（環状線は6駅）進みます", exact: true })).toBeVisible();
    await openGameLog(page);
    const log = gamePanel(page).getByRole("region", { name: "ターンのログ", exact: true });
    const explanation = log.getByRole("region", { name: "効果の説明", exact: true });
    await expect(explanation.getByText("寝過ごし：次のターンは終点まで（環状線は6駅）進みます", { exact: true })).toBeVisible();
    await expect(explanation.locator("[hidden], .visually-hidden")).toHaveCount(0);
  });

  test("starts closed, toggles by keyboard, restores focus, and excludes the menu", async ({ page }) => {
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    const panel = gamePanel(page);
    const logTrigger = panel.getByRole("button", { name: "ログ", exact: true });
    const menuTrigger = panel.getByRole("button", { name: "メニュー", exact: true });
    const log = panel.locator(".game-panel__log");
    await expect(logTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(log).toBeHidden();
    const logId = await log.getAttribute("id");
    if (!logId) throw new Error("the turn log region id is missing");
    await expect(logTrigger).toHaveAttribute("aria-controls", logId);
    await logTrigger.focus();
    await page.keyboard.press("Enter");
    await expect(log).toBeVisible();
    await expect(panel.getByRole("region", { name: "ターンのログ", exact: true })).toBeVisible();
    await expect(logTrigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(log).toBeHidden();
    await expect(logTrigger).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(menuTrigger).toBeFocused();
    await logTrigger.focus();
    await page.keyboard.press("Enter");
    await expect(log).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(log).toBeHidden();
    await expect(logTrigger).toBeFocused();
    await openGameMenu(page);
    await expect(logTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "true");
    await openGameLog(page);
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(logTrigger).toHaveAttribute("aria-expanded", "true");
    await expect(panel.locator("[role=status]")).toHaveCount(1);
    await expect(log.locator("[role=status], [aria-live]")).toHaveCount(0);
  });
});

test.describe("compact layouts and map follow padding", { tag: "@layout" }, () => {
  test.use({ reducedMotion: "reduce" });

  test("568 by 320 uses a non-scrolling side panel with clear controls", async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);

    const panel = gamePanel(page);
    const dice = panel.locator(".game-panel__roll");
    const panelBox = await panel.boundingBox();
    const diceBox = await dice.boundingBox();
    if (!panelBox || !diceBox) throw new Error("The panel or dice button has no layout box");
    expect(diceBox.y).toBeGreaterThanOrEqual(0);
    expect(diceBox.y + diceBox.height).toBeLessThanOrEqual(320);
    expect(await panel.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);

    const attribution = page.locator(".maplibregl-ctrl-top-left > .maplibregl-ctrl-attrib.maplibregl-compact");
    await expect(attribution).toBeVisible();
    const attributionBox = await attribution.boundingBox();
    if (!attributionBox) throw new Error("The compact attribution control has no layout box");
    expect(attributionBox.x).toBeGreaterThanOrEqual(panelBox.x + panelBox.width);

    const controlsClear = await page.evaluate(() => {
      const panelElement = document.querySelector<HTMLElement>(".game-panel");
      const overview = document.querySelector<HTMLElement>(".map-overview");
      if (!panelElement || !overview) throw new Error("The side panel or overview controls are missing");
      const panelRect = panelElement.getBoundingClientRect();
      const overviewRect = overview.getBoundingClientRect();
      return panelRect.right <= overviewRect.left || panelRect.left >= overviewRect.right ||
        panelRect.bottom <= overviewRect.top || panelRect.top >= overviewRect.bottom;
    });
    expect(controlsClear).toBe(true);
  });

  test("portrait to narrow landscape keeps disclosure focus and settles lateral follow padding", async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 844 });
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
    await rollOnce(page);

    const panel = gamePanel(page);
    await openGameMenu(page);
    const phoneTrigger = panel.locator(".phone-menu__trigger");
    await phoneTrigger.focus();
    await expect(phoneTrigger).toBeFocused();
    await page.setViewportSize({ width: 568, height: 320 });

    const desktopMenuTrigger = panel.locator(".game-panel__menu-trigger");
    await expect(desktopMenuTrigger).toBeFocused();
    const lateralPaddingSettled = async () => page.evaluate(({ panelGutter, rightClearance }) => {
      interface PaddedMap {
        getContainer(): HTMLElement;
        getPadding(): { left: number; right: number };
      }
      const map = (window as Window & { __sugorokuE2E?: { map?: PaddedMap | null } }).__sugorokuE2E?.map;
      const panelElement = document.querySelector<HTMLElement>(".game-panel");
      if (!map || !panelElement) return false;
      const containerRect = map.getContainer().getBoundingClientRect();
      const panelRect = panelElement.getBoundingClientRect();
      const padding = map.getPadding();
      const expectedLeft = panelRect.right - containerRect.left + panelGutter;
      return Math.abs(padding.left - expectedLeft) <= 1 && Math.abs(padding.right - rightClearance) <= 1;
    }, {
      panelGutter: NARROW_LANDSCAPE_PANEL_GUTTER_PX,
      rightClearance: NARROW_LANDSCAPE_RIGHT_CLEARANCE_PX,
    });
    await expect.poll(lateralPaddingSettled).toBe(true);
  });

  test("landscape 667 by 375 keeps the lottery and options visible", async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);

    const panel = gamePanel(page);
    const assertCompactLotteryVisible = async () => {
      const viewport = page.viewportSize();
      const panelBox = await panel.boundingBox();
      const lotteryBox = await panel.locator(".game-panel__lottery").boundingBox();
      if (!viewport || !panelBox || !lotteryBox) throw new Error("compact log boxes are missing");
      expect(panelBox.height).toBeLessThanOrEqual(viewport.height * 0.75 + 1);
      expect(lotteryBox.y).toBeGreaterThanOrEqual(panelBox.y);
      expect(lotteryBox.y + lotteryBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);
      await expect(panel.locator(".game-panel__lottery")).toBeInViewport();
      expect(await panel.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    };
    const assertCompactOptionsVisible = async () => {
      const viewport = page.viewportSize();
      const panelBox = await panel.boundingBox();
      const optionsBox = await panel.locator(".game-panel__options").boundingBox();
      if (!viewport || !panelBox || !optionsBox) throw new Error("compact menu boxes are missing");
      expect(panelBox.height).toBeLessThanOrEqual(viewport.height * 0.75 + 1);
      expect(optionsBox.y).toBeGreaterThanOrEqual(panelBox.y);
      expect(optionsBox.y + optionsBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);
      await expect(panel.locator(".game-panel__options")).toBeInViewport();
      expect(await panel.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
      await expect(panel.locator(".game-panel__options button")).toHaveCount(5);
    };

    await openGameLog(page);
    await assertCompactLotteryVisible();
    await openGameMenu(page);
    await assertCompactOptionsVisible();
    await page.setViewportSize({ width: 640, height: 400 });
    await assertCompactOptionsVisible();
    await openGameLog(page);
    await assertCompactLotteryVisible();
  });

  test("follow camera leaves the marker above the bottom panel on phone and compact landscape", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
    await rollOnce(page);

    const markerAbovePanel = async () => page.evaluate(async () => {
      interface CameraMap {
        getSource(id: string): { getData(): Promise<{ features: { geometry: { coordinates: [number, number] } }[] }> } | undefined;
        project(position: [number, number]): { x: number; y: number };
      }
      const map = (window as unknown as { __sugorokuE2E?: { map?: CameraMap | null } }).__sugorokuE2E?.map;
      const panel = document.querySelector<HTMLElement>(".game-panel");
      if (!map || !panel) return false;
      const source = await map.getSource("game-current-position")?.getData();
      const coordinates = source?.features[0]?.geometry.coordinates;
      if (!coordinates) return false;
      return map.project(coordinates).y < panel.getBoundingClientRect().top - 12;
    });
    await expect.poll(markerAbovePanel).toBe(true);

    await page.setViewportSize({ width: 667, height: 375 });
    await rollOnce(page);
    await expect.poll(markerAbovePanel).toBe(true);
  });

  test("resizing from phone to desktop clears follow padding while stopped", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
    await rollOnce(page);

    const markerNearViewportCenter = async () => page.evaluate(async () => {
      interface CameraMap {
        getSource(id: string): { getData(): Promise<{ features: { geometry: { coordinates: [number, number] } }[] }> } | undefined;
        project(position: [number, number]): { x: number; y: number };
      }
      const map = (window as unknown as { __sugorokuE2E?: { map?: CameraMap | null } }).__sugorokuE2E?.map;
      const source = await map?.getSource("game-current-position")?.getData();
      const coordinates = source?.features[0]?.geometry.coordinates;
      if (!map || !coordinates) return false;
      return Math.abs(map.project(coordinates).y - window.innerHeight / 2) < 32;
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(markerNearViewportCenter).toBe(true);
  });

  test("rotation and opening the text route keep the stopped marker above the panel", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
    await rollOnce(page);

    const markerAbovePanel = async () => page.evaluate(async () => {
      interface CameraMap {
        getSource(id: string): { getData(): Promise<{ features: { geometry: { coordinates: [number, number] } }[] }> } | undefined;
        project(position: [number, number]): { x: number; y: number };
      }
      const map = (window as unknown as { __sugorokuE2E?: { map?: CameraMap | null } }).__sugorokuE2E?.map;
      const panel = document.querySelector<HTMLElement>(".game-panel");
      const source = await map?.getSource("game-current-position")?.getData();
      const coordinates = source?.features[0]?.geometry.coordinates;
      if (!map || !panel || !coordinates) return false;
      return map.project(coordinates).y < panel.getBoundingClientRect().top - 12;
    });

    await page.setViewportSize({ width: 812, height: 375 });
    await expect.poll(markerAbovePanel).toBe(true);
    await openGameLog(page);
    await gamePanel(page).locator(".game-panel__route-summary > summary").click();
    await expect(gamePanel(page).getByRole("region", { name: "山手線の未踏破区間" })).toBeVisible();
    await expect.poll(markerAbovePanel).toBe(true);
  });

  // Integration check: after a new game and a resume the follow padding tracks the replacement panel and the
  // map is reused. The panel has a fixed height since S10b, so the test resizes it directly. Follow is off at
  // turn 0 and on the title screen, which also rebinds the observer; the `panelKey`-specific rebinding is
  // pinned by `tests/unit/map-panel-observer.test.ts`.
  test("follow padding rebinds to replacement panels without recreating the map", async ({ page }) => {
    await page.setViewportSize({ width: 812, height: 375 });
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);

    const preserveMapIdentity = async () => page.evaluate(() => {
      const hook = (window as unknown as { __sugorokuE2E?: { map?: object | null; originalMap?: object } }).__sugorokuE2E;
      if (!hook?.map) throw new Error("MapLibre instance is missing");
      hook.originalMap = hook.map;
    });
    const sameMapInstance = async () => page.evaluate(() => {
      const hook = (window as unknown as { __sugorokuE2E?: { map?: object | null; originalMap?: object } }).__sugorokuE2E;
      return Boolean(hook?.map && hook.originalMap === hook.map);
    });
    const hasExpandedPanelPadding = async () => page.evaluate(() => {
      interface PaddedMap { getPadding(): { bottom: number } }
      const map = (window as unknown as { __sugorokuE2E?: { map?: PaddedMap | null } }).__sugorokuE2E?.map;
      return (map?.getPadding().bottom ?? 0) > 250;
    });
    const markerAbovePanel = async () => page.evaluate(async () => {
      interface CameraMap {
        getSource(id: string): { getData(): Promise<{ features: { geometry: { coordinates: [number, number] } }[] }> } | undefined;
        project(position: [number, number]): { x: number; y: number };
      }
      const map = (window as unknown as { __sugorokuE2E?: { map?: CameraMap | null } }).__sugorokuE2E?.map;
      const panel = document.querySelector<HTMLElement>(".game-panel");
      const source = await map?.getSource("game-current-position")?.getData();
      const coordinates = source?.features[0]?.geometry.coordinates;
      return Boolean(map && panel && coordinates && map.project(coordinates).y < panel.getBoundingClientRect().top - 12);
    });
    const verifyReplacementPanel = async () => {
      await expect.poll(markerAbovePanel).toBe(true);
      await gamePanel(page).evaluate((panel) => { panel.style.height = "65%"; });
      await expect.poll(hasExpandedPanelPadding).toBe(true);
      await expect.poll(markerAbovePanel).toBe(true);
      await openGameLog(page);
      await gamePanel(page).locator(".game-panel__route-summary > summary").click();
      await expect(gamePanel(page).getByRole("region", { name: "山手線の未踏破区間" })).toBeVisible();
      await expect.poll(markerAbovePanel).toBe(true);
      await expect.poll(sameMapInstance).toBe(true);
    };

    await preserveMapIdentity();
    await rollOnce(page);
    await openGameMenu(page);
    await gamePanel(page).getByRole("button", { name: "新規" }).click();
    await page.getByRole("alertdialog", { name: "新しく始めますか？" }).getByRole("button", { name: "新しく始める" }).click();
    await expect(panelStat(page, "ターン数")).toHaveText("0");
    await rollOnce(page);
    await verifyReplacementPanel();

    await openGameMenu(page);
    await gamePanel(page).getByRole("button", { name: "タイトル" }).click();
    await expect(titleScreen(page)).toBeVisible();
    await titleScreen(page).getByRole("button", { name: /つづきから/ }).click();
    await expect(gamePanel(page)).toBeVisible();
    await rollOnce(page);
    await verifyReplacementPanel();
  });

  test("a desktop panel resize leaves a camera moved off the marker where it is", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openTitle(page);
    await page.getByRole("button", { name: "はじめから" }).click();
    await expect.poll(async () => (await readMap(page))?.styleLoaded).toBe(true);
    await rollOnce(page);

    interface CameraMap {
      isMoving(): boolean;
      getCenter(): { lng: number; lat: number };
      jumpTo(options: { center: [number, number] }): void;
      getSource(id: string): { getData(): Promise<{ features: { geometry: { coordinates: [number, number] } }[] }> } | undefined;
    }
    // The follow camera has settled on the marker.
    await expect.poll(() => page.evaluate(async () => {
      const map = (window as unknown as { __sugorokuE2E?: { map?: CameraMap | null } }).__sugorokuE2E?.map;
      const source = await map?.getSource("game-current-position")?.getData();
      const marker = source?.features[0]?.geometry.coordinates;
      if (!map || !marker || map.isMoving()) return false;
      const { lng, lat } = map.getCenter();
      return Math.abs(lng - marker[0]) < 1e-6 && Math.abs(lat - marker[1]) < 1e-6;
    })).toBe(true);

    // A programmatic move (not a user gesture) keeps following on.
    const away = await page.evaluate(() => {
      const map = (window as unknown as { __sugorokuE2E: { map: CameraMap } }).__sugorokuE2E.map;
      const { lng, lat } = map.getCenter();
      const target: [number, number] = [lng + 0.05, lat + 0.05];
      map.jumpTo({ center: target });
      return target;
    });
    // Desktop follow padding is zero, so growing the panel changes no camera layout.
    const logRegion = gamePanel(page).locator(".game-panel__log");
    const closedLogHeight = await logRegion.evaluate((element) => element.getBoundingClientRect().height);
    expect(closedLogHeight).toBe(0);
    await openGameLog(page);
    await gamePanel(page).locator(".game-panel__route-summary > summary").click();
    await expect(gamePanel(page).getByRole("region", { name: "山手線の未踏破区間" })).toBeVisible();
    const openLogHeight = await logRegion.evaluate((element) => element.getBoundingClientRect().height);
    expect(openLogHeight).toBeGreaterThan(closedLogHeight);

    // Let the resize observer, its animation frame and the React effects run.
    const LAYOUT_SETTLE_FRAMES = 10;
    const center = await page.evaluate(async (frames) => {
      for (let frame = 0; frame < frames; frame += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      const { lng, lat } = (window as unknown as { __sugorokuE2E: { map: CameraMap } }).__sugorokuE2E.map.getCenter();
      return [lng, lat];
    }, LAYOUT_SETTLE_FRAMES);
    expect(center[0]).toBeCloseTo(away[0], 6);
    expect(center[1]).toBeCloseTo(away[1], 6);
  });
});
