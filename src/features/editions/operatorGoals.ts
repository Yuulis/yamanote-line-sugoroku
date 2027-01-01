import type { GameConfig, ServiceId, StationId } from "../../types/network";
import { ITEM_GAME_CONFIG } from "../game/gameConfig";
import type { GoalDefinition } from "./types";

interface OperatorRow {
  readonly id: string;
  readonly label: string;
  readonly typicalTurns: number;
  readonly sections: number;
  readonly start: StationId;
  readonly startName: string;
  /** The line the game starts on; it runs forward from `start`. */
  readonly startService: ServiceId;
  /** Every service of the operator; 都営 stands for its subway, without the tram and the guideway line. A new one in the data has to be added here (tests/unit/operator-goals.test.ts). */
  readonly services: readonly ServiceId[];
}

/** Seeded semantics of every operator goal. Bump it with any rule they play by, the shared item policy included. */
const OPERATOR_RULESET_VERSION = "tokyo-operators-2";

/** `typicalTurns` is the rounded median of casual simulated games (tests/simulation/coverage-lengths.test.ts). */
const OPERATORS: readonly OperatorRow[] = [
  { id: "tokyo-metro", label: "東京メトロ", typicalTurns: 320, sections: 176,
    start: "shibuya", startName: "渋谷", startService: "metro-ginza",
    services: ["metro-ginza", "metro-marunouchi", "metro-hibiya", "metro-tozai",
      "metro-chiyoda", "metro-yurakucho", "metro-hanzomon", "metro-namboku", "metro-fukutoshin"] },
  { id: "toei-subway", label: "都営地下鉄", typicalTurns: 190, sections: 103,
    start: "shinjuku", startName: "新宿", startService: "toei-shinjuku",
    services: ["toei-asakusa", "toei-mita", "toei-shinjuku", "toei-oedo"] },
  { id: "tokyu", label: "東急", typicalTurns: 210, sections: 108,
    start: "shibuya", startName: "渋谷", startService: "tokyu-toyoko",
    services: ["tokyu-toyoko", "tokyu-meguro", "tokyu-shin-yokohama", "tokyu-den-en-toshi", "tokyu-oimachi",
      "tokyu-ikegami", "tokyu-tamagawa", "tokyu-setagaya", "tokyu-kodomonokuni"] },
  { id: "keio", label: "京王", typicalTurns: 140, sections: 68,
    start: "shinjuku", startName: "新宿", startService: "keio-main",
    services: ["keio-main", "keio-sagamihara", "keio-takao", "keio-keibajo", "keio-dobutsuen", "keio-inokashira"] },
  { id: "odakyu", label: "小田急", typicalTurns: 110, sections: 69,
    start: "shinjuku", startName: "新宿", startService: "odakyu-odawara",
    services: ["odakyu-odawara", "odakyu-enoshima", "odakyu-tama"] },
  { id: "keikyu", label: "京急", typicalTurns: 130, sections: 72,
    start: "shinagawa", startName: "品川", startService: "keikyu-main",
    services: ["keikyu-main", "keikyu-airport", "keikyu-daishi", "keikyu-zushi", "keikyu-kurihama"] },
  { id: "keisei", label: "京成", typicalTurns: 160, sections: 89,
    start: "ueno", startName: "上野", startService: "keisei-main",
    services: ["keisei-main", "keisei-oshiage", "keisei-kanamachi", "keisei-chiba", "keisei-chihara",
      "keisei-higashi-narita", "keisei-matsudo", "keisei-narita-airport-access"] },
  { id: "sotetsu", label: "相鉄", typicalTurns: 55, sections: 26,
    start: "yokohama", startName: "横浜", startService: "sotetsu-main",
    services: ["sotetsu-main", "sotetsu-izumino", "sotetsu-shin-yokohama"] },
  { id: "yokohama-subway", label: "横浜市営地下鉄", typicalTurns: 65, sections: 40,
    start: "yokohama", startName: "横浜", startService: "yokohama-blue",
    services: ["yokohama-blue", "yokohama-green"] },
];

interface CoverageGoalRow {
  readonly rulesetVersion: string;
  readonly start: StationId;
  /** The line the game starts on; it runs forward from `start`. */
  readonly startService: ServiceId;
  readonly services: readonly ServiceId[];
  /** See `GameConfig.sectionServiceIds`. */
  readonly sectionServices?: readonly ServiceId[];
}

/** The rules of a goal that covers every section of `services`. */
export function coverageGoalConfig({ rulesetVersion, start, startService, services, sectionServices }: CoverageGoalRow): GameConfig {
  return {
    ...ITEM_GAME_CONFIG,
    rulesetVersion,
    // The last section clears the game wherever it is, so no arrival is special.
    goalArrivalPolicy: "pass-through",
    startStationId: start,
    targetServiceId: startService,
    targetDirection: 1,
    coverServiceIds: services,
    ...(sectionServices ? { sectionServiceIds: sectionServices } : {}),
    // Three quarters keeps the long goals playable: half made Tokyo Metro a third longer.
    serviceLottery: { ...ITEM_GAME_CONFIG.serviceLottery, target: { kind: "share", numerator: 3, denominator: 4 } },
  };
}

export const OPERATOR_GOALS: readonly GoalDefinition[] = OPERATORS.map((row) => ({
  id: row.id,
  label: row.label,
  typicalTurns: row.typicalTurns,
  config: coverageGoalConfig({ rulesetVersion: OPERATOR_RULESET_VERSION, ...row }),
  ticket: {
    start: row.startName, goal: "全線", direction: "どちら向きも", distance: `全${row.sections}区間`,
    invitation: [`${row.label}の全区間に乗ればクリア。`, "ほかの路線も使える、やり込みきっぷ。"],
  },
}));
