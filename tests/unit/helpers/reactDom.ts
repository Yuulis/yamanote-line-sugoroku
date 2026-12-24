import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

export interface MountedReact {
  container: HTMLDivElement;
  root: Root;
  render: (node: ReactNode) => void;
  cleanup: () => void;
}

export function mountReact(node: ReactNode): MountedReact {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const render = (next: ReactNode) => act(() => root.render(createElement(() => next)));
  act(() => root.render(node));
  return {
    container,
    root,
    render,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

export async function flushReact(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
}

export function dispatchReactEvent(element: Element, event: Event): void {
  act(() => element.dispatchEvent(event));
}

function settingInputs(container: ParentNode, setting: string): Map<string, HTMLInputElement> {
  const group = [...container.querySelectorAll("fieldset.menu-setting")]
    .find((candidate) => candidate.querySelector("legend")?.textContent === setting);
  if (!group) throw new Error(`Missing menu setting: ${setting}`);
  return new Map([...group.querySelectorAll("label")].map((label) => [label.textContent ?? "", label.querySelector("input")!]));
}

/** Presses one option of 駒の速さ or 演出. */
export function chooseSetting(container: ParentNode, setting: string, option: string): void {
  const input = settingInputs(container, setting).get(option);
  if (!input) throw new Error(`Missing option ${option} in ${setting}`);
  // click() does nothing on a control its fieldset disables, as in a browser.
  act(() => input.click());
}

export function chosenSetting(container: ParentNode, setting: string): string | undefined {
  return [...settingInputs(container, setting)].find(([, input]) => input.checked)?.[0];
}

/** Whether the 現在地を追う switch is on. */
export function followSwitchOn(container: ParentNode): boolean {
  return container.querySelector(".game-panel__menu [role=switch]")!.getAttribute("aria-checked") === "true";
}

/** Confirms the 新しく始める dialog, whose button repeats the menu's label. */
export function confirmNewGame(container: ParentNode): void {
  const confirm = [...container.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent === "新しく始める");
  if (!confirm) throw new Error("Missing the new game confirmation");
  dispatchReactEvent(confirm, new MouseEvent("click", { bubbles: true }));
}
