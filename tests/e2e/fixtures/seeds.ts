// Item-rule fixture seed found by the ascending 128-bit hex search described
// in tests/unit/e2e-fixture-seeds.test.ts; its first five turns have no item event.
export const FIXTURE_GAME_SEED = "0000000000000000000000000016aaba";
export const FIXTURE_VERY_FAST_MOMENT_GAME_SEED = "0000000000000000000000000002aa5c";
export const FIXTURE_VERY_FAST_MOMENT_TURN = 7;
export const FIXTURE_SCENARIO_TURNS = {
  transfer: 1,
  boundary: 2,
  terminus: 3,
  direction: 5,
  completed: 13,
} as const;

// Retained for explicitly legacy-rule trajectory and presentation regressions.
export const LEGACY_FIXTURE_GAME_SEED = "00000000000000000000000000000009";
export const LEGACY_FIXTURE_SCENARIO_TURNS = {
  transfer: 1,
  boundary: 2,
  terminus: 3,
  direction: 8,
  completed: 15,
} as const;

// Ascending 128-bit-hex searches with item rules over the 135-service bundle,
// proved in tests/unit/real-data-e2e-scenarios.test.ts.
export const PRODUCT_HUB_GAME_SEED = "00000000000000000000000000000009";
export const PRODUCT_ANNOUNCEMENT_GAME_SEED = "0000000000000000000000000000009e";
export const PRODUCT_COMPOSED_GAME_SEED = "0000000000000000000000000000001f";
export const PRODUCT_REVERSE_LANDING_GAME_SEED = "0000000000000000000000000000063a";
export const PRODUCT_REVERSE_LANDING_TURN = 65;
export const PRODUCT_HISTORY_GAME_SEED = "0000000000000000000000000000088f";
export const PRODUCT_UENO_TRANSFER_SEED = "00000000000000000000000000000005";
export const PRODUCT_KORAKUEN_TRANSFER_SEED = "00000000000000000000000000000004";
export const PRODUCT_KORAKUEN_TRANSFER_TURN = 217;
export const PRODUCT_COMPOSED_SCENARIO_TURNS = { forward: 69, reverse: 145 } as const;
export const PRODUCT_HISTORY_SCENARIO_TURNS = { completed: 87 } as const;
/** Legs of the verified full route of the 87-turn clear; pinned by tests/unit/clear-route-real-data.test.ts. */
export const PRODUCT_HISTORY_CLEAR_ROUTE_LEGS = 44;

export const PRODUCT_OEDO_GAME_SEED = "00000000000000000000000000000000";
export const PRODUCT_OEDO_LOTTERY_TURN = 101;

/** First seed that covers Sotetsu, the shortest operator goal, within a dozen turns. */
export const OPERATOR_GOAL_SEED = "00000000000000000000000000000013";
export const OPERATOR_GOAL_SCENARIO_TURNS = { completed: 12 } as const;
