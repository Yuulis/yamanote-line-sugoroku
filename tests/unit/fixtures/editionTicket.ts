import type { EditionTicket } from "../../../src/features/editions/types";

/** Ticket copy for tests that need an edition display but not the title screen. */
export const EMPTY_TICKET: EditionTicket = {
  start: "", goal: "", line: "", direction: "", distance: "", invitation: [],
};
