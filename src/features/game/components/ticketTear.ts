/** How long the title ticket takes to tear and leave the window. */
export const TICKET_TEAR_MS = 620;
/** Beyond the window edge, so the shadow and the tilted corner leave too. */
const EXIT_MARGIN_PX = 60;

const HALVES = [
  { name: "route", selector: ".title-ticket__route" },
  { name: "gate", selector: ".title-ticket__gate" },
] as const;

/**
 * Tear the title ticket along its dashed line while the game already starts beneath it. The torn halves are copies
 * for the eye only (no pointer, focus, or accessible name). Returns whether they fly; `onDone` follows only then.
 */
export function tearTicket(ticket: HTMLElement, onDone: () => void): boolean {
  const route = ticket.querySelector(HALVES[0].selector)?.getBoundingClientRect();
  const gate = ticket.querySelector(HALVES[1].selector)?.getBoundingClientRect();
  if (!route?.width || !gate?.width) return false; // Not laid out: nothing to see.
  const sideBySide = route.right <= gate.left + 1;
  const { left, top, width, height } = ticket.getBoundingClientRect();

  const host = document.createElement("div");
  host.className = "ticket-tear";
  host.dataset.direction = sideBySide ? "horizontal" : "vertical";
  host.setAttribute("aria-hidden", "true");
  host.setAttribute("inert", "");
  const tearLine = sideBySide ? gate.left - left : gate.top - top;
  const exits = sideBySide
    ? { route: -(route.right + EXIT_MARGIN_PX), gate: window.innerWidth - gate.left + EXIT_MARGIN_PX }
    : { route: -(route.bottom + EXIT_MARGIN_PX), gate: window.innerHeight - gate.top + EXIT_MARGIN_PX };
  for (const half of HALVES) {
    // A whole copy with the other half hidden keeps every size, and each piece casts its own shadow.
    const piece = ticket.cloneNode(true) as HTMLElement;
    for (const element of piece.querySelectorAll("[id]")) element.removeAttribute("id");
    // A copied list shows its first option, whatever was chosen.
    const selects = ticket.querySelectorAll("select");
    piece.querySelectorAll("select").forEach((copy, index) => { copy.value = selects[index]!.value; });
    piece.classList.add("ticket-tear__piece");
    piece.dataset.half = half.name;
    Object.assign(piece.style, {
      left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
      animationDuration: `${TICKET_TEAR_MS}ms`,
    });
    piece.style.setProperty("--tear-line", `${tearLine}px`);
    piece.style.setProperty("--tear-exit", `${exits[half.name]}px`);
    host.append(piece);
  }
  document.body.append(host);
  window.setTimeout(() => {
    host.remove();
    onDone();
  }, TICKET_TEAR_MS);
  return true;
}
