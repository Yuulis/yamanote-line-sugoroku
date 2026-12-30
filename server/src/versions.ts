import manifest from "../../public/data/manifest.json";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { PROTOCOL_VERSION, type Versions } from "../../src/features/multiplayer/protocol";

/** What this server speaks and plays; bundled from the same sources as the app. */
export const SERVER_VERSIONS: Versions = {
  protocol: PROTOCOL_VERSION,
  ruleset: ITEM_GAME_CONFIG.rulesetVersion,
  dataVersion: manifest.dataVersion,
};
