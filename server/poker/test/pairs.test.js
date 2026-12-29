// Run with: node server/poker/test/pairs.test.js
// Cribbage, Reversi, Mancala and Gin Rummy with a friend: fake devices, an in-memory store.
"use strict";
const assert = require("assert");
const K = require("../../../cribbage/engine.js");
const G = require("../game.js");
const Gin = require("../../../gin/engine.js");
const { KINDS } = require("../kinds.js");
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
  return { store, device, advance: (ms) => { clock += ms; } };
}
const view = (p) => { const f = p.dev.msgs().filter((m) => m.op === "frames" || (m.op === "joined" && m.frame)).slice(-1)[0]; return f.op === "frames" ? f.frames[f.frames.length - 1].view : f.frame.view; };

async function setUp(w, game, options) {
  const a = { dev: w.device("a") }, b = { dev: w.device("b") };
  await a.dev.send({ op: "create", name: "Rama", game, options });
  const j = a.dev.last("joined");
  Object.assign(a, { token: j.token, seat: 0 });
  assert.equal(j.lobby.computers, 0);
  assert.equal(j.lobby.maxSeats, 2);
  // Not without a friend.
  await a.dev.send({ op: "start", code: j.code, token: a.token });
  assert.equal(a.dev.last("error").code, "alone");
  await b.dev.send({ op: "join", code: j.code, name: "Pal", game });
  Object.assign(b, { token: b.dev.last("joined").token, seat: 1 });
  const c = w.device("c");
  await c.send({ op: "join", code: j.code, name: "Third", game });
  assert.equal(c.last("error").code, "full");
  for (const p of [a, b]) p.do = (m) => p.dev.send(Object.assign({ code: j.code, token: p.token }, m));
  await a.do({ op: "start" });
  return { code: j.code, people: [a, b] };
}
const errors = (p) => p.dev.msgs().filter((m) => m.op === "error" && m.code !== "alone");

/* ----- Cribbage ----- */
const cribMove = (v) => (v.phase === "discard" ? { type: "discard", cards: K.chooseDiscard(v.hands[0], v.dealer === 0, "medium", []) }
  : K.mustGo(v, 0) ? { type: "go" } : { type: "play", card: K.choosePlay(v, 0, "medium") });
const cribTurn = (v) => (v.phase === "discard" ? !v.discarded[0] : v.phase === "peg" && v.peg.turn === 0);

// Every card number a view shows its owner must be one they're entitled to.
function checkCribView(v, real, seat) {
  const o = 1 - seat;
  const text = JSON.stringify(v);
  assert.ok(!("deck" in v) && !text.includes('"deck"'));
  assert.deepEqual(v.hands[1], v.hands[1].map(() => null));
  assert.deepEqual(v.crib, v.crib.map(() => null));
  if (v.kept) assert.deepEqual(v.kept[1], v.kept[1].map(() => null));
  if (v.peg) assert.deepEqual(v.peg.left[1], v.peg.left[1].map(() => null));
  assert.deepEqual(v.hands[0], real.hands[seat]);
  assert.equal(v.scores[1], real.scores[o]);
  if (v.phase === "discard" || v.phase === "peg") assert.equal(v.show, null);
}

t("cribbage: whole games between two people, each seeing only their own cards", async () => {
  const w = world();
  const { code, people } = await setUp(w, "cribbage");
  let games = 0, deals = 0;
  const first = [];
  for (let step = 0; step < 6000 && games < 4; step++) {
    const real = (await w.store.getGame(code)).t;
    people.forEach((p, i) => checkCribView(view(p), real, i));
    const v = view(people[0]);
    if (v.phase === "show" || v.phase === "over") {
      deals++;
      if (v.phase === "over") {
        games++;
        assert.equal(Math.max(...v.scores), 121);
        assert.equal(v.scores[v.winner], 121);
        assert.equal(view(people[1]).winner, 1 - v.winner);
      } else assert.equal(v.show.steps.length, 3);
      if (v.show) {
        const last = v.show.steps[v.show.steps.length - 1];
        assert.deepEqual(last.scores, v.scores, "the scores after the last count are the scores");
        for (const s of v.show.steps) assert.ok(s.cards.every(Number.isInteger));
      }
      const before = v.gameNo;
      await people[0].do({ op: "next" });
      assert.equal(view(people[0]).gameNo, before);
      await people[1].do({ op: "next" });
      if (v.phase === "over") { assert.equal(view(people[0]).gameNo, before + 1); assert.deepEqual(view(people[0]).scores, [0, 0]); first.push(view(people[0]).dealer); }
      continue;
    }
    const p = people.find((x) => cribTurn(view(x)));
    assert.ok(p, "someone can move");
    await p.do({ op: "act", action: cribMove(view(p)) });
    assert.deepEqual(errors(p), []);
  }
  assert.equal(games, 4);
  assert.ok(deals > 20);
  for (let k = 1; k < first.length; k++) assert.equal(first[k], 1 - first[k - 1], "take turns dealing first");
});

