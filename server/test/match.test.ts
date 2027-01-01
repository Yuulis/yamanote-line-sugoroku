import { describe, expect, it } from "vitest";
import { FIRST_RACE_GOAL_ID } from "../../src/features/multiplayer/raceGoals";
import {
  createItemGame, playItemTurn, resolveItemDiscard, type ItemTurnCommand, type PreRollItemCommand,
} from "../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import { summarizeGame } from "../../src/features/game/gameSummary";
import type { Decision } from "../../src/features/multiplayer/gameProtocol";
import type { ItemInstance, ItemRollDecision } from "../../src/types/network";
import {
  comeBack, createMatch, expire, finish, giveUp, ownProgress, pause, settleAbsent, submit, viewMatch, type Context, type Match, type Progress,
} from "../src/match";
import { gameLineGroups, gameNetwork } from "../src/network";
import { rankPlayers } from "../../src/features/multiplayer/ranking";
import { randomDecision, randomFrom } from "./randomPlay";

const network = gameNetwork(FIRST_RACE_GOAL_ID);
const LIMITS = { choose: 20_000, adjust: 10_000, discard: 10_000, display: 8_000 };
const IDS = [1, 2, 3, 4];
/** Waits for everybody who is connected, however long they do nothing. */
const contextOf = (connected: readonly number[] = IDS, now = 0, idleTurns = Infinity): Context => ({ now, limits: { ...LIMITS, idleTurns }, network, lineGroups: gameLineGroups(network), connected: new Set(connected) });
/** As in a real game. */
const strictOf = (connected: readonly number[], now = 0): Context => contextOf(connected, now, 2);
const seats = (ids: readonly number[]) => ids.map((id) => ({ id, name: `P${id}` }));

function answer(match: Match, id: number, decision: Decision, context = contextOf()): Progress {
  const result = submit(match, id, decision, context);
  if (!result.ok) throw new Error(result.error);
  return result;
}

/** Play until the game is over, calling back after each answer. */
function play(match: Match, random: () => number, onProgress: (progress: Progress, id: number, decision: Decision) => void): Match {
  let current = match;
  while (current.step !== "over") {
    const id = current.waiting[Math.floor(random() * current.waiting.length)]!;
    const decision = randomDecision(current, id, random);
    const progress = answer(current, id, decision);
    onProgress(progress, id, decision);
    current = progress.match;
  }
  return current;
}

const none = (match: Match): Decision => ({ type: "choose", turn: match.turn, command: { items: [] } });

/** A match whose players hold the given tickets. */
function matchWith(inventories: Record<number, ItemInstance[]>, ids = [1, 2]): Match {
  const match = createMatch(seats(ids), FIRST_RACE_GOAL_ID, "seed", contextOf(ids));
  return { ...match, players: match.players.map((player) => ({ ...player, state: { ...player.state, inventory: inventories[player.id] ?? [] } })) };
}

