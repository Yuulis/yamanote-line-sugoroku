import manifest from "../../public/data/manifest.json";
import { PROTOCOL_VERSION, type Versions } from "../../src/features/multiplayer/protocol";
import { RACE_RULESET } from "../../src/features/multiplayer/raceGoals";

/** What this server speaks and plays; bundled from the same sources as the app. */
export const SERVER_VERSIONS: Versions = {
  protocol: PROTOCOL_VERSION,
  ruleset: RACE_RULESET,
  dataVersion: manifest.dataVersion,
};
