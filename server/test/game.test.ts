import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "./client";
import { SERVER_VERSIONS } from "../src/versions";
import { createServer, faultsOf, hibernate, pause, roomWith } from "./harness";

/** Real time limits; the tests answer for the players. */
const lasting = createServer();
/** Time limits drive whole games here within seconds, even unlucky ones. */
const quick = createServer({ CHOOSE_MS: 10, ADJUST_MS: 5, DISCARD_MS: 5, DISPLAY_MS: 5, IDLE_TURNS: 1000 });
/** Slow enough to connect within a turn, short enough to wait for several. */
const brisk = createServer({ CHOOSE_MS: 1000, ADJUST_MS: 1000, DISCARD_MS: 1000, DISPLAY_MS: 0, IDLE_TURNS: 1000 });
/** Whoever does nothing is soon no longer waited for. */
const impatient = createServer({ CHOOSE_MS: 600, ADJUST_MS: 100, DISCARD_MS: 100, DISPLAY_MS: 0, IDLE_TURNS: 2 });
let lastingUrl: URL;
let quickUrl: URL;
let briskUrl: URL;
let impatientUrl: URL;

beforeAll(async () => {
  [{ url: lastingUrl }, { url: quickUrl }, { url: briskUrl }, { url: impatientUrl }] =
    await Promise.all([lasting.listen(), quick.listen(), brisk.listen(), impatient.listen()]);
});
afterAll(async () => {
  expect(faultsOf(lasting, quick, brisk, impatient)).toEqual([]);
  await Promise.all([lasting.close(), quick.close(), brisk.close(), impatient.close()]);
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

  it("plays for the goal the host chose, also after hibernating, and ignores the guests", async () => {
    const { code, clients, keys } = await roomWith(lastingUrl, ["A", "B"]);
    const [host, guest] = clients as [Client, Client];
    guest.send({ type: "goal", goal: "special-rapid" });
    host.send({ type: "goal", goal: "osaka-loop" });
    for (const client of clients) expect((await client.nextRoom()).goal).toBe("osaka-loop");
    await hibernate(lasting, code);
    host.send({ type: "start" });
    for (const client of clients) {
      expect((await client.take("game")).game).toMatchObject({ goal: "osaka-loop", players: [{ stationId: "osaka" }, { stationId: "osaka" }] });
    }
    await hibernate(lasting, code);
    for (const client of clients) client.send(choose(1));
    for (const client of clients) expect((await client.take("step")).game.goal).toBe("osaka-loop");
    const back = new Client(lastingUrl, code);
    expect((await back.enter({ type: "resume", key: keys[1]! })).room.goal).toBe("osaka-loop");
    expect((await back.take("game")).game.goal).toBe("osaka-loop");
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

  it("goes on without a player who leaves, and gives the seat to nobody", async () => {
    const { code, clients: [host, guest, third], keys } = await startedGame(["A", "B", "C"]);
    guest!.send(choose(1));
    third!.send(choose(1));
    await host!.take("waiting");
    await host!.take("waiting");
    host!.send({ type: "leave" });
    expect(await host!.closed).toEqual({ code: 1000, reason: "left" });
    // Nobody else was missing. The dice of the leaver stay on the table.
    const { game, records } = await guest!.take("step");
    expect(game).toMatchObject({ turn: 2, step: "choose", waiting: [2, 3], gone: [1] });
    expect(records.map(({ playerId }) => playerId)).toEqual([2, 3]);
    expect((await guest!.take("room")).room).toMatchObject({ phase: "playing", hostId: 2, players: [{ id: 2 }, { id: 3 }] });
    const back = new Client(lastingUrl, code);
    await back.opened();
    await expect(back.enter({ type: "resume", key: keys[0]! })).rejects.toThrow("already-started");
    await hibernate(lasting, code);
    guest!.send(choose(2));
    expect(await third!.take("step")).toMatchObject({ game: { turn: 2 } });
    expect(await guest!.take("waiting")).toMatchObject({ turn: 2, waiting: [3], gone: [1] });
  });

  it("does not set a waiting game going when somebody who is away leaves", async () => {
    const { code, clients: [host, guest], keys } = await startedGame();
    host!.send(choose(1));
    await guest!.take("waiting");
    host!.close();
    await host!.closed;
    guest!.close();
    await guest!.closed;
    // Returning would play the turn: only the absent guest is missing.
    const goodbye = await new Client(lastingUrl, code).opened();
    goodbye.send({ type: "farewell", key: keys[0]!, tab: host!.tab, versions: SERVER_VERSIONS });
    expect((await goodbye.closed).reason).toBe("left");
    expect(goodbye.transcript).toEqual([]);
    const back = new Client(lastingUrl, code);
    await back.enter({ type: "resume", key: keys[1]! });
    expect((await back.take("game")).game).toMatchObject({ turn: 1, step: "choose", waiting: [2], gone: [1] });
  });

  it("keeps a seat on which another tab sits, but not the dead line of the same tab", async () => {
    const { code, clients: [host, guest], keys } = await startedGame();
    const farewell = async (tab: string) => {
      const client = await new Client(lastingUrl, code).opened();
      client.send({ type: "farewell", key: keys[0]!, tab, versions: SERVER_VERSIONS });
      return (await client.closed).reason;
    };
    expect(await farewell("an older tab")).toBe("replaced");
    guest!.send(choose(1));
    expect((await host!.take("waiting")).gone).toEqual([]);
    expect(await farewell(host!.tab)).toBe("left");
    expect((await host!.closed).reason).toBe("left");
    // Nobody else was missing, so the turn was played, but the leaver hears nothing of it.
    expect((await guest!.take("step")).game.gone).toEqual([1]);
    expect(host!.transcript.join()).not.toContain('"type":"step"');
  });

  it("lets only the last one left end the game", async () => {
    const { clients: [host, guest] } = await startedGame();
    host!.send({ type: "finish" });
    expect((await host!.take("error")).error).toBe("stale-decision");
    guest!.send({ type: "leave" });
    expect(await host!.take("waiting")).toMatchObject({ turn: 1, waiting: [1], gone: [2] });
    host!.send({ type: "finish" });
    const { game } = await host!.take("step");
    expect(game).toMatchObject({ step: "over", remainingMs: null, ranking: [{ playerId: 1, rank: 1, cleared: false, gone: false }, { playerId: 2, rank: 2, gone: true }] });
    host!.send({ type: "again" });
    let lobby;
    do ({ room: lobby } = await host!.take("room")); while (lobby.phase !== "lobby");
    expect(lobby.players).toHaveLength(1);
  });

  it("is gone when the last one leaves too", async () => {
    const { code, clients: [host, guest], keys } = await startedGame();
    guest!.send({ type: "leave" });
    await guest!.closed;
    host!.send({ type: "leave" });
    expect((await host!.closed).reason).toBe("left");
    await expect(new Client(lastingUrl, code).enter({ type: "resume", key: keys[0]! })).rejects.toThrow("room-not-found");
  });

  it("stands still once nobody has answered for two turns, and goes on when somebody is back", async () => {
    const standstill = async () => {
      const { code, clients: [host, guest] } = await startedGame(["A", "B"], impatientUrl);
      let game;
      do ({ game } = await host!.take("step")); while (game.idle.length < 2);
      expect(game).toMatchObject({ idle: [1, 2], remainingMs: null });
      return { code, host, guest, game };
    };
    // The dice are random: a ticket for them stops the game within the second turn. Go on from a plain start of the third.
    let stopped = await standstill();
    while (stopped.game.step !== "choose") stopped = await standstill();
    const { code, host, guest } = stopped;
    let { game } = stopped;
    expect(game.turn).toBe(3);
    await hibernate(impatient, code);
    const seen = host!.transcript.length;
    await pause(1000);
    expect(host!.transcript).toHaveLength(seen);

    guest!.send({ type: "back" });
    const { idle, remainingMs } = await host!.take("waiting");
    expect(idle).toEqual([1]);
    expect(remainingMs).toBeGreaterThan(200);
    // Nobody waits for the idle one.
    guest!.send(choose(3));
    ({ game } = await host!.take("step"));
    expect(game.idle).toEqual([1]);
    // A move of their own is enough to be back.
    if (game.step !== "choose") do ({ game } = await host!.take("step")); while (game.step !== "choose");
    host!.send(choose(game.turn));
    expect((await guest!.take("waiting")).idle).toEqual([1]);
    let news;
    do news = await guest!.take("waiting"); while (news.idle.length > 0);
    expect(news.turn).toBe(game.turn);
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

    // A new goal does not change the result others still look at.
    host.send({ type: "goal", goal: "special-rapid" });
    do ({ room } = await guestBack.take("room")); while (room.goal !== "special-rapid");
    readerBack.close();
    await readerBack.closed;
    const readerAgain = new Client(quickUrl, code);
    expect((await readerAgain.enter({ type: "resume", key: keys[2]! })).room.goal).toBe("special-rapid");
    expect((await readerAgain.take("game")).game).toMatchObject({ goal: "yamanote-loop", step: "over" });

    host.send({ type: "start" });
    const { game, history } = await guestBack.take("game");
    expect(game.players.map(({ id, name }) => [id, name])).toEqual([[1, "A"], [2, "B"]]);
    expect([game.goal, game.turn, history]).toEqual(["special-rapid", 1, []]);
    expect((await readerAgain.closed).reason).toBe("already-started");
    // Nothing of the last game is left in the records of this one.
    // Whoever oversleeps on the special rapid is carried to its end, so that this game can be over in turn 2.
    let now;
    do now = (await guestBack.take("step")).game; while (now.turn < 3 && now.step !== "over");
    guestBack.close();
    const again = new Client(quickUrl, code);
    await again.enter({ type: "resume", key: keys[1]! });
    const resumed = await again.take("game");
    expect(resumed.history.map(({ turn }) => turn)).toEqual(Array.from({ length: resumed.history.length }, (_, index) => index + 1));
    expect(resumed.history.length).toBeLessThanOrEqual(resumed.game.turn);
  }, 60_000);
});