describe("a whole game", () => {
  let chosenDiscards = 0;

  it.each(Array.from({ length: 12 }, (_, index) => index + 1))("gives the results of the single-player engine (game %i)", (game) => {
    const solo = new Map(IDS.map((id) => [id, createItemGame(ITEM_GAME_CONFIG, `game-${game}:${id}`, network)]));
    const answers = new Map<number, { command?: ItemTurnCommand; adjustment?: ItemRollDecision | null; discardedInstanceId?: string }>();
    const over = play(createMatch(seats(IDS), FIRST_RACE_GOAL_ID, `game-${game}`, contextOf()), randomFrom(game), ({ finishedTurn, match: progressed }, id, decision) => {
      if (decision.type === "choose") answers.set(id, { command: decision.command });
      if (decision.type === "adjust") answers.set(id, { ...answers.get(id), adjustment: decision.decision });
      if (decision.type === "discard") answers.set(id, { ...answers.get(id), discardedInstanceId: decision.instanceId });
      if (!finishedTurn) return;
      const isLast = progressed.step === "over";
      for (const { playerId, record } of finishedTurn.records) {
        const answered = answers.get(playerId)!;
        if (answered.discardedInstanceId !== undefined) chosenDiscards += 1;
        // Only the last turn gives up the new ticket without asking.
        let next = playItemTurn(solo.get(playerId)!, answered, network).state;
        if (isLast && next.pending?.kind === "discard") next = resolveItemDiscard(next, next.pending.item.id).state;
        solo.set(playerId, next);
        expect(record).toEqual(solo.get(playerId)!.movementHistory.at(-1));
      }
      answers.clear();
    });
    for (const { id, state } of over.players) expect({ ...state, movementHistory: [] }).toEqual({ ...solo.get(id)!, movementHistory: [] });
    // The clear screen counts the same transfers.
    const transfers = IDS.map((id) => [id, summarizeGame(solo.get(id)!, gameLineGroups(network)).transfers]);
    expect(viewMatch(over, contextOf()).players.map((player) => [player.id, player.transfers])).toEqual(transfers);
    expect(Object.fromEntries(over.ranking!.map((entry) => [entry.playerId, entry.transfers]))).toEqual(Object.fromEntries(transfers));
    expect(over.ranking!.some((entry) => entry.cleared)).toBe(true);
    expect(over.deadline).toBeNull();
  });

  it("covered chosen discards in those games", () => {
    expect(chosenDiscards).toBeGreaterThan(20);
  });

  it("sends every move once and never a seed or a generator state", () => {
    const secrets = new Set<string>(["secret-seed"]);
    const sent: string[] = [];
    const moves = new Map<number, number[]>(IDS.map((id) => [id, []]));
    const keep = (match: Match) => {
      for (const { state } of match.players) {
        for (const secret of [state.rngSeed, state.rngState, state.itemRngState]) secrets.add(secret);
        if (state.pending?.kind === "roll") secrets.add(state.pending.rngStateAfterRoll);
        if (state.pending?.kind === "discard") {
          for (const secret of [state.pending.nextItemRngState, state.pending.position.rngState, state.pending.position.itemRngState]) secrets.add(secret);
        }
      }
      sent.push(JSON.stringify([viewMatch(match, contextOf()), ...match.players.map(({ id }) => ownProgress(match, id, []))]));
    };
    const match = createMatch(seats(IDS), FIRST_RACE_GOAL_ID, "secret-seed", contextOf());
    keep(match);
    const over = play(match, randomFrom(9), (progress) => {
      keep(progress.match);
      sent.push(JSON.stringify([progress.records, progress.discarded, progress.finishedTurn]));
      for (const { playerId, record } of progress.records) moves.get(playerId)!.push(record.turn);
    });
    const text = sent.join("\n");
    expect(secrets.size).toBeGreaterThan(50);
    expect([...secrets].filter((secret) => text.includes(secret))).toEqual([]);
    expect(text).not.toMatch(/rng|seed/i);
    for (const turns of moves.values()) expect(turns).toEqual(Array.from({ length: over.turn }, (_, index) => index + 1));
  });
});

