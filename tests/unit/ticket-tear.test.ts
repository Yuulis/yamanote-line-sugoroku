// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TICKET_TEAR_MS, tearTicket } from "../../src/features/game/components/ticketTear";

const WINDOW = { width: 1000, height: 800 };

function ticket(route: DOMRect, gate: DOMRect): HTMLElement {
  const element = document.createElement("div");
  element.className = "title-ticket";
  element.innerHTML = '<div class="title-ticket__route"><h1 id="game-title">題</h1></div><div class="title-ticket__gate"><button>はじめから</button></div>';
  const [routeHalf, gateHalf] = element.children as unknown as [HTMLElement, HTMLElement];
  routeHalf.getBoundingClientRect = () => route;
  gateHalf.getBoundingClientRect = () => gate;
  element.getBoundingClientRect = () => new DOMRect(
    route.left, route.top, Math.max(route.right, gate.right) - route.left, Math.max(route.bottom, gate.bottom) - route.top,
  );
  document.body.append(element);
  return element;
}

const host = () => document.querySelector<HTMLElement>(".ticket-tear");
const pieces = () => [...document.querySelectorAll<HTMLElement>(".ticket-tear__piece")];
const exits = () => pieces().map((piece) => Number.parseFloat(piece.style.getPropertyValue("--tear-exit")));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("innerWidth", WINDOW.width);
  vi.stubGlobal("innerHeight", WINDOW.height);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("tearTicket", () => {
  it("sends side-by-side halves out of the left and right edges", () => {
    tearTicket(ticket(new DOMRect(50, 100, 400, 300), new DOMRect(450, 100, 300, 300)), vi.fn());

    expect(host()?.dataset.direction).toBe("horizontal");
    expect(pieces().map((piece) => piece.style.getPropertyValue("--tear-line"))).toEqual(["400px", "400px"]);
    const [left, right] = exits() as [number, number];
    expect(left).toBeLessThan(-450);
    expect(right).toBeGreaterThan(WINDOW.width - 450);
  });

  it("sends stacked halves out of the top and bottom edges", () => {
    tearTicket(ticket(new DOMRect(10, 300, 370, 200), new DOMRect(10, 500, 370, 280)), vi.fn());

    expect(host()?.dataset.direction).toBe("vertical");
    const [up, down] = exits() as [number, number];
    expect(up).toBeLessThan(-500);
    expect(down).toBeGreaterThan(WINDOW.height - 500);
  });

  it("keeps the chosen goal in the copies", () => {
    const original = ticket(new DOMRect(50, 100, 400, 300), new DOMRect(450, 100, 300, 300));
    original.firstElementChild!.insertAdjacentHTML("beforeend", '<select><option value="a">A</option><option value="b">B</option></select>');
    original.querySelector("select")!.value = "b";
    tearTicket(original, vi.fn());
    expect(pieces().map((piece) => piece.querySelector("select")!.value)).toEqual(["b", "b"]);
  });

  it("leaves nothing for focus or assistive technology and removes itself", () => {
    const original = ticket(new DOMRect(50, 100, 400, 300), new DOMRect(450, 100, 300, 300));
    const onDone = vi.fn();
    expect(tearTicket(original, onDone)).toBe(true);

    expect(host()?.hasAttribute("inert")).toBe(true);
    expect(host()?.getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelectorAll("#game-title")).toHaveLength(1);
    expect(original.isConnected).toBe(true);
    vi.advanceTimersByTime(TICKET_TEAR_MS - 1);
    expect(onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(host()).toBeNull();
    expect(onDone).toHaveBeenCalledOnce();
  });
});
