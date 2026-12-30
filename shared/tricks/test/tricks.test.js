// Run with: node shared/tricks/test/tricks.test.js [games]
// The rules of Hearts and Spades, the computer players, the views and the offline table.
const assert = require("assert");
const T = require("../engine.js");
const AI = require("../ai.js");
const V = require("../view.js");
const Local = require("../table-local.js");
const Cards = require("../../cards.js");

const GAMES = Number(process.argv[2]) || 60;
let seed = 11;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const t0 = Date.now();
const t = (name, fn) => { const s = Date.now(); fn(); console.log(`  ok  ${name} (${Date.now() - s} ms)`); };
const four = () => ["You", "Rose", "Hank", "Mae"].map((name) => ({ name }));
const randomMove = (tb, i) => {
  if (tb.phase === "pass" || tb.phase === "swap") { const h = tb.players[i].hand.slice().sort(() => rnd() - 0.5); return { type: "pass", cards: h.slice(0, tb.phase === "pass" ? 3 : 2) }; }
  if (tb.phase === "blind") return { type: "blind", blind: rnd() < 0.3 && !tb.players[T.partner(i)].blind };
  if (tb.phase === "bid") return { type: "bid", bid: 1 + Math.floor(rnd() * 4) };
  const L = T.legal(tb, i);
  return { type: "play", card: L[Math.floor(rnd() * L.length)] };
};
// Play a whole game; players listed in "smart" use the computer player, the rest play at random.
function playGame(game, smart, check) {
  const tb = T.newTable(four(), { game });
  for (let hands = 0; hands < 200 && tb.phase !== "over"; hands++) {
    T.startHand(tb, rnd);
    for (let k = 0; k < 400 && !T.isOver(tb); k++) {
      const i = T.pending(tb)[0];
      const a = smart.includes(i) ? AI.decide(tb, i, rnd) : randomMove(tb, i);
      if (check) check(tb, i, a);
      T.act(tb, i, a);
    }
    assert.ok(T.isOver(tb), "hand finished");
  }
  assert.equal(tb.phase, "over");
  return tb;
}

t("cards are dealt 13 each, all 52, and every trick follows the rules", () => {
  for (const game of ["hearts", "spades"]) {
    for (let g = 0; g < 10; g++) {
      playGame(game, [0, 2], (tb, i, a) => {
        if (tb.phase === "play" && tb.trick.length === 0 && tb.tricks.length === 0) {
          const all = tb.players.flatMap((p) => p.hand);
          assert.equal(new Set(all).size, 52);
          tb.players.forEach((p) => assert.equal(p.hand.length, 13));
        }
        if (a.type === "play") {
          assert.ok(T.legal(tb, i).includes(a.card), "the computer only plays legal cards");
          const hand = tb.players[i].hand;
          if (tb.trick.length) {
            const led = Cards.suit(tb.trick[0].card);
            if (hand.some((c) => Cards.suit(c) === led)) assert.equal(Cards.suit(a.card), led, "follows suit");
          }
        }
      });
    }
  }
});

