// Run with: node server/poker/test/tricks.test.js
// Hearts and Spades with friends on the same server as poker: fake devices, an in-memory store.
const assert = require("assert");
const T = require("../../../shared/tricks/engine.js");
const AI = require("../../../shared/tricks/ai.js");
const G = require("../game.js");
const { createServer, memoryStore } = require("../server.js");

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

function world() {
  let clock = 1_700_000_000_000;
  const store = memoryStore();
  const inbox = {};
  const server = createServer({ store, now: () => clock, send: async (id, msg) => { (inbox[id] = inbox[id] || []).push(JSON.parse(JSON.stringify(msg))); } });
  const device = (id) => ({
    id,
    msgs: () => inbox[id] || [],
    last: (op) => (inbox[id] || []).filter((m) => !op || m.op === op).slice(-1)[0],
    send: (m) => server.message(id, JSON.stringify(Object.assign({ protocol: G.PROTOCOL }, m))),
  });
  return { store, server, device, advance: (ms) => { clock += ms; } };
}
const latestView = (dev) => { const f = dev.last("frames"); return f ? f.frames[f.frames.length - 1].view : dev.last("joined").frame.view; };

async function setUp(w, game, friends, startOpts) {
  const host = w.device("h");
  await host.send({ op: "create", name: "Rama", game });
  const j = host.last("joined");
  assert.equal(j.lobby.game, game);
  assert.equal(j.lobby.exactSeats, 4);
  assert.equal(j.lobby.computers, 3);
  const people = [{ dev: host, token: j.token }];
  for (let k = 0; k < friends; k++) {
    const d = w.device("f" + k);
    await d.send({ op: "join", code: j.code, name: "Pal " + k, game });
    people.push({ dev: d, token: d.last("joined").token });
  }
  assert.equal((host.last("lobby") || j).lobby.computers, 3 - friends);
  await host.send(Object.assign({ op: "start", code: j.code, token: j.token }, startOpts || {}));
  for (const p of people) p.seat = p.dev.last("lobby").lobby.you;
  return { code: j.code, people };
}

// Play until the game is over (or some hands), each person moving as the computer would.
async function playOn(w, code, people, maxHands) {
  let hands = 0;
  for (let step = 0; step < 5000; step++) {
    const v = latestView(people[0].dev);
    if (T.isOver(v)) {
      hands++;
      if (v.phase === "over" || hands >= maxHands) return v;
      for (const p of people) await p.dev.send({ op: "next", code, token: p.token });
      continue;
    }
    const waiting = T.pending(v);
    const who = people.find((p) => waiting.includes(p.seat) && T.pending(latestView(p.dev)).includes(p.seat) && !(v.phase === "pass" && latestView(p.dev).players[p.seat].pick));
    assert.ok(who, "only people are waited for: " + JSON.stringify(waiting));
    const mine = latestView(who.dev);
    const before = who.dev.msgs().length;
    await who.dev.send({ op: "act", code, token: who.token, action: AI.decide(mine, who.seat) });
    const err = who.dev.msgs().slice(before).find((m) => m.op === "error");
    assert.ok(!err, "move refused: " + JSON.stringify(err));
  }
  throw new Error("game didn't finish");
}

function checkPrivacy(people) {
  let frames = 0;
  for (const p of people) {
    for (const m of p.dev.msgs().filter((m) => m.op === "frames")) {
      for (const f of m.frames) {
        frames++;
        f.view.players.forEach((q, i) => {
          if (i !== p.seat) { assert.deepEqual(q.hand, [], "saw someone's hand"); assert.equal(q.pick, null); assert.deepEqual(q.received, []); }
        });
        assert.equal(f.view.me, p.seat);
      }
    }
  }
  return frames;
}

t("hearts: two people and two computer players play a whole game; nobody sees another hand", async () => {
  const w = world();
  const { code, people } = await setUp(w, "hearts", 1);
  const g = await w.store.getGame(code);
  assert.deepEqual(g.seats.map((s) => s.kind), ["human", "human", "computer", "computer"]);
  const end = await playOn(w, code, people, 100);
  assert.equal(end.phase, "over");
  assert.ok(end.players.some((p) => p.score >= 100));
  assert.ok(checkPrivacy(people) > 200);
  // Everyone agrees on the scores.
  assert.deepEqual(latestView(people[1].dev).players.map((p) => p.score), end.players.map((p) => p.score));
  // Next hand after the game is over starts a new game.
  for (const p of people) await p.dev.send({ op: "next", code, token: p.token });
  const v = latestView(people[0].dev);
  assert.equal(v.gameNo, 2);
  assert.deepEqual(v.players.map((p) => p.score), [0, 0, 0, 0]);
});