t("cribbage: bad moves are refused and change nothing", async () => {
  const w = world();
  const { code, people: [a, b] } = await setUp(w, "cribbage");
  const before = JSON.stringify((await w.store.getGame(code)).t);
  const hand = view(a).hands[0], theirs = (await w.store.getGame(code)).t.hands[1];
  for (const action of [{ type: "discard", cards: [hand[0]] }, { type: "discard", cards: [hand[0], hand[0]] }, { type: "discard", cards: [hand[0], theirs[0]] },
    { type: "discard", cards: hand.slice(0, 3) }, { type: "play", card: hand[0] }, { type: "go" }, { type: "cheat" }, null, { type: "discard", cards: "xx" }]) {
    await a.do({ op: "act", action });
    assert.equal(a.dev.last().op, "error", JSON.stringify(action));
    assert.equal(a.dev.last().code, "move");
  }
  assert.equal(JSON.stringify((await w.store.getGame(code)).t), before);
  // Both choose for the crib in any order; twice is refused.
  await b.do({ op: "act", action: cribMove(view(b)) });
  await b.do({ op: "act", action: { type: "discard", cards: view(b).hands[0].slice(0, 2) } });
  assert.equal(b.dev.last().code, "turn");
  assert.deepEqual(view(a).discarded, [false, true]);
  await a.do({ op: "act", action: cribMove(view(a)) });
  assert.ok(["peg", "over"].includes(view(a).phase));
});

t("cribbage: two minutes a move, then it's played for you; the count isn't rushed", async () => {
  const w = world();
  const { code, people: [a, b] } = await setUp(w, "cribbage");
  await a.do({ op: "act", action: cribMove(view(a)) });
  w.advance(G.TURN_MS + 10000);
  await a.do({ op: "tick" });
  assert.equal(view(a).phase, "discard", "a minute isn't up yet");
  w.advance(G.TURN_MS);
  await a.do({ op: "tick" });
  assert.equal(view(a).phase, "peg");
  // The friend stays silent: after a second miss they sit out and the game goes on.
  for (let k = 0; k < 60 && view(a).phase === "peg"; k++) {
    if (cribTurn(view(a))) await a.do({ op: "act", action: cribMove(view(a)) });
    else { w.advance(3 * G.TURN_MS); await a.do({ op: "tick" }); }
  }
  assert.equal(view(a).phase, "show");
  assert.equal((await w.store.getGame(code)).seats[1].away, true);
  await b.do({ op: "resume" });
  assert.equal((await w.store.getGame(code)).seats[1].away, false);
  await a.do({ op: "next" });
  w.advance(100 * 1000);
  await a.do({ op: "tick" });
  assert.equal(view(a).phase, "show");
  w.advance(25 * 1000);
  await a.do({ op: "tick" });
  assert.equal(view(a).phase, "discard");
});