t("Hearts: the 2 of clubs leads, no points on the first trick, hearts must be broken", () => {
  const tb = T.newTable(four(), { game: "hearts" });
  tb.dealer = 2;   // hand 1 will pass left; make it hand 4 (no pass)
  tb.handNo = 3;
  T.startHand(tb, rnd);
  assert.equal(tb.phase, "play");
  assert.equal(tb.passDir, "none");
  const lead = tb.toAct;
  assert.ok(tb.players[lead].hand.includes(T.TWO_C));
  assert.deepEqual(T.legal(tb, lead), [T.TWO_C]);
  assert.throws(() => T.act(tb, (lead + 1) % 4, { type: "play", card: tb.players[(lead + 1) % 4].hand[0] }));
  // A made-up position: player 1 has no clubs on the first trick.
  const t2 = T.newTable(four(), { game: "hearts" });
  Object.assign(t2, { phase: "play", toAct: 1, trick: [{ player: 0, card: T.TWO_C }] });
  t2.players[1].hand = [T.QS, 13, 14, 26];     // Q♠, A♥, 2♥, A♦
  assert.deepEqual(T.legal(t2, 1), [26]);
  t2.players[1].hand = [T.QS, 13, 14];
  assert.deepEqual(T.legal(t2, 1).sort(), [13, 14]);
  // Leading before hearts are broken.
  const t3 = T.newTable(four(), { game: "hearts" });
  Object.assign(t3, { phase: "play", toAct: 0, tricks: [{}] });
  t3.players[0].hand = [13, 14, 39];
  assert.deepEqual(T.legal(t3, 0), [39]);
  t3.players[0].hand = [13, 14];
  assert.deepEqual(T.legal(t3, 0), [13, 14]);
  assert.match(T.whyNot(Object.assign(t3, { players: t3.players.map((p, i) => i ? p : Object.assign({}, p, { hand: [13, 39] })) }), 0, 13), /Hearts can't be led/);
});

t("Hearts: passing goes left, right, across, then none, and the cards arrive", () => {
  const tb = T.newTable(four(), { game: "hearts" });
  for (const dir of ["left", "right", "across", "none", "left"]) {
    T.startHand(tb, rnd);
    assert.equal(tb.passDir, dir);
    if (dir !== "none") {
      assert.deepEqual(T.pending(tb), [0, 1, 2, 3]);
      const picks = tb.players.map((p) => p.hand.slice(0, 3));
      assert.throws(() => T.act(tb, 0, { type: "pass", cards: [picks[0][0], picks[0][0], picks[0][1]] }));
      assert.throws(() => T.act(tb, 0, { type: "pass", cards: picks[1] }));
      picks.forEach((cs, i) => T.act(tb, i, { type: "pass", cards: cs }));
      picks.forEach((cs, i) => {
        const to = (i + T.DIR_OFFSET[dir]) % 4;
        assert.deepEqual(tb.players[to].received, cs.slice().sort(T.byHand));
        for (const c of cs) assert.ok(tb.players[to].hand.includes(c));
      });
    }
    assert.equal(tb.phase, "play");
    while (!T.isOver(tb)) { const i = T.pending(tb)[0]; T.act(tb, i, AI.decide(tb, i)); }
  }
});

t("Hearts scoring: 26 points a hand, and shooting the moon gives everyone else 26", () => {
  for (let g = 0; g < 20; g++) {
    const tb = playGame("hearts", [0, 1, 2, 3]);
    for (const h of tb.handLog) {
      assert.equal(h.points.reduce((a, b) => a + b, 0), 26);
      if (h.moon >= 0) assert.deepEqual(h.added.filter((x) => x === 26).length, 3);
    }
    assert.ok(tb.players.some((p) => p.score >= 100));
    const low = Math.min(...tb.players.map((p) => p.score));
    assert.deepEqual(tb.winners, [0, 1, 2, 3].filter((i) => tb.players[i].score === low));
  }
  // The moon, made up.
  const tb = T.newTable(four(), { game: "hearts" });
  tb.players.forEach((p, i) => { p.points = i === 2 ? 26 : 0; });
  tb.tricks = new Array(12).fill({});
  Object.assign(tb, { phase: "play", toAct: 0, trick: [{ player: 1, card: 40 }, { player: 2, card: 39 }, { player: 3, card: 41 }] });
  tb.players[0].hand = [42];
  T.act(tb, 0, { type: "play", card: 42 });       // 3♣ loses to A♣ (39): player 2 takes it
  assert.deepEqual(tb.result.added, [26, 26, 0, 26]);
  assert.equal(tb.result.moon, 2);
});

// A Hearts table part way through: hands by card name ("AS KH 10D"), points so far,
// who won each trick so far, and the trick on the table.
const C = (x) => { const r = x.slice(0, -1), su = "SHDC".indexOf(x.slice(-1)); return su * 13 + ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].indexOf(r); };
const cards = (x) => x.split(" ").filter(Boolean).map(C);
function heartsAt(hands, points, winners, trick, toAct, played) {
  const tb = T.newTable(four(), { game: "hearts" });
  tb.players.forEach((p, i) => { p.hand = cards(hands[i]); p.points = points[i]; });
  const old = cards(played || "");
  tb.tricks = winners.map((w, k) => ({ leader: w, winner: w, points: 0, cards: old.slice(k * 4, k * 4 + 4).map((card, j) => ({ player: (w + j) % 4, card })) }));
  tb.tricks.forEach((tr) => { if (!tr.cards.length) tr.cards = [{ player: tr.winner, card: C("2C") }]; });
  Object.assign(tb, { phase: "play", broken: true, toAct, trick: trick.map(([player, c]) => ({ player, card: C(c) })) });
  return tb;
}