describe("answers", () => {
  it("moves nobody until everybody has answered", () => {
    const match = createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, "seed", contextOf([1, 2]));
    const first = answer(match, 1, none(match), contextOf([1, 2]));
    expect(first).toMatchObject({ stepped: false, records: [], match: { turn: 1, step: "choose", waiting: [2] } });
    const second = answer(first.match, 2, none(match), contextOf([1, 2]));
    expect(second.stepped).toBe(true);
    expect(second.records.map(({ playerId }) => playerId)).toEqual([1, 2]);
  });

  it("refuses a second answer, an old turn and another step", () => {
    const match = createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, "seed", contextOf([1, 2]));
    const { match: waiting } = answer(match, 1, none(match), contextOf([1, 2]));
    const refused = { ok: false, error: "stale-decision" };
    expect(submit(waiting, 1, none(match), contextOf([1, 2]))).toEqual(refused);
    expect(submit(waiting, 2, { ...none(match), turn: 0 }, contextOf([1, 2]))).toEqual(refused);
    expect(submit(waiting, 2, { type: "adjust", turn: 1, decision: null }, contextOf([1, 2]))).toEqual(refused);
    expect(submit(waiting, 9, none(match), contextOf([1, 2]))).toEqual(refused);
  });

  it("refuses tickets of others and wrong kinds, and lets the player try again", () => {
    const match = matchWith({ 1: [{ id: "item-1", kind: "double" }] });
    const use = (id: number, item: PreRollItemCommand) => submit(match, id, { type: "choose", turn: 1, command: { items: [item] } }, contextOf([1, 2]));
    expect(use(2, { kind: "double", instanceId: "item-1" })).toEqual({ ok: false, error: "illegal-decision" });
    expect(use(1, { kind: "rapid", instanceId: "item-1" })).toEqual({ ok: false, error: "illegal-decision" });
    expect(use(1, { kind: "double", instanceId: "item-1" })).toMatchObject({ ok: true });
  });

  it("asks only holders of a fitting ticket after the roll, and refuses a wrong size", () => {
    const start = matchWith({ 1: [{ id: "item-1", kind: "roll-adjust-2" }], 2: [{ id: "item-1", kind: "local" }] });
    const local: Decision = { type: "choose", turn: 1, command: { items: [{ kind: "local", instanceId: "item-1" }] } };
    const { match, records } = answer(answer(start, 2, local, contextOf([1, 2])).match, 1, none(start), contextOf([1, 2]));
    expect(match).toMatchObject({ step: "adjust", waiting: [1], deadline: LIMITS.adjust });
    expect(records).toEqual([]);
    // The player without a die has not moved yet: everybody moves together.
    expect(viewMatch(match, contextOf()).players[1]).toMatchObject({ stationId: "shimbashi", roll: null });
    const adjust = (delta: 1 | 2) => submit(match, 1, { type: "adjust", turn: 1, decision: { instanceId: "item-1", delta } }, contextOf([1, 2]));
    expect(adjust(1)).toEqual({ ok: false, error: "illegal-decision" });
    expect(adjust(2)).toMatchObject({ ok: true, records: [{ playerId: 1, record: { adjustment: { delta: 2 } } }, { playerId: 2, record: { kind: "local" } }] });
  });
});

it("shows nobody a discarded ticket before everybody has chosen", () => {
  const full: ItemInstance[] = [{ id: "a", kind: "delay-certificate" }, { id: "b", kind: "delay-certificate" }, { id: "c", kind: "delay-certificate" }];
  let match = matchWith({ 1: full, 2: full });
  while (!(match.step === "discard" && match.waiting.length === 2)) match = expire(match, contextOf([1, 2])).match;
  const before = viewMatch(match, contextOf()).players;
  const { match: half } = answer(match, 1, { type: "discard", turn: match.turn, instanceId: "a" }, contextOf([1, 2]));
  expect(viewMatch(half, contextOf()).players).toEqual(before);
  const { discarded } = answer(half, 2, { type: "discard", turn: match.turn, instanceId: "b" }, contextOf([1, 2]));
  expect(discarded).toEqual([{ playerId: 1, instanceId: "a" }, { playerId: 2, instanceId: "b" }]);
});