/* ----- Reversi and Mancala ----- */
const BOARDS = { reversi: require("../../../reversi/engine.js"), mancala: require("../../../mancala/engine.js"), tigers: require("../../../tigers/engine.js") };
for (const [id, R] of Object.entries(BOARDS)) {
  t(`${id}: whole games between two people, each seeing themselves as player 0`, async () => {
    const w = world();
    const { code, people } = await setUp(w, id, { stones: 5 });
    let lastFirst = null;
    for (let games = 1; games <= 3; games++) {
      const first = (await w.store.getGame(code)).t.s.turn;
      if (lastFirst !== null) assert.equal(first, 1 - lastFirst, "take turns going first");
      lastFirst = first;
      for (let n = 0; ; n++) {
        const g = await w.store.getGame(code), [a, b] = people.map(view);
        assert.equal(g.deadline, null, "no time limit");
        assert.deepEqual(a.s, g.t.s);
        assert.deepEqual(R.flip(b.s), a.s);
        assert.deepEqual([a.n, b.n, a.gameNo], [n, n, games]);
        assert.deepEqual([a.names, b.names], [["Rama", "Pal"], ["Pal", "Rama"]]);
        // Either screen can show the last move from what it was sent.
        for (const v of [a, b]) if (n) assert.deepEqual(R.play(v.prev, v.last), v.s);
        if (g.t.s.over) break;
        const p = people[g.t.s.turn];
        await p.do({ op: "act", action: { type: "play", at: R.choose(view(p).s, "easy") } });
        assert.deepEqual(errors(p), []);
      }
      for (const p of people) await p.do({ op: "next" });
    }
  });
  t(`${id}: bad moves are refused; leaving lets the friend play on`, async () => {
    const w = world();
    const { code, people } = await setUp(w, id);
    const g = await w.store.getGame(code), before = JSON.stringify(g.t);
    assert.ok(g.expires - g.updated / 1000 > 13 * 24 * 3600);
    const p = people[g.t.s.turn], q = people[1 - g.t.s.turn];
    const ok = R.moves(view(p).s)[0];
    await q.do({ op: "act", action: { type: "play", at: ok } });
    assert.equal(q.dev.last().code, "turn");
    for (const action of [null, {}, { type: "play" }, { type: "play", at: 6 }, { type: "play", at: -1 }, { type: "play", at: 99 }, { type: "play", at: 1.5 }, { type: "play", at: "2" }, { type: "pass", at: ok }]) {
      await p.do({ op: "act", action });
      assert.equal(p.dev.last().code, "move", JSON.stringify(action));
    }
    assert.equal(JSON.stringify((await w.store.getGame(code)).t), before);
    await p.do({ op: "leave" });
    assert.equal(view(q).s.turn, 0);
    assert.ok(view(q).n >= 1);
    for (let k = 0; k < 400 && !view(q).s.over; k++) await q.do({ op: "act", action: { type: "play", at: R.choose(view(q).s, "easy") } });
    assert.ok(view(q).s.over, "a whole game against the one who left");
  });
}
t("mancala: whoever starts the table chooses the stones", async () => {
  for (const [stones, each] of [[3, 3], [6, 6], [undefined, 4], [500, 4], ["x", 4]]) {
    const w = world();
    const { people } = await setUp(w, "mancala", { stones });
    assert.equal(people[1].dev.last("joined").lobby.options.stones, each);
    for (const p of people) assert.equal(view(p).s.b[0], each);
  }
});

/* ----- Gin Rummy ----- */
// Moves chosen from one person's view alone, as the computer would.
function ginMove(v) {
  const ctx = { level: "medium", stockLeft: v.deck.length, seen: v.seen, oppPicked: v.cpuPicked };
  if (v.phase === "discard") { const m = Gin.chooseDiscard(v.hands.you, ctx, v.justTaken); return { type: "discard", card: m.discard, knock: m.knock }; }
  if (!v.mustDraw && Gin.shouldTake(v.hands.you, v.discard[v.discard.length - 1], ctx)) return { type: "take" };
  return { type: v.phase === "upcard" ? "pass" : "draw" };
}
const ginTurn = (v) => ["draw", "discard"].includes(v.phase) || (v.phase === "upcard" && v.upTurn === "you");
function checkGinView(v, real, seat) {
  assert.deepEqual(v.hands.you, real.hands[seat]);
  assert.deepEqual(v.hands.cpu, real.hands[1 - seat].map(() => null));
  assert.deepEqual(v.deck, real.deck.map(() => null));
  assert.equal(ginTurn(v), real.phase !== "over" && real.turn === seat);
  if (!ginTurn(v)) assert.equal(v.drawn, null);
  assert.equal(new Set([...real.hands[0], ...real.hands[1], ...real.deck, ...real.discard]).size, 52);
  assert.deepEqual([v.scores.you, v.scores.cpu], [real.scores[seat], real.scores[1 - seat]]);
}