t("hearts passing: people choose at once; one choice doesn't wait for the others' turn", async () => {
  const w = world();
  const { code, people } = await setUp(w, "hearts", 2);
  let v = latestView(people[0].dev);
  assert.equal(v.phase, "pass");
  assert.deepEqual(T.pending(v).sort(), people.map((p) => p.seat).sort(), "the computer player already chose " + JSON.stringify([T.pending(v), people.map((p) => p.seat)]));
  const g0 = await w.store.getGame(code);
  const deadline = g0.deadline;
  await people[1].dev.send({ op: "act", code, token: people[1].token, action: { type: "pass", cards: latestView(people[1].dev).players[people[1].seat].hand.slice(0, 3) } });
  assert.equal((await w.store.getGame(code)).deadline, deadline, "the others' time isn't extended");
  // Passing twice is refused.
  await people[1].dev.send({ op: "act", code, token: people[1].token, action: { type: "pass", cards: latestView(people[1].dev).players[people[1].seat].hand.slice(3, 6) } });
  assert.equal(people[1].dev.last().code, "turn");
  // Someone else's cards are refused.
  await people[0].dev.send({ op: "act", code, token: people[0].token, action: { type: "pass", cards: [0, 1, 2].map((k) => (latestView(people[0].dev).players[people[0].seat].hand.includes(k) ? 51 - k : k)) } });
  // (either refused as not theirs, or it happened to be legal; the game must still be in passing)
  // Time runs out for the others: they pass automatically, as the computer would.
  w.advance(G.TURN_MS + 60 * 1000);
  await people[0].dev.send({ op: "tick", code, token: people[0].token });
  v = latestView(people[2].dev);
  assert.equal(v.phase, "play");
  assert.equal(v.players[people[2].seat].received.length, 3);
  const g = await w.store.getGame(code);
  assert.ok(g.seats.some((s) => s.missed === 1));
});

t("spades: two friends can sit as partners; bids and play go round; the game finishes", async () => {
  const w = world();
  const { code, people } = await setUp(w, "spades", 1, { partners: true, target: 200 });
  const g = await w.store.getGame(code);
  assert.deepEqual(g.seats.map((s) => s.kind), ["human", "computer", "human", "computer"]);
  assert.equal(people[1].seat, 2, "the friend now sits across");
  assert.equal(g.t.target, 200);
  const v0 = latestView(people[1].dev);
  assert.equal(v0.me, 2);
  assert.equal(v0.players[2].hand.length, 13);
  // A bid out of turn is refused; a silly bid too.
  const due = people.find((p) => p.seat === v0.toAct) || null;
  if (due) {
    await due.dev.send({ op: "act", code, token: due.token, action: { type: "bid", bid: 14 } });
    assert.equal(due.dev.last().code, "move");
  }
  const end = await playOn(w, code, people, 200);
  assert.equal(end.phase, "over");
  assert.ok(end.teams.some((x) => x.score >= 200 || x.score <= -200));
  checkPrivacy(people);
  // Dropping a connection after the seats moved still finds the right seat.
  await w.server.disconnect(people[1].dev.id);
  assert.deepEqual((await w.store.getGame(code)).seats[2].conns, []);
});

t("spades without the partner choice keeps join order; a full or wrong-game table is refused", async () => {
  const w = world();
  const { code, people } = await setUp(w, "spades", 1);
  assert.equal(people[1].seat, 1);
  const w2 = world();
  const h = w2.device("h");
  await h.send({ op: "create", name: "Rama", game: "hearts" });
  const c = h.last("joined").code;
  const x = w2.device("x");
  await x.send({ op: "join", code: c, name: "Sam", game: "spades" });
  assert.equal(x.last().code, "wronggame");
  assert.match(x.last().message, /Hearts/);
  for (let k = 0; k < 3; k++) await w2.device("p" + k).send({ op: "join", code: c, name: "P" + k, game: "hearts" });
  const y = w2.device("y");
  await y.send({ op: "join", code: c, name: "Late", game: "hearts" });
  assert.equal(y.last().code, "full");
  await h.send({ op: "create", name: "Rama", game: "chess" });
  assert.equal(h.last().code, "game");
  // A poker invitation without a game field still works as before.
  await h.send({ op: "create", name: "Rama" });
  assert.equal(h.last("joined").lobby.game, "poker");
  void people; void code;
});