describe("time limits", () => {
  it("refuses an answer from the deadline on", () => {
    const match = createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, "seed", contextOf([1, 2]));
    expect(submit(match, 1, none(match), contextOf([1, 2], LIMITS.choose - 1)).ok).toBe(true);
    expect(submit(match, 1, none(match), contextOf([1, 2], LIMITS.choose))).toEqual({ ok: false, error: "stale-decision" });
  });

  it("rolls without a ticket and adds time to watch the move", () => {
    const match = matchWith({ 1: [{ id: "item-1", kind: "double" }] });
    const progress = expire(match, contextOf([1, 2], 20_000));
    expect(progress.records.map(({ record }) => record.command.items)).toEqual([[], []]);
    expect(progress.match.players[0]!.state.inventory).toContainEqual({ id: "item-1", kind: "double" });
    expect(progress.match.deadline).toBe(20_000 + LIMITS[progress.match.step as "choose" | "discard"] + LIMITS.display);
  });

  it("keeps the die and gives up the new ticket", () => {
    const full: ItemInstance[] = [{ id: "a", kind: "roll-adjust" }, { id: "b", kind: "reroll" }, { id: "c", kind: "double" }];
    let match = matchWith({ 1: full, 2: full });
    const steps = new Set<string>();
    for (let i = 0; i < 60 && match.step !== "over"; i += 1) {
      steps.add(match.step);
      const before = match;
      const progress = expire(match, contextOf([1, 2]));
      match = progress.match;
      if (before.step === "adjust") for (const { record } of progress.records) expect(record.adjustment).toBeNull();
      if (before.step === "discard") {
        expect(progress.discarded.map(({ playerId }) => playerId)).toEqual(expect.arrayContaining(before.waiting));
        // The move was sent before; it must not be shown twice.
        expect(progress.records).toEqual([]);
        expect(progress.match.deadline).toBe(LIMITS.choose);
      }
    }
    expect([...steps].sort()).toEqual(["adjust", "choose", "discard"]);
    for (const { state } of match.players) expect(state.inventory).toEqual(full);
  });
});

describe("absent players", () => {
  it("does not wait for them", () => {
    const match = createMatch(seats([1, 2, 3]), FIRST_RACE_GOAL_ID, "seed", contextOf([1, 2]));
    const first = answer(match, 1, none(match), contextOf([1, 2]));
    expect(first.stepped).toBe(false);
    expect(answer(first.match, 2, none(match), contextOf([1, 2])).records).toHaveLength(3);
    // The last one to answer disconnects instead.
    expect(settleAbsent(first.match, contextOf([1])).records).toHaveLength(3);
  });

  it("skips a decision only an absent player has", () => {
    const start = matchWith({ 2: [{ id: "item-1", kind: "reroll" }] });
    const { match, records } = answer(start, 1, none(start), contextOf([1]));
    expect(records).toHaveLength(2);
    expect(match).toMatchObject({ turn: 2, step: "choose" });
  });

  it("stands still while nobody is connected, then gives the full time again", () => {
    const match = createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, "seed", contextOf([1, 2]));
    expect(settleAbsent(match, contextOf([])).stepped).toBe(false);
    const paused = pause(match);
    expect(viewMatch(paused, contextOf()).remainingMs).toBeNull();
    expect(comeBack(paused, 1, contextOf([1], 50_000))).toMatchObject({ stepped: false, match: { deadline: 50_000 + LIMITS.choose } });
  });

  it("changes nothing without a reason", () => {
    const match = createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, "seed", contextOf([1, 2]));
    expect(comeBack(match, 1, contextOf([1, 2])).match).toBe(match);
    expect(settleAbsent(match, contextOf([1, 2])).match).toBe(match);
  });
});

/** The others answer, one of them runs into the time limit. */
function withoutAnswerOf(silent: number, start: Match, turns: number, ids = [1, 2, 3]): Match {
  let match = start;
  for (const { turn } = match; match.turn < turn + turns && match.step !== "over";) {
    const next = match.waiting.find((id) => id !== silent);
    match = next === undefined ? expire(match, strictOf(ids)).match
      : answer(match, next, match.step === "choose" ? none(match) : randomDecision(match, next, randomFrom(1)), strictOf(ids)).match;
  }
  return match;
}

