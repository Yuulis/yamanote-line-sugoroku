// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { TitleScreen } from "../../src/features/game/components/TitleScreen";
import { RELEASE_NOTES, RELEASES_URL, releaseUrl } from "../../src/features/releases/releaseNotes";
import { FIXTURE_EDITIONS } from "./fixtures/editions";
import { dispatchReactEvent, mountReact } from "./helpers/reactDom";

function mountTitle() {
  const mounted = mountReact(createElement(TitleScreen, {
    manifest: null, network: null, display: FIXTURE_EDITIONS[0]!.display, saveLookup: null, unavailableReason: null, notice: null,
    onNewGame: vi.fn(), onResume: vi.fn(), onDeleteSave: vi.fn(),
  }));
  const button = (name: RegExp) => [...mounted.container.querySelectorAll("button")].find(({ textContent }) => name.test(textContent ?? ""))!;
  const click = (name: RegExp) => dispatchReactEvent(button(name), new MouseEvent("click", { bubbles: true }));
  return { ...mounted, button, click };
}

describe("TitleScreen 更新情報", () => {
  it("opens from the version, links every release safely, and returns focus to the version", () => {
    const { container, button, click, cleanup } = mountTitle();
    click(/^v.+更新情報$/);
    expect(document.activeElement).toBe(container.querySelector("h1#releases-title"));
    const links = [...container.querySelectorAll<HTMLAnchorElement>(".releases-screen a")];
    expect(links.map((link) => link.href)).toEqual([...RELEASE_NOTES.map((note) => releaseUrl(note.version)), RELEASES_URL]);
    expect(links.every((link) => link.target === "_blank" && link.rel === "noopener noreferrer")).toBe(true);
    click(/^タイトルへ戻る$/);
    expect(document.activeElement).toBe(button(/^v.+更新情報$/));
    cleanup();
  });

  it("opens from the credits, and Escape returns focus to the credits button", () => {
    const { container, button, click, cleanup } = mountTitle();
    click(/^クレジット$/);
    click(/^更新情報$/);
    expect(container.querySelector("#releases-title")).not.toBeNull();
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.activeElement).toBe(button(/^クレジット$/));
    cleanup();
  });
});
