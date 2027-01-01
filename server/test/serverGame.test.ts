/** The app's copy of a game against the server's: they must agree after every message. */
import { describe, expect, it } from "vitest";
import { FIRST_RACE_GOAL_ID, RACE_GOALS } from "../../src/features/multiplayer/raceGoals";
import type { ItemGameState, RailwayNetwork } from "../../src/features/game/engine";
import { restingBoard, ridePath } from "../../src/features/multiplayer/pieces";
import { decisionFor, enterServerGame, reduceServerGame, type ServerGame } from "../../src/features/multiplayer/serverGame";
import type { Decision } from "../../src/features/multiplayer/gameProtocol";
import type { ItemTurnRecord } from "../../src/types/network";
import { attendanceOf, createMatch, ownProgress, submit, viewMatch, type Context, type Match } from "../src/match";
import { gameLineGroups, gameNetwork } from "../src/network";
import { randomDecision, randomFrom } from "./randomPlay";

const IDS = [1, 2, 3];
const SEATS = IDS.map((id) => ({ id, name: `P${id}` }));
function contextOf(goal: string): Context {
  const network = gameNetwork(goal);
  return {
    now: 0, limits: { choose: 20_000, adjust: 10_000, discard: 10_000, display: 8000, idleTurns: Infinity }, network, lineGroups: gameLineGroups(network), connected: new Set(IDS),
  };
}
const context = contextOf(FIRST_RACE_GOAL_ID);
const { network } = context;
const SECTIONS: Record<string, number> = { "yamanote-loop": 30, "osaka-loop": 19, "special-rapid": 114 };
const GAMES: [goal: string, game: number][] = RACE_GOALS.flatMap(({ id }) => (id === FIRST_RACE_GOAL_ID ? [1, 2, 3, 4] : [1, 2]).map((game): [string, number] => [id, game]));

/** Without the generator states, which only the server has. */
function visible(state: ItemGameState) {
  const strip = <T extends { rngSeed: string; rngState: string; itemRngState: string }>({ rngSeed: _a, rngState: _b, itemRngState: _c, ...rest }: T) => rest;
  const { pending, ...game } = strip(state);
  if (pending?.kind === "roll") return { ...game, pending: { ...pending, rngStateAfterRoll: "" as string } };
  if (pending?.kind === "discard") return { ...game, pending: { ...pending, nextItemRngState: "" as string, position: strip(pending.position) } };
  return { ...game, pending };
}

/** A player's state with the finished turns the server keeps in its log. */
function serverState(match: Match, id: number, log: readonly ItemTurnRecord[]): ItemGameState {
  const { state } = match.players.find((player) => player.id === id)!;
  return { ...state, movementHistory: [...log, ...state.movementHistory] };
}

function answerOf(client: ServerGame, decision: Decision, network: RailwayNetwork): Decision | null {
  if (decision.type !== "choose") return decisionFor(client, decision);
  return decisionFor(reduceServerGame(client, { type: "draft", command: decision.command }, network), decision);
}

const PHASES = { choose: "idle", adjust: "awaiting-adjust", discard: "awaiting-discard" } as const;

function expectSame(client: ServerGame, match: Match, id: number, log: readonly ItemTurnRecord[]): void {
  const waiting = match.waiting.includes(id);
  expect(client.session.phase).toBe(match.step !== "over" && waiting ? PHASES[match.step] : "waiting");
  const expected = serverState(match, id, log);
  // A die nobody can change is shown together with its move.
  const hidden = expected.pending?.kind === "roll" && !waiting;
  const shown = client.session.game as ItemGameState;
  expect(visible(shown.pending?.kind === "roll" && !waiting ? { ...shown, pending: null } : shown))
    .toEqual(visible(hidden ? { ...expected, pending: null } : expected));
}

describe("the app's copy of a server game", () => {
  let animations = 0;

  it.each(GAMES)("agrees with the server after every message, and after coming back (%s, game %i)", (goal, game) => {
    const random = randomFrom(game);
    const context = contextOf(goal);
    const { network } = context;
    let match = createMatch(SEATS, goal, `client-${game}`, context);
    const logs = new Map<number, ItemTurnRecord[]>(IDS.map((id) => [id, []]));
    const enter = (id: number, sessionId: number) =>
      enterServerGame({ type: "game", game: viewMatch(match, context), ...ownProgress(match, id, logs.get(id)!) }, id, sessionId, network);
    let clients = IDS.map((id) => enter(id, 1));

    while (match.step !== "over") {
      const id = match.waiting[Math.floor(random() * match.waiting.length)]!;
      const decision = randomDecision(match, id, random);
      expect(answerOf(clients[id - 1]!, decision, network)).toEqual(decision);
      const progress = submit(match, id, decision, context);
      if (!progress.ok) throw new Error(progress.error);
      match = progress.match;
      for (const { playerId, record } of progress.finishedTurn?.records ?? []) logs.get(playerId)!.push(record);
      const { turn, step } = match;
      const message = progress.stepped
        ? { type: "step" as const, game: viewMatch(match, context), records: progress.records, discarded: progress.discarded }
        : { type: "waiting" as const, turn, step, ...attendanceOf(match, context) };
      clients = clients.map((client, index) => {
        const before = client.session;
        let next = reduceServerGame(client, { type: "message", message }, network);
        if (message.type === "step") {
          // The screen first shows where the player was.
          expect(next.session).toMatchObject({ phase: "waiting", game: before.game });
          expect(next.board).toBe(client.board);
          next = reduceServerGame(next, { type: "show-next" }, network);
        }
        const { animation } = next.session;
        if (animation) {
          animations += 1;
          const { record } = progress.records.find(({ playerId }) => playerId === index + 1)!;
          expect(animation.events.flatMap((event) => event.type === "segment-traversed" ? [event.segmentId] : [])).toEqual(record.traversedSegmentIds);
          // What the others see of this move.
          expect(ridePath(record, network, new Map()).map(({ segmentId, fromStationId, toStationId }) => [segmentId, fromStationId, toStationId]))
            .toEqual(animation.events.flatMap((event) => event.type === "segment-traversed" ? [[event.segmentId, event.fromStationId, event.toStationId]] : []));
          next = reduceServerGame(next, { type: "animation-finished", animation }, network);
        }
        expectSame(next, match, index + 1, logs.get(index + 1)!);
        expect(next.board.players).toEqual(restingBoard(viewMatch(match, context)).players);
        if (progress.records.length > 0) expect(next.board).toMatchObject({ before: client.board.players, moves: progress.records });
        return next;
      });
      for (const [index, client] of clients.entries()) {
        const back = enter(index + 1, 2).session;
        expect(back).toMatchObject({ phase: client.session.phase, animation: null, lastMove: client.session.lastMove });
        const [ours, theirs] = [back, client.session].map((session) => {
          const { movementHistory, pending, turn: played, inventory } = visible(session.game as ItemGameState);
          return { movementHistory, pending, played, inventory: pending ? null : inventory };
        });
        if (back.phase === "waiting") expect(ours!.movementHistory).toEqual(theirs!.movementHistory);
        else expect(ours).toEqual(theirs);
      }
    }
    expect(clients.some(({ session }) => session.game.status === "completed")).toBe(true);
    expect(match.ranking![0]).toMatchObject({ rank: 1, cleared: true, coveredSections: SECTIONS[goal] });
  });

  it("showed a move for every turn in those games", () => expect(animations).toBeGreaterThan(100));

  it("catches up when the next step arrives during a move", () => {
    let match = createMatch(SEATS, FIRST_RACE_GOAL_ID, "late", context);
    let client = enterServerGame({ type: "game", game: viewMatch(match, context), ...ownProgress(match, 1, []) }, 1, 1, network);
    const logs: ItemTurnRecord[] = [];
    // Two whole turns arrive without the screen showing or finishing anything.
    while (match.turn < 3) {
      const id = match.waiting[0]!;
      const decision: Decision = match.step === "choose" ? { type: "choose", turn: match.turn, command: { items: [] } }
        : match.step === "adjust" ? { type: "adjust", turn: match.turn, decision: null }
          : { type: "discard", turn: match.turn, instanceId: "unused" };
      const progress = submit(match, id, decision, context);
      if (!progress.ok) throw new Error(progress.error);
      match = progress.match;
      logs.push(...(progress.finishedTurn?.records ?? []).filter(({ playerId }) => playerId === 1).map(({ record }) => record));
      if (progress.stepped) {
        client = reduceServerGame(client, { type: "message", message: {
          type: "step", game: viewMatch(match, context), records: progress.records, discarded: progress.discarded } }, network);
      }
    }
    expect(client.session.game.turn).toBe(1);
    client = reduceServerGame(client, { type: "show-next" }, network);
    expect(client.session.phase).toBe("animating");
    client = reduceServerGame(client, { type: "animation-finished", animation: client.session.animation! }, network);
    expectSame(client, match, 1, logs);
  });

  it("lets an answer be given again after the server refused it", () => {
    const match = createMatch(SEATS, FIRST_RACE_GOAL_ID, "again", context);
    const client = enterServerGame({ type: "game", game: viewMatch(match, context), ...ownProgress(match, 1, []) }, 1, 1, network);
    const decision = decisionFor(client, { type: "choose" })!;
    const sent = reduceServerGame(client, { type: "sent", decision }, network);
    expect(sent.session.phase).toBe("waiting");
    expect(decisionFor(sent, { type: "choose" })).toBeNull();
    expect(decisionFor(reduceServerGame(sent, { type: "refused" }, network), { type: "choose" })).toEqual(decision);
  });

  it("keeps a result on screen when the server sends it again after a broken line", () => {
    let match = createMatch(SEATS, FIRST_RACE_GOAL_ID, "client-1", context);
    const random = randomFrom(1);
    while (match.step !== "over") {
      const id = match.waiting[0]!;
      const result = submit(match, id, randomDecision(match, id, random), context);
      if (!result.ok) throw new Error(result.error);
      match = result.match;
    }
    const message = { type: "game" as const, game: viewMatch(match, context), completedSegmentIds: [], history: [] };
    const shown = enterServerGame(message, 1, 1, network);
    expect(reduceServerGame(shown, { type: "message", message }, network)).toBe(shown);
    // The whole next game can pass while the player is away.
    const next = { ...message, game: { ...message.game, startedAt: message.game.startedAt + 1, turn: 99 } };
    const entered = reduceServerGame(shown, { type: "message", message: next }, network);
    expect(entered.view.turn).toBe(99);
    expect(entered.session.sessionId).toBeGreaterThan(shown.session.sessionId);
  });
});