describe("players who do nothing", () => {
  const start = () => createMatch(seats([1, 2, 3]), FIRST_RACE_GOAL_ID, "idle", strictOf([1, 2, 3]));

  it("are waited for in two turns, and not in the third", () => {
    const once = withoutAnswerOf(3, start(), 1);
    expect(viewMatch(once, strictOf([1, 2, 3])).idle).toEqual([]);
    const twice = withoutAnswerOf(3, once, 1);
    expect(viewMatch(twice, strictOf([1, 2, 3]))).toMatchObject({ turn: 3, step: "choose", idle: [3], waiting: [1, 2, 3] });
    const first = answer(twice, 1, none(twice), strictOf([1, 2, 3]));
    expect(answer(first.match, 2, none(twice), strictOf([1, 2, 3])).records).toHaveLength(3);
  });

  it("are waited for again after any answer, or once they say so", () => {
    const idle = withoutAnswerOf(3, start(), 2);
    const answered = answer(idle, 3, none(idle), strictOf([1, 2, 3])).match;
    const back = comeBack(idle, 3, strictOf([1, 2, 3]));
    for (const match of [answered, back.match]) expect(viewMatch(match, strictOf([1, 2, 3])).idle).toEqual([]);
    expect(back).toMatchObject({ stepped: false, match: { deadline: idle.deadline } });
    const rest = answer(answer(back.match, 1, none(idle), strictOf([1, 2, 3])).match, 2, none(idle), strictOf([1, 2, 3]));
    expect(rest).toMatchObject({ stepped: false, match: { waiting: [3] } });
  });

  it("count a missed turn only while they are connected", () => {
    let match = start();
    for (let turn = 0; turn < 4; turn += 1) match = withoutAnswerOf(3, match, 1, [1, 2]);
    expect(viewMatch(match, strictOf([1, 2, 3])).idle).toEqual([]);
  });

  it("stop the game when nobody else is there, until one of them returns", () => {
    let match = createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, "idle", strictOf([1, 2]));
    while (match.turn < 3) match = expire(match, strictOf([1, 2], 1000)).match;
    expect(viewMatch(match, strictOf([1, 2]))).toMatchObject({ idle: [1, 2], remainingMs: null, step: "choose" });
    expect(settleAbsent(match, strictOf([1])).match).toBe(match);
    expect(comeBack(match, 2, strictOf([1, 2], 90_000)).match).toMatchObject({ turn: 3, deadline: 90_000 + LIMITS.choose });
    // An answer brings a player back too, and the other one is not waited for.
    expect(answer(match, 1, none(match), strictOf([1, 2])).records).toHaveLength(2);
  });

  it("stop the game when the last attentive player loses the line", () => {
    const idle = withoutAnswerOf(3, start(), 2);
    expect(settleAbsent(idle, strictOf([3]))).toMatchObject({ stepped: false, match: { deadline: null, turn: 3 } });
  });
});