t("gin: whole games between two people, each seeing only their own cards", async () => {
  const w = world();
  const { code, people } = await setUp(w, "gin");
  let games = 0, hands = 0;
  const kinds = {}, first = [];
  for (let step = 0; step < 6000 && games < 5; step++) {
    const real = (await w.store.getGame(code)).t;
    people.forEach((p, i) => checkGinView(view(p), real, i));
    const v = view(people[0]), v1 = view(people[1]);
    if (v.phase === "over") {
      hands++;
      kinds[v.result.type] = (kinds[v.result.type] || 0) + 1;
      if (v.result.type !== "draw") assert.notEqual(v.result.winner, v1.result.winner);
      assert.equal(v.over, Math.max(v.scores.you, v.scores.cpu) >= 100);
      if (v.over) { games++; assert.equal(v.final.you, v1.final.cpu); assert.ok(v.final[v.final.winner] >= 200); }
      for (const p of people) await p.do({ op: "next" });
      const n = view(people[0]);
      if (v.over) { assert.equal(n.gameNo, v.gameNo + 1); assert.deepEqual(n.scores, { you: 0, cpu: 0 }); first.push(n.dealer); }
      else assert.equal(n.dealer, v.dealer);          // the view already says who deals next
      assert.equal(n.upTurn === "you", n.dealer === "cpu");
      continue;
    }
    const p = people.find((x) => ginTurn(view(x)));
    await p.do({ op: "act", action: ginMove(view(p)) });
    assert.deepEqual(errors(p), []);
  }
  assert.equal(games, 5);
  assert.ok(hands > 10 && kinds.knock, JSON.stringify(kinds));
  for (let k = 1; k < first.length; k++) assert.notEqual(first[k], first[k - 1]);
  // Nobody is told which card the other drew from the deck.
  for (const p of people) {
    const draws = p.dev.msgs().filter((m) => m.op === "frames").flatMap((m) => m.frames).flatMap((f) => f.events).filter((e) => e.type === "draw");
    assert.ok(draws.length > 50);
    for (const e of draws) assert.equal("card" in e, e.player === "you");
  }
});

t("gin: bad moves are refused; after two passes the card must come from the deck", async () => {
  const w = world();
  const { code, people } = await setUp(w, "gin");
  const g = await w.store.getGame(code);
  const p = people[g.t.turn], q = people[1 - g.t.turn];
  const refused = async (x, action, error) => {
    const before = JSON.stringify((await w.store.getGame(code)).t);
    await x.do({ op: "act", action });
    assert.equal(x.dev.last().op, "error", JSON.stringify(action));
    assert.equal(x.dev.last().code, error || "move");
    assert.equal(JSON.stringify((await w.store.getGame(code)).t), before);
  };
  await refused(q, { type: "take" }, "turn");
  for (const a of [{ type: "draw" }, { type: "discard", card: view(p).hands.you[0] }, { type: "x" }, null]) await refused(p, a);
  await p.do({ op: "act", action: { type: "pass" } });
  await q.do({ op: "act", action: { type: "pass" } });
  assert.equal(view(p).mustDraw, true);
  await refused(p, { type: "take" });
  await refused(p, { type: "pass" });
  await p.do({ op: "act", action: { type: "draw" } });
  await refused(p, { type: "draw" });
  await refused(p, { type: "discard", card: view(p).discard[0] });
  await refused(p, { type: "discard", card: "zz" });
  // A hand that can't knock, and one that can.
  const set = async (hand) => {
    const x = await w.store.getGame(code);
    x.t.hands[p.seat] = hand;
    await w.store.putGame(x, x.version);
  };
  await set([0, 15, 30, 45, 6, 21, 36, 51, 9, 24, 39]);
  await refused(p, { type: "discard", card: 39, knock: true });
  await set([0, 1, 2, 13, 14, 15, 26, 27, 28, 43, 51]);
  await p.do({ op: "act", action: { type: "discard", card: 51, knock: true } });
  assert.equal(view(q).phase, "over");
  assert.equal(view(q).result.knocker, "cpu");
  assert.equal(view(p).result.detail.knocker.value, 5);
});