t("Hearts AI: a very strong hand goes for the moon, an ordinary one doesn't", () => {
  const strong = "AS KS QS AH KH QH JH 10H AD KD 3D 4C 2C";
  const tb = T.newTable(four(), { game: "hearts" });
  T.startHand(tb, rnd);
  tb.players[0].hand = cards(strong);
  let d = AI.decide(tb, 0);
  assert.match(d.why, /moon/);
  assert.deepEqual(d.cards.slice().sort((a, b) => a - b), cards("3D 4C 2C").sort((a, b) => a - b));
  tb.players[0].hand = cards("AS 9S 4S QH 7H 3H KD 8D 5D 2D JC 6C 3C");
  assert.doesNotMatch(AI.decide(tb, 0).why, /moon/);
  // In play: lead what can't be beaten; and stop trying once someone else has a point.
  const hands = ["AS KS QS AH KH QH JH AD KD AC", "", "", ""];
  d = AI.decide(heartsAt(hands, [3, 0, 0, 0], [0, 0, 0], [], 0), 0);
  assert.match(d.why, /You have all 3 points so far, so keep going for the moon/);
  assert.doesNotMatch(AI.decide(heartsAt(hands, [3, 1, 0, 0], [0, 0, 0], [], 0), 0).why, /moon/);
});

t("Hearts AI: someone on the way to the moon gets stopped", () => {
  const w = [1, 1, 1, 1, 1];
  // Player 1 has every point and leads a heart: the last player takes it, as cheaply as possible.
  let d = AI.decide(heartsAt(["AH KH 3H 5C 6C 7D 8D 9D", "", "", ""], [0, 18, 0, 0], w, [[1, "QH"], [2, "4H"], [3, "5H"]], 0), 0);
  assert.equal(d.card, C("KH"));
  assert.match(d.why, /may be shooting the moon/);
  // Someone else is winning the trick: give them a heart.
  d = AI.decide(heartsAt(["9H 3H 5C 6C 7C 8C 9C 10C", "", "", ""], [0, 18, 0, 0], w, [[1, "9D"], [2, "KD"], [3, "4D"]], 0), 0);
  assert.equal(d.card, C("3H"));
  // The points are shared, or they've stopped winning tricks: play the ordinary way.
  const same = (pts, win) => AI.decide(heartsAt(["AH KH 3H 5C 6C 7D 8D 9D", "", "", ""], pts, win, [[1, "QH"], [2, "4H"], [3, "5H"]], 0), 0).card;
  assert.equal(same([0, 17, 1, 0], w), C("3H"));
  assert.equal(same([0, 18, 0, 0], [1, 1, 1, 2, 3]), C("3H"));
});

t("Hearts AI: moons happen now and then, and the hint sees the same as the player", () => {
  let moons = 0, n = 0;
  const tb = T.newTable(four(), { game: "hearts" });
  for (; n < 300; n++) {
    tb.phase = "done"; tb.players.forEach((p) => { p.score = 0; });
    T.startHand(tb, rnd);
    while (!T.isOver(tb)) {
      const i = T.pending(tb)[0], d = AI.decide(tb, i);
      if (n < 40) assert.deepEqual(AI.decide(V.view(tb, i), i), d);
      T.act(tb, i, d);
    }
    if (tb.result.moon >= 0) moons++;
  }
  assert.ok(moons >= 6 && moons <= 45, `${moons} moons in ${n} hands`);
});

t("Spades scoring: contracts, sets, bags and nil", () => {
  // Drive endHand through a real last trick.
  const finish = (bids, taken, bags) => {
    const tb = T.newTable(four(), { game: "spades" });
    tb.players.forEach((p, i) => { p.bid = bids[i]; p.taken = taken[i]; });
    if (bags) tb.teams[0].bags = bags;
    tb.tricks = new Array(12).fill({});
    // Last trick: player 0 leads A♠ and wins it.
    tb.players.forEach((p, i) => { p.hand = [[0, 1, 2, 3][i]]; });
    Object.assign(tb, { phase: "play", toAct: 0, broken: true });
    for (let i = 0; i < 4; i++) T.act(tb, i, { type: "play", card: tb.players[i].hand[0] });
    return tb.result.teams;
  };
  // Team 0 bids 4+3=7, takes 8 (incl. last trick): 70 + 1 bag. Team 1 bids 2+2, takes 5: 40 + 1.
  let r = finish([4, 2, 3, 2], [4, 3, 3, 2]);
  assert.equal(r[0].points, 71); assert.equal(r[0].bags, 1);
  assert.equal(r[1].points, 41);
  // Set: team 1 bids 6, takes 5.
  r = finish([4, 3, 3, 3], [4, 3, 3, 2]);
  assert.equal(r[1].points, -60); assert.ok(r[1].set);
  // Bags: 9 already, 2 more: -100.
  r = finish([2, 2, 2, 2], [4, 2, 2, 2], 9);
  assert.equal(r[0].points, 40 + 3 - 100); assert.equal(r[0].bags, 2); assert.equal(r[0].bagPenalty, 1);
  // Nil made and failed. Player 2 bids nil and takes none; player 3 bids nil and takes 1.
  r = finish([5, 4, 0, 0], [7, 4, 0, 1]);
  assert.equal(r[0].points, 100 + 50 + 3);
  assert.equal(r[1].points, -100 + 40 + 1);
});

t("Spades: spades can't be led until broken; the game ends at 500 or -200", () => {
  const tb = T.newTable(four(), { game: "spades" });
  Object.assign(tb, { phase: "play", toAct: 0 });
  tb.players[0].hand = [0, 1, 40];
  assert.deepEqual(T.legal(tb, 0), [40]);
  tb.players[0].hand = [0, 1];
  assert.deepEqual(T.legal(tb, 0), [0, 1]);
  for (let g = 0; g < 10; g++) {
    const x = playGame("spades", [0, 1, 2, 3]);
    const [a, b] = x.teams.map((k) => k.score);
    assert.ok(a >= 500 || b >= 500 || a <= -200 || b <= -200);
    assert.deepEqual(x.winners, a > b ? [0, 2] : [1, 3]);
    for (const h of x.handLog) assert.equal(h.taken.reduce((s, k) => s + k, 0), 13);
  }
});

t("Spades blind nil: offered only when 100 behind, cards hidden until decided, ±200, then a 2-card swap", () => {
  const tb = T.newTable(four(), { game: "spades" });
  T.startHand(tb, rnd);
  assert.equal(tb.phase, "bid", "level scores: no blind nil");
  // Finish that hand, then put team 1 (seats 1 and 3) 150 behind.
  while (!T.isOver(tb)) { const i = T.pending(tb)[0]; T.act(tb, i, AI.decide(tb, i)); }
  tb.teams[0].score = 150; tb.teams[1].score = 0;
  T.startHand(tb, rnd);
  assert.equal(tb.phase, "blind");
  assert.deepEqual(T.pending(tb), [1, 3]);
  // Deciding means not having seen your cards.
  assert.deepEqual(V.view(tb, 1).players[1].hand, []);
  assert.equal(V.view(tb, 1).players[1].count, 13);
  assert.equal(V.view(tb, 0).players[0].hand.length, 13);
  assert.throws(() => T.act(tb, 0, { type: "blind", blind: true }));
  T.act(tb, 1, { type: "blind", blind: true });
  assert.equal(V.view(tb, 1).players[1].hand.length, 13, "decided: the cards show");
  assert.equal(tb.phase, "bid", "one blind nil per team: the partner isn't asked");
  assert.equal(tb.players[3].blind, false);
  assert.equal(V.view(tb, 3).players[3].hand.length, 13);
  assert.equal(tb.players[1].bid, 0);
  while (tb.phase === "bid") { const i = T.pending(tb)[0]; assert.notEqual(i, 1, "a blind nil bidder isn't asked again"); T.act(tb, i, AI.decide(tb, i)); }
  assert.equal(tb.phase, "swap");
  assert.deepEqual(T.pending(tb), [1, 3]);
  const give1 = AI.decide(tb, 1).cards, give3 = AI.decide(tb, 3).cards;
  assert.equal(give1.length, 2);
  assert.throws(() => T.act(tb, 0, { type: "pass", cards: tb.players[0].hand.slice(0, 2) }));
  assert.throws(() => T.act(tb, 1, { type: "pass", cards: tb.players[1].hand.slice(0, 3) }));
  T.act(tb, 1, { type: "pass", cards: give1 });
  T.act(tb, 3, { type: "pass", cards: give3 });
  assert.equal(tb.phase, "play");
  for (const c of give1) assert.ok(tb.players[3].hand.includes(c));
  for (const c of give3) assert.ok(tb.players[1].hand.includes(c));
  assert.deepEqual(tb.players[1].received, give3.slice().sort(T.byHand));
  tb.players.forEach((p) => assert.equal(p.hand.length, 13));
  while (!T.isOver(tb)) { const i = T.pending(tb)[0]; T.act(tb, i, AI.decide(tb, i)); }
  const nil = tb.result.teams[1].nils[0];
  assert.equal(nil.blind, true);
  const other = tb.players[3].taken, p3 = tb.players[3].bid;
  const contract = other >= p3 ? 10 * p3 + (other - p3) : -10 * p3;
  assert.equal(tb.result.teams[1].points, (nil.made ? 200 : -200) + nil.taken + contract - 100 * tb.result.teams[1].bagPenalty);
  // Against the computer, you decide before your computer partner does.
  for (const yes of [true, false]) {
    let saved = null, seen = [];
    const table = Local.create({ game: "spades", load: () => saved, save: (k, v) => { saved = v; }, opponents: four().slice(1), onFrames: (f) => { seen = f; }, random: rnd });
    table.newGame({});
    saved.t.phase = "done"; saved.t.teams[0].score = 0; saved.t.teams[1].score = 250;   // far enough behind for Hank to want it
    table.nextHand();
    assert.equal(table.current().phase, "blind");
    assert.deepEqual(T.pending(table.current()), [0, 2], "Hank waits for you");
    table.act({ type: "blind", blind: yes });
    assert.equal(table.current().players[2].blind, !yes, yes ? "Hank isn't asked" : "then Hank may bid it");
    assert.notEqual(table.current().phase, "blind");
    assert.ok(seen.length);
  }
  // Switched off: never offered.
  const off = T.newTable(four(), { game: "spades", blindNil: false });
  off.phase = "done"; off.teams[0].score = 300;
  T.startHand(off, rnd);
  assert.equal(off.phase, "bid");
});