describe("players who leave", () => {
  const all = contextOf([1, 2, 3]);
  const rest = contextOf([1, 2]);

  it("stay where they are, rank last, and the others play on", () => {
    let match = createMatch(seats([1, 2, 3]), FIRST_RACE_GOAL_ID, "leave", all);
    while (match.turn < 6) match = expire(match, all).match;
    const { stationId, coveredSections } = viewMatch(match, all).players[2]!;
    match = giveUp(match, 3, rest).match;
    expect(viewMatch(match, rest)).toMatchObject({ gone: [3], waiting: [1, 2] });
    while (match.step !== "over") {
      const progress = expire(match, rest);
      for (const list of [progress.records, progress.discarded, progress.finishedTurn?.records ?? []]) {
        expect(list.map(({ playerId }) => playerId)).not.toContain(3);
      }
      match = progress.match;
    }
    expect(viewMatch(match, rest).players[2]).toMatchObject({ stationId, coveredSections, roll: null });
    expect(match.ranking!.map(({ playerId, gone }) => [playerId, gone]).at(-1)).toEqual([3, true]);
  });

  it("no longer hold up the turn", () => {
    const start = createMatch(seats([1, 2, 3]), FIRST_RACE_GOAL_ID, "leave", all);
    const waiting = answer(answer(start, 1, none(start), all).match, 2, none(start), all).match;
    const progress = giveUp(waiting, 3, rest);
    expect(progress.records.map(({ playerId }) => playerId)).toEqual([1, 2]);
    expect(progress.match).toMatchObject({ turn: 2, waiting: [1, 2] });
  });

  it("leave a die on the table behind", () => {
    const start = matchWith({ 1: [{ id: "item-1", kind: "reroll" }], 2: [{ id: "item-1", kind: "reroll" }] }, [1, 2, 3]);
    const rolled = [1, 2, 3].reduce((match, id) => answer(match, id, none(match), all).match, start);
    expect(rolled).toMatchObject({ step: "adjust", waiting: [1, 2] });
    const { match } = giveUp(rolled, 2, contextOf([1, 3]));
    expect(viewMatch(match, all)).toMatchObject({ step: "adjust", waiting: [1] });
    expect(viewMatch(match, all).players[1]).toMatchObject({ roll: null, stationId: "shimbashi" });
    expect(expire(match, contextOf([1, 3])).records.map(({ playerId }) => playerId)).toEqual([1, 3]);
  });

  it("have still made a move that was shown", () => {
    const full: ItemInstance[] = [{ id: "a", kind: "delay-certificate" }, { id: "b", kind: "delay-certificate" }, { id: "c", kind: "delay-certificate" }];
    let match = matchWith({ 1: full, 2: full });
    while (!(match.step === "discard" && match.waiting.length === 2)) match = expire(match, contextOf([1, 2])).match;
    const { stationId } = viewMatch(match, contextOf([1, 2])).players[1]!;
    const left = giveUp(match, 2, contextOf([1]));
    expect(left).toMatchObject({ stepped: false, match: { waiting: [1] } });
    const done = expire(left.match, contextOf([1]));
    expect(done.finishedTurn!.records.map(({ playerId }) => playerId)).toEqual([1, 2]);
    expect(viewMatch(done.match, contextOf([1, 2])).players[1]).toMatchObject({ stationId, overflow: null });
  });
});

describe("the last one left", () => {
  const alone = contextOf([1]);
  const leftAlone = (match: Match): Match => giveUp(match, 2, alone).match;

  it("may end the game, and nobody else may", () => {
    const start = createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, "last", contextOf([1, 2]));
    expect(finish(start, 1, contextOf([1, 2]))).toEqual({ ok: false, error: "stale-decision" });
    const match = leftAlone(start);
    expect(finish(match, 2, alone)).toEqual({ ok: false, error: "stale-decision" });
    const played = answer(match, 1, none(match), alone).match;
    const finished = finish(played, 1, alone);
    if (!finished.ok) throw new Error(finished.error);
    // The turn that has only begun does not count.
    expect(finished).toMatchObject({ stepped: true, records: [], match: { step: "over", turn: played.step === "discard" ? 1 : played.turn - 1, deadline: null, waiting: [] } });
    expect(finished.match.ranking).toMatchObject([{ playerId: 1, rank: 1, cleared: false, gone: false }, { playerId: 2, rank: 2, gone: true }]);
    expect(finish(finished.match, 1, alone)).toEqual({ ok: false, error: "stale-decision" });
  });

  it("keeps the last move when a ticket is still to be given up", () => {
    const full: ItemInstance[] = [{ id: "a", kind: "delay-certificate" }, { id: "b", kind: "delay-certificate" }, { id: "c", kind: "delay-certificate" }];
    let match = leftAlone(matchWith({ 1: full }));
    while (match.step !== "discard") match = expire(match, alone).match;
    const { turn } = match;
    const finished = finish(match, 1, alone);
    expect(finished).toMatchObject({ ok: true, match: { turn, step: "over" }, finishedTurn: { turn }, discarded: [{ playerId: 1 }] });
  });

  it("can also play on to the goal", () => {
    let match = leftAlone(createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, "last", contextOf([1, 2])));
    while (match.step !== "over") match = expire(match, alone).match;
    expect(match.ranking).toMatchObject([{ playerId: 1, cleared: true }, { playerId: 2, gone: true }]);
  });
});

it("ends without asking for a discard in the last turn", () => {
  const nearGoal = (match: Match): Match => {
    const { state } = match.players[0]!;
    const ring = network.servicesById.get("jr-yamanote")!.stationIds;
    const last = ring[(ring.indexOf("shimbashi") - 1 + ring.length) % ring.length]!;
    const completedSegmentIds = [...network.segmentsById.values()]
      .filter((segment) => segment.serviceId === "jr-yamanote" && segment.from !== last).map((segment) => segment.id);
    const near = { ...match.players[0]!, state: { ...state, currentStationId: last, completedSegmentIds } };
    return { ...match, players: [near, ...match.players.slice(1)] };
  };
  const full: ItemInstance[] = [{ id: "a", kind: "delay-certificate" }, { id: "b", kind: "double" }, { id: "c", kind: "double" }];
  let discards = 0;
  for (let game = 0; game < 30; game += 1) {
    const match = { ...nearGoal(createMatch(seats([1, 2]), FIRST_RACE_GOAL_ID, `end-${game}`, contextOf([1, 2]))) };
    match.players = match.players.map((player) => player.id === 2 ? { ...player, state: { ...player.state, inventory: full } } : player);
    const progress = expire(match, contextOf([1, 2]));
    expect(progress.match).toMatchObject({ step: "over", waiting: [], deadline: null });
    expect(progress.match.ranking).toMatchObject([{ playerId: 1, rank: 1, cleared: true, coveredSections: 30 }, { playerId: 2, rank: 2, cleared: false }]);
    discards += progress.discarded.length;
  }
  expect(discards).toBeGreaterThan(0);
});

describe("rankPlayers", () => {
  const result = (playerId: number, coveredSections: number, cleared = false, transfers = 0) => ({ playerId, coveredSections, cleared, transfers, gone: false });

  it("shares ranks and skips the places of a tie", () => {
    expect(rankPlayers([result(1, 5), result(2, 12), result(3, 30, true), result(4, 12)]).map(({ playerId, rank }) => [playerId, rank]))
      .toEqual([[3, 1], [2, 2], [4, 2], [1, 4]]);
  });

  it("puts everybody who finished in the last turn first, and full coverage without a finish below", () => {
    expect(rankPlayers([result(1, 30), result(2, 30, true), result(3, 30, true)]).map(({ playerId, rank }) => [playerId, rank]))
      .toEqual([[2, 1], [3, 1], [1, 3]]);
  });

  it("puts whoever left below everybody who stayed, however far they came", () => {
    expect(rankPlayers([{ ...result(1, 29), gone: true }, result(2, 3), { ...result(3, 12), gone: true }]).map(({ playerId, rank }) => [playerId, rank]))
      .toEqual([[2, 1], [1, 2], [3, 3]]);
  });

  it("lets fewer transfers win a draw, and only a draw", () => {
    const ranks = (...results: ReturnType<typeof result>[]) => rankPlayers(results).map(({ playerId, rank }) => [playerId, rank]);
    expect(ranks(result(1, 30, true, 11), result(2, 30, true, 9))).toEqual([[2, 1], [1, 2]]);
    expect(ranks(result(1, 12, false, 4), result(2, 12, false, 3), result(3, 12, false, 4), result(4, 11, false, 0))).toEqual([[2, 1], [1, 2], [3, 2], [4, 4]]);
  });
});