t("gin: the card just taken can't go straight back; when time runs out it's played for you", async () => {
  const w = world();
  const { code, people } = await setUp(w, "gin");
  const p = people[(await w.store.getGame(code)).t.turn];
  const up = view(p).discard[0];
  await p.do({ op: "act", action: { type: "take" } });
  await p.do({ op: "act", action: { type: "discard", card: up } });
  assert.match(p.dev.last().message, /just took/);
  w.advance(3 * G.TURN_MS);
  await p.do({ op: "tick" });
  assert.equal(view(p).hands.you.length, 10);
  // Each is told that the computer made that move, and only that one.
  const autos = (x) => x.dev.msgs().filter((m) => m.op === "frames").flatMap((m) => m.frames).flatMap((f) => f.events).filter((e) => e.auto);
  assert.deepEqual(people.map((x) => autos(x).map((e) => [e.type, e.player])), people.map((x) => [["discard", x === p ? "you" : "cpu"]]));
  assert.ok(["cpu", "over"].includes(view(p).phase));
});

t("a guest who leaves before the start frees the seat, for two players or more", async () => {
  for (const game of ["cribbage", "reversi", "mancala", "gin", "tigers", "code", "poker", "hearts", "spades"]) {
    const w = world();
    const host = w.device("host"), bo = w.device("bo"), cy = w.device("cy"), di = w.device("di");
    await host.send({ op: "create", name: "Ann", game });
    const { code, token } = host.last("joined");
    const names = (d) => d.last("lobby").lobby.seats.map((s) => s.name);
    await bo.send({ op: "join", code, name: "Bo", game });
    const more = bo.last("joined").lobby.maxSeats > 2;
    if (more) await cy.send({ op: "join", code, name: "Cy", game });
    await bo.send({ op: "leave", code, token: bo.last("joined").token });
    assert.deepEqual(names(host), more ? ["Ann", "Cy"] : ["Ann"], game);
    if (more) assert.equal(cy.last("lobby").lobby.you, 1);         // moved up a seat, and told so
    await di.send({ op: "join", code, name: "Di", game });
    assert.deepEqual(names(host), more ? ["Ann", "Cy", "Di"] : ["Ann", "Di"], game);
    await host.send({ op: "start", code, token });
    assert.equal(host.msgs().filter((m) => m.op === "error").length, 0, game);
    assert.equal((await w.store.getGame(code)).status, "playing", game);
  }
});

/* ----- Goats and Tigers: who has which side ----- */
t("tigers: whoever starts the table may choose a side; otherwise they take turns", async () => {
  for (const side of ["goats", "tigers", "turns", "lions"]) {
    const w = world();
    const { people: [a, b] } = await setUp(w, "tigers", { side });
    const v = view(a), u = view(b);
    assert.equal(v.s.goats, 1 - u.s.goats);
    assert.equal(v.s.turn, v.s.goats, "the goats go first");
    if (side === "goats" || side === "tigers") assert.equal(v.s.goats, side === "goats" ? 0 : 1);
    const p = v.s.turn === 0 ? a : b, other = p === a ? b : a;
    await other.do({ op: "act", action: { type: "play", at: 625 + 2 } });
    assert.equal(other.dev.last("error").code, "turn");
    for (const at of [625, 2, 999, -1]) { await p.do({ op: "act", action: { type: "play", at } }); assert.equal(p.dev.last().code, "move"); }
    await p.do({ op: "act", action: { type: "play", at: 625 + 2 } });
    assert.equal(view(other).s.b[2], 1);
    assert.equal(view(other).s.turn, 0);
  }
});

