/** Everything multiplayer needs at run time. The app reaches it through `loadMultiplayer` only. */
export type { RoomFailure } from "./roomServer";
export { isRoomCode, normalizePlayerName, normalizeRoomCode } from "./protocol";
export { readSeat, type Seat } from "./seatStore";
export { type RoomControls, useRoom } from "./useRoom";
