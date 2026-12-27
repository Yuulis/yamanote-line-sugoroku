// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RollAdjustment } from "../../src/features/game/components/RollAdjustment";
import { diceStampLabels } from "../../src/features/game/components/DiceTumble";
import { turnMomentDiceModel } from "../../src/features/game/components/TurnMomentHost";
import {
  INITIAL_TURN_MOMENTS_STATE, buildTurnRevealStages, turnMomentsReducer, type TurnMomentObservation, type TurnMomentsState,
} from "../../src/features/game/animation/turnMoments";
import { captureTurnPresentationPolicy } from "../../src/features/game/animation/turnMomentPolicy";
import { mapSavedRecord } from "../../src/features/game/clearResult";
import { buildRailwayNetwork } from "../../src/features/game/engine";
import { ITEM_GAME_CONFIG } from "../../src/features/game/gameConfig";
import type { PresentationLevel } from "../../src/features/game/gameSettings";
import type { GameAction, GameSession } from "../../src/features/game/gameSession";
import { buildHistoryRow } from "../../src/features/game/historyRows";
import { compactRollFor, compactRollText } from "../../src/features/game/hudPresentation";
import { itemHint } from "../../src/features/game/itemPresentation";
import { createItemSession, itemActionIdentity, itemSessionView, reduceItemSession } from "../../src/features/game/itemSession";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { itemHistoryText, itemTurnAnnouncement } from "../../src/features/game/presentation";
import { turnLogRoll } from "../../src/features/game/turnLog";
import { turnResultFaceText, turnResultItemChips } from "../../src/features/game/turnResultCard";
import type { BeneficialItemKind, ItemGameState, ItemTurnRecord } from "../../src/types/network";
import { M_LINE, M_LOOP, multiConfig, multiServiceInput } from "./fixtures/multiService";
import { dispatchReactEvent, mountReact, type MountedReact } from "./helpers/reactDom";

const network = buildRailwayNetwork(multiServiceInput());
const presentation = createPresentationResolver(network);
const mounted: MountedReact[] = [];
beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "show", { configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true,
    value(this: HTMLDialogElement) { this.removeAttribute("open"); } });
});
afterEach(() => mounted.splice(0).forEach((mount) => mount.cleanup()));

const click = (element: Element) => dispatchReactEvent(element, new MouseEvent("click", { bubbles: true }));

/** On the line at x: one stop to b, so no die can finish the short loop. */
function sessionHolding(...kinds: BeneficialItemKind[]): GameSession {
  const config = { ...multiConfig(), rulesetVersion: "test-ticket-screens",
    itemPolicy: { ...ITEM_GAME_CONFIG.itemPolicy!, dropChancePerMille: 0 } };
  const session = createItemSession(config, "screens", network, 1);
  const game = session.game as ItemGameState;
  return { ...session, game: { ...game, currentStationId: "x", currentServiceId: M_LINE,
    inventory: kinds.map((kind, index) => ({ id: `item-${index + 1}`, kind })) } };
}
function step(session: GameSession, action: Record<string, unknown>): GameSession {
  return reduceItemSession(session, { ...itemActionIdentity(session), ...action } as unknown as GameAction, network);
}
const saved = (session: GameSession) => step(session, { type: "item-save-attempted" });
function revealed(...kinds: BeneficialItemKind[]): GameSession {
  return saved(step(sessionHolding(...kinds), { type: "item-commit" }));
}
function rerolled(): GameSession {
  return saved(step(revealed("reroll"), { type: "item-adjust", decision: { instanceId: "item-1", reroll: true } }));
}
function localRide(): GameSession {
  return saved(step(step(sessionHolding("local"), { type: "item-draft", command: { items: [{ kind: "local", instanceId: "item-1" }] } }),
    { type: "item-commit" }));
}
const recordOf = (session: GameSession) => session.game.movementHistory.at(-1) as ItemTurnRecord;

describe("roll decision", () => {
  it("opens for a reroll ticket alone and offers no adjustment", () => {
    const session = revealed("reroll");
    expect(session.phase).toBe("awaiting-adjust");
    const view = itemSessionView(session, network)!;
    expect(view.decision).toMatchObject({ kind: "adjust", choices: [], rerollInstanceId: "item-1" });
    expect(view.usableItems[0]).toMatchObject({ usable: true, reason: null });
    expect(itemTurnAnnouncement(session, view, 0, 5, network)).toMatch(/^出目は\dです。振り直すか、そのまま続けるか選んでください。$/);
  });

  it("does not stop the turn for a ticket that is not used after the roll", () => {
    const session = revealed("local", "transfer-guide");
    expect(session.phase).toBe("resolving");
    expect(saved(session).phase).toBe("animating");
  });

  it("keeps an unanswered reroll decision when the save is opened again", () => {
    const game = revealed("reroll").game as ItemGameState;
    expect(createItemSession(game.config, "screens", network, 2, game).phase).toBe("awaiting-adjust");
  });

  it("asks to reroll and sends the held ticket", () => {
    const onContinue = vi.fn();
    const mount = mountReact(createElement(RollAdjustment, { onContinue, decision: { kind: "adjust", turn: 1, rawRoll: 2,
      resolvedRide: { serviceId: M_LINE, direction: 1 }, choices: [], rerollInstanceId: "item-9", canContinue: true } }));
    mounted.push(mount);
    expect(mount.container.querySelector("h2")?.textContent).toBe("振り直しますか？");
    expect([...mount.container.querySelectorAll("input")].map((input) => input.getAttribute("aria-label")))
      .toEqual(["そのまま：出目 2、2マス進む", "振り直す：サイコロをもう一度振る"]);
    click(mount.container.querySelector("input[value='reroll']")!);
    const button = mount.container.querySelector(".button-primary")!;
    expect(button.textContent).toBe("振り直す");
    click(button);
    expect(onContinue).toHaveBeenCalledWith({ instanceId: "item-9", reroll: true });
  });

  it("offers both kinds of ticket together, in two rows from five choices", () => {
    const decision = { kind: "adjust" as const, turn: 1, rawRoll: 4, resolvedRide: { serviceId: M_LINE, direction: 1 as const },
      canContinue: true as const, rerollInstanceId: "item-9" };
    const one = mountReact(createElement(RollAdjustment, { onContinue: vi.fn(), decision: { ...decision,
      choices: [{ delta: -1, instanceId: "a" }, { delta: 1, instanceId: "a" }] } }));
    const two = mountReact(createElement(RollAdjustment, { onContinue: vi.fn(), decision: { ...decision,
      choices: [{ delta: -2, instanceId: "b" }, { delta: -1, instanceId: "a" }, { delta: 1, instanceId: "a" }, { delta: 2, instanceId: "b" }] } }));
    mounted.push(one, two);
    expect(one.container.querySelector("h2")?.textContent).toBe("出目を変えますか？");
    expect(one.container.querySelector("fieldset")?.className).not.toContain("two-rows");
    expect(two.container.querySelector("fieldset")?.className).toContain("two-rows");
  });
});

describe("a reroll in the results", () => {
  it("names both dice, and never calls the second one a delay", () => {
    const session = rerolled();
    const record = recordOf(session);
    if (record.kind !== "item-ride" || !record.reroll) throw new Error("Expected a reroll");
    const [first, second] = [record.rawRoll, record.reroll.roll];
    expect(turnLogRoll(session.lastMove)).toEqual({ faces: [first, second], modifier: "振り直し", note: "" });
    expect(compactRollText(compactRollFor(session.lastMove))).toBe(`${second}マス 振り直し`);
    expect(buildHistoryRow(record, network, presentation)).toMatchObject({
      rollText: `出目${first}→${second}・振り直し`, otherEffectText: "" });
    expect(turnResultItemChips(session.lastMove!, 1, network, presentation)[0]).toMatchObject({
      label: `振り直し ${first} → ${second}`, text: `振り直し券を使いました（出目${first} → ${second}）` });
    expect(itemHistoryText(record, network)).toContain(`出目${first} → 振り直して${second}`);
  });

  it("shows both dice even when the second repeats the first", () => {
    const session = rerolled();
    const record = recordOf(session);
    if (record.kind !== "item-ride") throw new Error("Expected a ride");
    const same = { ...record, rawRoll: 4, effectiveFace: 4, reroll: { instanceId: "item-1", roll: 4 } };
    expect(turnLogRoll({ ...session.lastMove!, roll: 4, itemRecord: same }).faces).toEqual([4, 4]);
    expect(buildHistoryRow(same, network, presentation).rollText).toBe("出目4→4・振り直し");
  });
});

describe("a local ride in the results", () => {
  it("is worded as 各停, not as a deadhead or a roll", () => {
    const session = localRide();
    const record = recordOf(session);
    expect(record.kind).toBe("local");
    expect(turnLogRoll(session.lastMove)).toEqual({ faces: [], modifier: null, note: "各停（サイコロなし）" });
    expect(turnResultFaceText(session.lastMove!)).toBe("各停");
    expect(compactRollText(compactRollFor(session.lastMove))).toBe("各停（サイコロなし）");
    expect(buildHistoryRow(record, network, presentation)).toMatchObject({ kind: "local", rollText: "各停", otherEffectText: "各停" });
    expect(itemHistoryText(record, network)).not.toMatch(/出目|回送/);
    const text = itemTurnAnnouncement(session, itemSessionView(session, network)!, 0, 5, network);
    expect(text).toContain("各停で1駅進みます");
    expect(diceStampLabels(record)).toEqual([]);
  });

  it("is a drawable ride on the clear screen", () => {
    const game = localRide().game as ItemGameState;
    const traversal = mapSavedRecord(recordOf(localRide()), 0, "x", { game, network, presentation } as never);
    expect(traversal).toMatchObject({ kind: "ride" });
  });
});

describe("turn presentation", () => {
  const origin = { stationId: "x", ride: { serviceId: M_LINE, direction: 1 as const }, completedSegmentIds: [], turn: 0,
    itemView: itemSessionView(sessionHolding(), network)!, previousLastMove: null };
  const policy = captureTurnPresentationPolicy({ speedId: "normal", presentationLevel: "all" });
  const begin = (level: PresentationLevel = "all") => turnMomentsReducer(INITIAL_TURN_MOMENTS_STATE, { type: "begin", sessionId: 1, turn: 0,
    decisionRevision: 0, origin, policy: captureTurnPresentationPolicy({ speedId: "normal", presentationLevel: level }) });
  const observe = (state: TurnMomentsState, facts: Partial<TurnMomentObservation>) => turnMomentsReducer(state, { type: "observe",
    sessionId: 1, facts: { decision: null, record: null, movementEvents: [], targetServiceId: M_LOOP, ...facts } });
  const advance = (state: TurnMomentsState) => turnMomentsReducer(state,
    { type: "advance", key: state.attempt!.key, expectedStage: state.attempt!.stage });

  it("tumbles a second die after a reroll, then moves without a stamp", () => {
    const record = recordOf(rerolled());
    if (record.kind !== "item-ride") throw new Error("Expected a ride");
    const first = observe(begin(), { decision: itemSessionView(revealed("reroll"), network)!.decision });
    expect(first.attempt).toMatchObject({ stage: "tumble", rawRoll: record.rawRoll });
    const waiting = advance(first);
    expect(waiting.attempt?.stage).toBe("awaiting-adjust");
    const second = observe(waiting, { record });
    expect(second.attempt).toMatchObject({ stage: "tumble", rawRoll: record.reroll!.roll });
    expect(turnMomentDiceModel(second.attempt, record, false)?.rawRoll).toBe(record.reroll!.roll);
    expect(observe(second, { record }).attempt?.stage).toBe("tumble");
    expect(advance(second).attempt?.stage).toBe("released");
  });

  it("moves at once after a reroll when the dice animation is off", () => {
    const waiting = observe(begin("none"), { decision: itemSessionView(revealed("reroll"), network)!.decision });
    expect(waiting.attempt?.stage).toBe("awaiting-adjust");
    expect(observe(waiting, { record: recordOf(rerolled()) }).attempt?.stage).toBe("released");
  });

  it("releases a local ride at once and still presents its lottery", () => {
    const record = recordOf(localRide());
    expect(observe(begin(), { record }).attempt).toMatchObject({ stage: "released", rawRoll: null, motionOmitted: false });
    const stages = buildTurnRevealStages({ record, restored: false, omitted: false, newlyCompletedTargetSegmentIds: [],
      hasRenderableNewTargetSegments: false }, policy);
    expect(stages.map(({ key }) => key)).toContain("lottery-flip");
  });
});

describe("hints", () => {
  it("names the next stop for 各停券 and warns when 乗換案内 cannot pay off", () => {
    const view = itemSessionView(sessionHolding("local", "transfer-guide"), network)!;
    expect(view.hints).toMatchObject({ localStopId: "b", transferGuide: "reachable" });
    expect(itemHint("local", view.hints, (id) => `駅${id}`)).toEqual({ text: "次の駅は駅bです", caution: false });
    expect(itemHint("transfer-guide", view.hints)).toBeNull();
    expect(itemHint("transfer-guide", { ...view.hints, transferGuide: "out-of-reach" })?.caution).toBe(true);
    const suspended = sessionHolding("transfer-guide");
    const game = suspended.game as ItemGameState;
    const blocked = { ...suspended, game: { ...game, effects: { ...game.effects,
      suspensions: [{ serviceId: M_LOOP, expiresTurn: 3 }] } } } as GameSession;
    expect(itemSessionView(blocked, network)!.hints.transferGuide).toBe("suspended");
  });
});