/* ----- Crack the Code ----- */
const Code = require("../../../code/engine.js");
t("code: whole games, neither ever sent the other's secret before the end", async () => {
  const w = world();
  const { code, people } = await setUp(w, "code", { spaces: 5, shapes: 7, repeats: false, tries: 8, junk: 1 });
  assert.deepEqual(people[1].dev.last("joined").lobby.options, { spaces: 5, shapes: 7, repeats: false });
  const first = [];
  for (let game = 1; game <= 3; game++) {
    const secrets = [[0, 1, 2, 3, 4], [6, 5, 4, 3, 2]];
    first.push(view(people[0]).first);
    // The second to choose is not told what the first chose.
    await people[1].do({ op: "act", action: { type: "set", code: secrets[1] } });
    assert.deepEqual([view(people[0]).set, view(people[0]).codes], [[false, true], [null, null]]);
    await people[1].do({ op: "act", action: { type: "set", code: secrets[0] } });
    assert.equal(people[1].dev.last("error").code, "turn");
    await people[0].do({ op: "act", action: { type: "set", code: secrets[0] } });
    for (let n = 0; n < 60 && view(people[0]).phase !== "over"; n++) {
      for (const [i, p] of people.entries()) {
        assert.deepEqual(view(p).codes, [secrets[i], null]);
        assert.equal((await w.store.getGame(code)).deadline, null, "no time limit");
      }
      const p = people.find((x) => view(x).turn === 0), v = view(p);
      await p.do({ op: "act", action: { type: "guess", code: Code.choose(v.o, v.guesses[0], "medium") } });
      assert.notEqual(p.dev.last().op, "error");
    }
    const [v, u] = people.map(view);
    assert.equal(v.phase, "over");
    assert.deepEqual(v.codes, [secrets[0], secrets[1]]);
    assert.deepEqual(u.codes, [secrets[1], secrets[0]]);
    assert.equal(v.winner === null ? null : 1 - v.winner, u.winner);
    assert.equal(v.guesses[0].length, v.guesses[1].length);
    for (const p of people) await p.do({ op: "next" });
    assert.equal(view(people[0]).gameNo, game + 1);
  }
  assert.deepEqual(first, [first[0], 1 - first[0], first[0]], "take turns going first");
});

t("code: bad codes are refused and change nothing", async () => {
  const w = world();
  const { code, people: [a, b] } = await setUp(w, "code");
  const refused = async (p, action) => {
    const before = JSON.stringify((await w.store.getGame(code)).t);
    await p.do({ op: "act", action });
    assert.equal(p.dev.last().op, "error", JSON.stringify(action));
    assert.equal(JSON.stringify((await w.store.getGame(code)).t), before);
  };
  for (const c of [[0, 1, 2], [0, 1, 2, 6], [0, 1, 2, 3, 4], [0, 1, 2, "3"], [0, 1, 2, null], "0123", null, {}, [0, 1, 2, 1e99]]) await refused(a, { type: "set", code: c });
  await refused(a, { type: "guess", code: [0, 1, 2, 3] });
  await a.do({ op: "act", action: { type: "set", code: [0, 1, 2, 3] } });
  await b.do({ op: "act", action: { type: "set", code: [3, 2, 1, 0] } });
  const p = view(a).turn === 0 ? a : b;
  await refused(p, { type: "set", code: [0, 0, 0, 0] });
  await refused(p, { type: "guess", code: [9, 0, 0, 0] });
  await refused(p, { type: "__proto__" });
});

t("code: when someone leaves, the computer chooses and guesses for them", async () => {
  const w = world();
  const { people: [a, b] } = await setUp(w, "code");
  await b.do({ op: "leave" });
  await a.do({ op: "act", action: { type: "set", code: [0, 1, 2, 3] } });
  for (let n = 0; n < 80 && view(a).phase !== "over"; n++) {
    assert.equal(view(a).turn, 0);
    await a.do({ op: "act", action: { type: "guess", code: [4, 4, 4, 4] } });
  }
  assert.equal(view(a).phase, "over");
});

t("an invitation works only in its own game", async () => {
  const w = world();
  const a = w.device("a"), b = w.device("b");
  await a.send({ op: "create", name: "Rama", game: "cribbage" });
  await b.send({ op: "join", code: a.last("joined").code, name: "Pal", game: "mancala" });
  assert.equal(b.last("error").code, "wronggame");
  assert.deepEqual(Object.keys(KINDS), ["poker", "hearts", "spades", "cribbage", "reversi", "mancala", "tigers", "code", "gin"]);
});

(async () => {
  for (const [name, fn] of tests) {
    const t0 = Date.now();
    await fn();
    console.log(`  ok  ${name} (${Date.now() - t0} ms)`);
  }
  console.log(`${tests.length} two-player server tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });
