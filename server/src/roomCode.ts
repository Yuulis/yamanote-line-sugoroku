import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "../../src/features/multiplayer/protocol";

/** Bytes from here up would make the first characters more likely. */
const FAIR_BYTES = 256 - (256 % ROOM_CODE_ALPHABET.length);

/** A random code; about 590 million exist, so guessing a live room is hopeless. */
export function generateRoomCode(): string {
  let code = "";
  while (code.length < ROOM_CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH))) {
      if (byte < FAIR_BYTES && code.length < ROOM_CODE_LENGTH) code += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
    }
  }
  return code;
}