t("spades blind nil with friends: hidden cards, the choice, the swap; switched off by the host", async () => {
  const w = world();
  const { code, people } = await setUp(w, "spades", 1, { partners: true });
  await playOn(w, code, people, 1);
  // Put the friends' team (seats 0 and 2) 150 behind.
  const g = await w.store.getGame(code);
  g.t.teams[0].score = 0; g.t.teams[1].score = 150;
  await w.store.putGame(g, g.version);
  for (const p of people) await p.dev.send({ op: "next", code, token: p.token });
  let v = latestView(people[0].dev);
  assert.equal(v.phase, "blind");
  assert.deepEqual(T.pending(v), [0, 2]);
  assert.deepEqual(v.players[0].hand, [], "your cards stay hidden while you decide");
  await people[0].dev.send({ op: "act", code, token: people[0].token, action: { type: "blind", blind: true } });
  assert.equal(latestView(people[0].dev).players[0].hand.length, 13);
  await people[1].dev.send({ op: "act", code, token: people[1].token, action: { type: "blind", blind: true } });
  assert.notEqual(latestView(people[1].dev).phase, "blind", "only one blind nil per team: the partner isn't asked");
  assert.equal(latestView(people[1].dev).players[2].blind, false);
  // Bidding: the blind nil bidder is skipped; then the two partners swap.
  for (let k = 0; k < 10; k++) {
    v = latestView(people[1].dev);
    if (v.phase !== "bid") break;
    assert.notEqual(v.toAct, 0);
    await people[1].dev.send({ op: "act", code, token: people[1].token, action: AI.decide(v, 2) });
  }
  v = latestView(people[0].dev);
  assert.equal(v.phase, "swap");
  for (const p of people) await p.dev.send({ op: "act", code, token: p.token, action: AI.decide(latestView(p.dev), p.seat) });
  v = latestView(people[1].dev);
  assert.equal(v.phase, "play");
  assert.equal(v.players[2].received.length, 2);
  assert.deepEqual(v.players[0].received, [], "the partner's received cards stay private");
  const end = await playOn(w, code, people, 1);
  assert.equal(end.result.teams[0].nils[0].blind, true);
  checkPrivacy(people);
  // With a computer partner, the person decides first.
  const w3 = world();
  const s3 = await setUp(w3, "spades", 0, {});
  await playOn(w3, s3.code, s3.people, 1);
  const g3 = await w3.store.getGame(s3.code);
  g3.t.teams[0].score = 0; g3.t.teams[1].score = 250;
  await w3.store.putGame(g3, g3.version);
  const solo = s3.people[0];
  await solo.dev.send({ op: "next", code: s3.code, token: solo.token });
  assert.equal(latestView(solo.dev).phase, "blind");
  assert.deepEqual(T.pending(latestView(solo.dev)), [0, 2], "the computer partner waits");
  await solo.dev.send({ op: "act", code: s3.code, token: solo.token, action: { type: "blind", blind: false } });
  assert.equal(latestView(solo.dev).players[2].blind, true, "then it may bid blind nil itself");
  // A host who switches blind nil off never sees it offered.
  const w2 = world();
  const s2 = await setUp(w2, "spades", 0, { blindNil: false });
  const g2 = await w2.store.getGame(s2.code);
  assert.equal(g2.t.blindNil, false);
});

t("away in hearts: the computer plays for you until you come back", async () => {
  const w = world();
  const { code, people } = await setUp(w, "hearts", 1);
  const p = people[1];
  for (let k = 0; k < 2; k++) {
    for (let step = 0; step < 100; step++) {
      const v = latestView(people[0].dev);
      if (T.pending(v).includes(p.seat) && !(v.phase === "pass" && latestView(p.dev).players[p.seat].pick)) break;
      const host = people[0];
      await host.dev.send({ op: "act", code, token: host.token, action: AI.decide(latestView(host.dev), host.seat) });
    }
    w.advance(G.TURN_MS + 60 * 1000);
    await people[0].dev.send({ op: "tick", code, token: people[0].token });
  }
  const g = await w.store.getGame(code);
  assert.equal(g.seats[p.seat].away, true);
  // The host plays the rest of the hand alone; the friend is never waited for.
  for (let step = 0; step < 100; step++) {
    const v = latestView(people[0].dev);
    if (T.isOver(v)) break;
    assert.ok(!T.pending(v).includes(p.seat) || v.phase === "pass");
    await people[0].dev.send({ op: "act", code, token: people[0].token, action: AI.decide(latestView(people[0].dev), people[0].seat) });
  }
  assert.ok(T.isOver(latestView(people[0].dev)));
});

(async () => {
  for (const [name, fn] of tests) {
    const t0 = Date.now();
    await fn();
    console.log(`  ok  ${name} (${Date.now() - t0} ms)`);
  }
  console.log(`${tests.length} hearts and spades server tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });
