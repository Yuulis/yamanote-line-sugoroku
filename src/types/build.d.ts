declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

interface ImportMetaEnv {
  readonly VITE_GA_MEASUREMENT_ID?: string;
  /** Origin of the room server. Without it the app offers no multiplayer. */
  readonly VITE_ROOM_SERVER_URL?: string;
}
