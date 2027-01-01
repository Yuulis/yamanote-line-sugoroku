/** How the player came to the room screens. Types only, so the app shell can name them. */
export type RoomEntry =
  | { readonly kind: "menu" }
  /** By an invitation; `code` is still unchecked. */
  | { readonly kind: "invited"; readonly code: string }
  /** Back to the seat this browser holds. */
  | { readonly kind: "return" };