t("Spades AI: the others' bids tip a close bid, but not a clear one", () => {
  const bidWith = (hand, bids) => {
    const tb = T.newTable(four(), { game: "spades" });
    T.startHand(tb, rnd);
    tb.players[0].hand = hand;
    bids.forEach((b, k) => { tb.players[k + 1].bid = b; });
    tb.toAct = 0;
    return AI.decide(tb, 0);
  };
  // Hands worth just too little to bid 3, just enough, and clearly three.
  const find = (lo, hi) => { for (;;) { const h = Cards.shuffled(rnd).slice(0, 13); const e = AI.estimate(h); if (e >= lo && e <= hi) return h; } };
  const under = find(2.45, 2.6), over = find(2.7, 2.8), clear = find(2.95, 3.05);
  assert.equal(bidWith(under, [3, 3, 3]).bid, 2);
  const up = bidWith(under, [2, 2, 1]);
  assert.equal(up.bid, 3); assert.match(up.why, /bid low/);
  const down = bidWith(over, [4, 4, 3]);
  assert.equal(down.bid, 2); assert.match(down.why, /bid high/);
  assert.equal(bidWith(over, [0, 3, 3]).bid, 3, "a nil bid isn't counted as a low bid");
  for (const bids of [[1, 1, 1], [3, 3, 3], [4, 3, 3]]) { const d = bidWith(clear, bids); assert.equal(d.bid, 3); assert.doesNotMatch(d.why, /That's close/); }
});

t("Spades AI: a king in a long suit counts for less, and a hand worth under 2 and a half bids 2", () => {
  const c = (s, h) => s * 13 + (h === 13 ? 0 : h);
  const hand = [[0, 3], [0, 4], [0, 5], [0, 6], [1, 1], [1, 4], [1, 8], [1, 10], [1, 12], [3, 6], [3, 8], [2, 2], [2, 12]].map(([s, h]) => c(s, h));
  const tb = T.newTable(four(), { game: "spades" });
  T.startHand(tb, rnd);
  tb.players[0].hand = hand; tb.toAct = 0;
  assert.equal(AI.decide(tb, 0).bid, 2);
  const king = (len) => AI.estimate([c(1, 12), ...[1, 2, 3, 4, 5].slice(0, len - 1).map((h) => c(1, h))]);
  assert.ok(king(2) > king(4) && king(4) > king(5) && king(5) > king(6));
});

t("Spades AI: once its own bid is made, it goes for setting the others when that's in reach", () => {
  const c = (s, h) => s * 13 + (h === 13 ? 0 : h);  // h: 2 is 1 ... king 12, ace 13
  // Three tricks left; seat 0's team has made its bid of 3. Seat 3 led the 9 of hearts; seat 0 can win with the king or duck.
  const at = (oppTaken) => {
    const tb = T.newTable(four(), { game: "spades" });
    T.startHand(tb, rnd);
    [[c(1, 12), c(1, 2), c(2, 3)], [c(1, 4), c(2, 5), c(3, 6)], [c(1, 5), c(2, 6), c(3, 7)], [c(2, 7), c(3, 8)]].forEach((h, i) => { tb.players[i].hand = h; });
    [2, 4, 1, 3].forEach((b, i) => { tb.players[i].bid = b; });
    tb.players[0].taken = 10 - oppTaken; tb.players[1].taken = oppTaken;
    tb.phase = "play"; tb.leader = 3; tb.toAct = 0; tb.trick = [{ player: 3, card: c(1, 8) }];
    return tb;
  };
  const set = AI.decide(at(4), 0);                 // they need all 3
  assert.equal(set.card, c(1, 12)); assert.match(set.why, /all 3 tricks left: take one more to set them/);
  const made = AI.decide(at(7), 0);                // they've made 7 already
  assert.equal(made.card, c(1, 2)); assert.match(made.why, /bags/);
  const already = AI.decide(at(3), 0);             // they need 4 of 3: set already
  assert.equal(already.card, c(1, 2)); assert.match(already.why, /bags/);
  assert.deepEqual(AI.decide(V.view(at(4), 0), 0), set, "the Hint sees the same");
});

t("the computer players beat players who play at random", () => {
  // Hearts: seats 0 and 2 smart, 1 and 3 random. Lower is better.
  let smart = 0, dumb = 0;
  for (let g = 0; g < GAMES; g++) {
    const tb = playGame("hearts", [0, 2]);
    smart += tb.players[0].score + tb.players[2].score;
    dumb += tb.players[1].score + tb.players[3].score;
  }
  console.log(`      Hearts: computer players average ${(smart / GAMES / 2).toFixed(1)} points a game, random players ${(dumb / GAMES / 2).toFixed(1)}`);
  assert.ok(smart < dumb * 0.75);
  let won = 0;
  for (let g = 0; g < GAMES; g++) if (playGame("spades", [0, 2]).winners[0] === 0) won++;
  console.log(`      Spades: the computer team won ${won} of ${GAMES} games against a random team`);
  assert.ok(won > GAMES * 0.8);
});

t("a view shows your own cards only; other hands become counts", () => {
  for (const game of ["hearts", "spades"]) {
    const tb = T.newTable(four(), { game });
    T.startHand(tb, rnd);
    for (let k = 0; k < 200 && !T.isOver(tb); k++) {
      for (let s = 0; s < 4; s++) {
        const v = V.view(tb, s);
        assert.equal(v.me, s);
        assert.equal(v.events, undefined);
        v.players.forEach((p, i) => {
          if (i === s) assert.deepEqual(p.hand, tb.players[i].hand);
          else { assert.deepEqual(p.hand, []); assert.equal(p.pick, null); assert.deepEqual(p.received, []); assert.equal(p.count, tb.players[i].hand.length); }
        });
        // The Hint works on a view and agrees with the real table.
        if (T.pending(tb).includes(s)) assert.deepEqual(AI.decide(v, s).card, AI.decide(tb, s).card);
      }
      const i = T.pending(tb)[0];
      T.act(tb, i, AI.decide(tb, i));
    }
  }
});

t("swap test: two games that differ only in another player's cards look the same to you", () => {
  for (let g = 0; g < 30; g++) {
    const a = T.newTable(four(), { game: "spades" });
    T.startHand(a, rnd);
    const b = JSON.parse(JSON.stringify(a));
    // Swap one card between seats 1 and 3 (same suit, so the same plays stay legal).
    const h1 = b.players[1].hand, h3 = b.players[3].hand;
    const k1 = h1.findIndex((c) => h3.some((d) => Cards.suit(d) === Cards.suit(c)));
    if (k1 < 0) continue;
    const k3 = h3.findIndex((d) => Cards.suit(d) === Cards.suit(h1[k1]));
    [h1[k1], h3[k3]] = [h3[k3], h1[k1]];
    h1.sort(T.byHand); h3.sort(T.byHand);
    assert.deepEqual(V.view(a, 0), V.view(b, 0));
    assert.deepEqual(V.view(a, 2), V.view(b, 2));
  }
});

t("a new game after a finished one uses the points chosen now", () => {
  let st = null;
  const table = Local.create({ game: "hearts", load: () => st, save: (k, v) => { st = v; }, opponents: ["Rose", "Hank", "Mae"].map((name) => ({ name })), onFrames() {} });
  table.newGame({ target: 100 });
  table.nextHand({ target: 50 });                   // mid-game: nothing changes
  assert.equal(table.current().target, 100);
  for (let k = 0; k < 5000 && table.current().phase !== "over"; k++) {
    const v = table.current();
    if (T.isOver(v)) table.nextHand({ target: 50 }); else table.act(AI.decide(v, 0));
    assert.equal(table.current().target, 100);
  }
  assert.equal(table.current().phase, "over");
  table.nextHand({ target: 50 });
  assert.equal(table.current().target, 50);
});

t("the offline table plays whole games through views", () => {
  for (const game of ["hearts", "spades"]) {
    const store = {};
    let last = null;
    const table = Local.create({ game, random: rnd, load: (k, d) => (k in store ? JSON.parse(store[k]) : d), save: (k, v) => { store[k] = JSON.stringify(v); },
      opponents: [{ name: "Rose" }, { name: "Hank" }, { name: "Mae" }], onFrames: (fs) => { if (fs.length) last = fs[fs.length - 1].view; } });
    table.newGame({});
    for (let k = 0; k < 2000 && last.phase !== "over"; k++) {
      if (T.isOver(last)) { table.nextHand(); continue; }
      assert.ok(T.pending(last).includes(0) || last.phase === "pass", "it's your turn after every batch");
      table.act(AI.decide(last, 0, rnd));
      assert.ok(!JSON.stringify(store.table).includes("\"view\""));
    }
    assert.equal(last.phase, "over");
    // A reload picks the game up from storage.
    const again = Local.create({ game, load: (k, d) => (k in store ? JSON.parse(store[k]) : d), save: () => {}, opponents: [], onFrames: () => {} });
    assert.ok(again.hasGame());
    assert.equal(again.current().phase, "over");
    // A saved game of the other kind is ignored.
    const other = Local.create({ game: game === "hearts" ? "spades" : "hearts", load: (k, d) => (k in store ? JSON.parse(store[k]) : d), save: () => {}, opponents: [], onFrames: () => {} });
    assert.ok(!other.hasGame());
  }
});

console.log(`All trick-game tests passed (${Date.now() - t0} ms).`);
