import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "./client";
import { createServer, faultsOf, hibernate, pause, roomWith } from "./harness";

/** Real time limits; the tests answer for the players. */
const lasting = createServer();
/** Time limits drive whole games here within seconds, even unlucky ones. */
const quick = createServer({ CHOOSE_MS: 10, ADJUST_MS: 5, DISCARD_MS: 5, DISPLAY_MS: 5 });
/** Slow enough to connect within a turn, short enough to wait for several. */
const brisk = createServer({ CHOOSE_MS: 1000, ADJUST_MS: 1000, DISCARD_MS: 1000, DISPLAY_MS: 0 });
let lastingUrl: URL;
let quickUrl: URL;
let briskUrl: URL;

beforeAll(async () => {
  [{ url: lastingUrl }, { url: quickUrl }, { url: briskUrl }] =
    await Promise.all([lasting.listen(), quick.listen(), brisk.listen()]);
});
afterAll(async () => {
  expect(faultsOf(lasting, quick, brisk)).toEqual([]);
  await Promise.all([lasting.close(), quick.close(), brisk.close()]);
});

describe("playing", () => {
  const choose = (turn: number) => ({ type: "choose", turn, command: { items: [] } });

  async function startedGame(names = ["A", "B"], base = lastingUrl) {
    const room = await roomWith(base, names);
    room.clients[0]!.send({ type: "start" });
    const games = [];
    for (const client of room.clients) games.push(await client.take("game"));
    return { ...room, games };
  }

  it("starts everybody at Shimbashi and tells them the time limit", async () => {
    const { games } = await startedGame();
    for (const { game, history, completedSegmentIds } of games) {
      expect(game).toMatchObject({
        turn: 1, step: "choose", waiting: [1, 2], ranking: null,
        players: [{ id: 1, name: "A", transfers: 0, stationId: "shimbashi", coveredSections: 0 }, { id: 2, stationId: "shimbashi" }],
      });
      expect(game.remainingMs).toBeGreaterThan(15_000);
      expect([history, completedSegmentIds]).toEqual([[], []]);
    }
  });

  it("moves everybody together, also when the room hibernates between the answers", async () => {
    const { code, clients } = await startedGame();
    clients[0]!.send(choose(1));
    for (const client of clients) expect(await client.take("waiting")).toMatchObject({ turn: 1, waiting: [2] });
    await hibernate(lasting, code);
    clients[1]!.send(choose(1));
    const steps = [];
    for (const client of clients) steps.push(await client.take("step"));
    expect(steps[0]).toEqual(steps[1]);
    expect(steps[0]!.records.map(({ playerId, record }) => [playerId, record.turn])).toEqual([[1, 1], [2, 1]]);
    // The time limit now includes the time to show the move.
    expect(steps[0]!.game).toMatchObject({ turn: 2, step: "choose" });
    expect(steps[0]!.game.remainingMs).toBeGreaterThan(20_000);
  });

  it("keeps a chosen ticket through hibernation", async () => {
    const { code, clients, games } = await startedGame(["A", "B", "C", "D"]);
    const direct = ["double", "local", "deadhead", "transfer-guide"] as const;
    let { game } = games[0]!;
    // Play without tickets until somebody holds one that can always be used.
    for (;;) {
      const { turn, step } = game;
      const owner = step !== "choose" ? undefined : game.players.find((player) =>
        !player.effects.oversleepPending && !player.effects.delayDueTurns.includes(turn) &&
        player.inventory.some((item) => direct.some((kind) => kind === item.kind)));
      if (owner) {
        const { id: instanceId, kind } = owner.inventory.find((item) => direct.some((known) => known === item.kind))!;
        const command = { items: [{ kind, instanceId }] };
        clients[owner.id - 1]!.send({ type: "choose", turn, command });
        expect((await clients[0]!.take("waiting")).waiting).not.toContain(owner.id);
        await hibernate(lasting, code);
        for (const id of game.waiting) if (id !== owner.id) clients[id - 1]!.send(choose(turn));
        let step = await clients[0]!.take("step");
        if (step.game.step === "adjust") {
          for (const id of step.game.waiting) clients[id - 1]!.send({ type: "adjust", turn, decision: null });
          step = await clients[0]!.take("step");
        }
        expect(step.records.find(({ playerId }) => playerId === owner.id)!.record.command).toEqual(command);
        return;
      }
      for (const id of game.waiting) {
        clients[id - 1]!.send(step === "choose" ? choose(turn) : step === "adjust" ? { type: "adjust", turn, decision: null }
          : { type: "discard", turn, instanceId: game.players[id - 1]!.overflow!.id });
      }
      ({ game } = await clients[0]!.take("step"));
    }
  });

  it("refuses a second answer and foreign tickets without dropping the player", async () => {
    const { clients: [host] } = await startedGame();
    host!.send({ type: "choose", turn: 1, command: { items: [{ kind: "double", instanceId: "item-1" }] } });
    expect((await host!.take("error")).error).toBe("illegal-decision");
    host!.send(choose(1));
    await host!.take("waiting");
    host!.send(choose(1));
    expect((await host!.take("error")).error).toBe("stale-decision");
  });

  it("goes on when the only missing player disconnects, and shows them where the game is", async () => {
    const { code, clients: [host, guest], keys } = await startedGame();
    host!.send(choose(1));
    await host!.take("waiting");
    guest!.close();
    expect((await host!.take("step")).records).toHaveLength(2);
    const back = new Client(lastingUrl, code);
    expect((await back.enter({ type: "resume", key: keys[1]! })).room.phase).toBe("playing");
    const { game, history } = await back.take("game");
    expect(game.turn).toBe(2);
    expect(history.map((record) => record.turn)).toEqual([1]);
    host!.send(choose(2));
    expect(await back.take("waiting")).toMatchObject({ turn: 2, waiting: [2] });
  });

  it("stands still while everybody is away, beyond the time limit", async () => {
    const { code, clients, keys } = await startedGame(["A", "B"], briskUrl);
    for (const client of clients) client.close();
    await Promise.all(clients.map((client) => client.closed));
    const look = async () => {
      const client = new Client(briskUrl, code);
      await client.enter({ type: "resume", key: keys[0]! });
      const { game } = await client.take("game");
      client.close();
      await client.closed;
      return game;
    };
    const { turn, step } = await look();
    await pause(2500);
    const later = await look();
    // Two limits passed, but the game is exactly where it was, with its full time.
    expect(later).toMatchObject({ turn, step });
    expect(later.remainingMs).toBeGreaterThan(900);
  });

  it("plays to the end on time limits alone and keeps the result", async () => {
    const { code, clients, keys } = await startedGame(["A", "B", "C", "D"], quickUrl);
    let over;
    do over = await clients[0]!.take("step"); while (over.game.step !== "over");
    const { game } = over;
    expect(game).toMatchObject({ remainingMs: null, waiting: [] });
    expect(game.ranking).toHaveLength(4);
    expect(game.ranking![0]).toMatchObject({ rank: 1, cleared: true, coveredSections: 30 });
    const back = new Client(quickUrl, code);
    expect((await back.enter({ type: "resume", key: keys[3]! })).room.phase).toBe("over");
    const result = await back.take("game");
    expect(result.game.ranking).toEqual(game.ranking);
    expect(result.history.map((record) => record.turn)).toEqual(Array.from({ length: game.turn }, (_, index) => index + 1));
    const sent = [...clients[0]!.transcript, ...back.transcript];
    expect(sent.join("\n")).not.toMatch(/rng|seed/i);
  }, 60_000);

  it("plays again in the same room, with those who came back, while another keeps the result", async () => {
    const { code, clients, keys } = await startedGame(["A", "B", "C"], quickUrl);
    const [host, guest, reader] = clients as [Client, Client, Client];
    for (const client of clients) while ((await client.take("step")).game.step !== "over");
    guest.send({ type: "again" });
    let lobby = await guest.take("room");
    while (lobby.room.phase !== "lobby") lobby = await guest.take("room");
    expect(lobby.room).toMatchObject({ code, hostId: 2, players: [{ id: 1, atResult: true }, { id: 2, atResult: false }, { id: 3, atResult: true }] });
    // Whoever still looks at the result gets it back after a broken line; whoever is in the lobby does not.
    reader.close();
    await reader.closed;
    const readerBack = new Client(quickUrl, code);
    await readerBack.enter({ type: "resume", key: keys[2]! });
    expect((await readerBack.take("game")).game.step).toBe("over");
    guest.close();
    await guest.closed;
    const guestBack = new Client(quickUrl, code);
    expect((await guestBack.enter({ type: "resume", key: keys[1]! })).room.phase).toBe("lobby");
    host.send({ type: "again" });
    let room;
    do ({ room } = await guestBack.take("room")); while (room.hostId !== 1);
    expect(guestBack.transcript.join()).not.toContain('"type":"game"');

    host.send({ type: "start" });
    const { game, history } = await guestBack.take("game");
    expect(game.players.map(({ id, name }) => [id, name])).toEqual([[1, "A"], [2, "B"]]);
    expect([game.turn, history]).toEqual([1, []]);
    expect((await readerBack.closed).reason).toBe("already-started");
    // Nothing of the last game is left in the records of this one.
    while ((await guestBack.take("step")).game.turn < 3);
    guestBack.close();
    const again = new Client(quickUrl, code);
    await again.enter({ type: "resume", key: keys[1]! });
    const resumed = await again.take("game");
    expect(resumed.history.map(({ turn }) => turn)).toEqual(Array.from({ length: resumed.history.length }, (_, index) => index + 1));
    expect(resumed.history.length).toBeLessThanOrEqual(resumed.game.turn);
  }, 60_000);
});
