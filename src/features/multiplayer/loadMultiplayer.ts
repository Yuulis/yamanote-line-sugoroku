/**
 * The only door from the app into multiplayer. Import nothing else from this
 * directory at run time: the rest is fetched when somebody plays together, so
 * that playing alone neither loads it nor depends on the server.
 */

/** The room server of this build, or null when it has none and multiplayer is not offered. */
export function roomServerUrl(value: string | undefined = import.meta.env.VITE_ROOM_SERVER_URL): string | null {
  if (!value) return null;
  try {
    const { protocol, origin } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? origin : null;
  } catch {
    return null;
  }
}

export function loadMultiplayer(): Promise<typeof import("./index")> {
  return import("./index");
}
