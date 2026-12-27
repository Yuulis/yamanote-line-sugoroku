// @vitest-environment jsdom
import { act, createElement } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TitleScreen } from "../../src/features/game/components/TitleScreen";
import { buildRailwayNetwork } from "../../src/features/game/engine";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { EMPTY_RECORDS, type PlayerRecords } from "../../src/features/records/playerRecords";
import { FIXTURE_EDITIONS } from "./fixtures/editions";
import { multiServiceInput } from "./fixtures/multiService";
import { buttonByName } from "./helpers/clearScreen";
import { mountReact, type MountedReact } from "./helpers/reactDom";

const network = buildRailwayNetwork(multiServiceInput());
const KEY = "tokyo/rules-1";
const RECORDS: PlayerRecords = { bests: { [KEY]: { clears: 12, bestTurns: 41, lastClear: null } }, segmentIds: ["m-loop:a:start", "gone:a:b"] };

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});

let mounted: MountedReact | undefined;
afterEach(() => { mounted?.cleanup(); mounted = undefined; });

function openRecords(records: PlayerRecords = RECORDS, kept = true, erase = vi.fn(() => true)): HTMLElement {
  mounted = mountReact(createElement(TitleScreen, {
    manifest: null, network: null, display: FIXTURE_EDITIONS[0]!.display, saveLookup: null,
    records: { controls: { records, kept, erase }, bestKey: KEY, network, presentation: createPresentationResolver(network) },
    unavailableReason: null, notice: null, onNewGame: vi.fn(), onResume: vi.fn(), onDeleteSave: vi.fn(),
  }));
  press("記録");
  return mounted.container;
}
function press(name: string): void {
  act(() => buttonByName(mounted!.container, name)!.click());
}
function pressEscape(): void {
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
}

describe("records screen", () => {
  it("shows the bests, takes focus, and gives it back to its button", () => {
    const container = openRecords();
    expect(document.activeElement?.id).toBe("records-title");
    expect([...container.querySelectorAll(".records-screen__bests dd")].map((value) => value.textContent)).toEqual(["41ターン", "12回"]);
    press("タイトルへ戻る");
    expect(document.activeElement).toBe(buttonByName(container, "記録"));
  });

  it("shows the coverage in total, by operator and by line", () => {
    const container = openRecords();
    expect(container.querySelector(".coverage__total")?.textContent).toBe("8.3%1/12区間");
    expect(container.querySelector("summary")?.textContent).toBe("test1/12");
    expect([...container.querySelectorAll(".coverage__lines .coverage__count")].map((count) => count.textContent)).toEqual(["1/6", "0/4", "0/2"]);
  });

  it("shows a dash before the first clear and says when nothing is kept", () => {
    const container = openRecords(EMPTY_RECORDS, false);
    expect([...container.querySelectorAll(".records-screen__bests dd")].map((value) => value.textContent)).toEqual(["—", "0回"]);
    expect(container.textContent).toContain("この環境では記録を保存できません。");
  });

  it("erases only after the confirmation, and Escape there keeps the screen open", () => {
    const erase = vi.fn(() => true);
    const container = openRecords(RECORDS, true, erase);
    press("記録をすべて消す");
    pressEscape();
    expect(container.querySelector("#records-title")).not.toBeNull();
    expect(erase).not.toHaveBeenCalled();
    press("消す");
    expect(erase).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("記録を消しました。");
    pressEscape();
    expect(container.querySelector("#records-title")).toBeNull();
  });

  it("reports a refused erase", () => {
    const container = openRecords(RECORDS, true, vi.fn(() => false));
    press("記録をすべて消す");
    press("消す");
    expect(container.textContent).toContain("記録を消せませんでした。");
  });
});
