// node tigers/test/engine.test.js [rules]      (rules: skip checking how well each level plays)
"use strict";
const assert = require("assert");
const T = require("../engine.js");
let seed = 11;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const board = (rows) => rows.join("").split("").map((x) => ({ ".": 0, G: 1, T: 2 }[x]));
const at = (rows, turn, x) => Object.assign(T.start(0), { b: board(rows), turn, hand: 0 }, x);
const mv = (a, z) => a * 25 + z;

// The start: tigers in the corners, and the goats go first, whoever has them.
let s = T.start(0);
assert.deepEqual(s.b, board(["T...T", ".....", ".....", ".....", "T...T"]));
assert.deepEqual([s.turn, s.goats, s.hand], [0, 0, 20]);
assert.deepEqual([T.start(1).turn, T.start(1).goats], [1, 1]);
assert.equal(T.start(1, { side: "goats" }).goats, 0);
assert.equal(T.start(0, { side: "tigers" }).goats, 1);
assert.equal(T.moves(s).length, 21);
assert.ok(T.moves(s).every((m) => T.from(m) === null));

// The lines: 4 across or down everywhere, and diagonals from every other point only.
assert.deepEqual(T.NEXT.map((x) => x.length), [3, 3, 5, 3, 3, 3, 8, 4, 8, 3, 5, 4, 8, 4, 5, 3, 8, 4, 8, 3, 3, 3, 5, 3, 3]);
T.NEXT.forEach((list, a) => list.forEach((z) => assert.ok(T.NEXT[z].includes(a))));
T.JUMPS.forEach((list, a) => list.forEach(([mid, z]) => { assert.equal(mid, (a + z) / 2); assert.ok(T.NEXT[a].includes(mid) && T.NEXT[mid].includes(z)); }));

// Goats can't walk until all twenty are down. Tigers can always walk or jump.
s = T.play(s, T.PUT + 6);
assert.deepEqual([s.hand, s.b[6], s.turn], [19, 1, 1]);
assert.ok(T.moves(s).includes(mv(0, 12)), "a tiger can jump the goat beside it");
assert.deepEqual(T.inDanger(s.b), [6]);
const took = T.play(s, mv(0, 12));
assert.deepEqual([took.taken, took.b[6], took.b[0], took.b[12], took.hand], [1, 0, 0, 2, 19]);
assert.ok(T.moves(took).every((m) => T.from(m) === null), "still putting goats down");
assert.throws(() => T.play(took, mv(12, 6)));
assert.throws(() => T.play(s, mv(0, 2)), "no jumping over nothing");
// Not over a tiger, over two goats, or along a line that isn't there.
let j = T.moves(at(["TT...", ".....", ".....", ".....", "..TT."], 1));
assert.ok(!j.includes(mv(0, 2)));
j = T.moves(at(["TGGT.", ".....", ".....", ".....", "...TT"], 1));
assert.ok(!j.includes(mv(0, 2)) && !j.includes(mv(0, 3)));
j = T.moves(at([".T...", "..G..", ".....", ".....", "..TTT"], 1));
assert.ok(!j.includes(mv(1, 7)) && !j.includes(mv(1, 13)), "point 2 has no diagonals");
// A goat walks one step along a line, and never jumps.
assert.deepEqual(T.moves(at(["TGG.T", ".....", ".....", ".....", "T...T"], 0)).sort((x, y) => x - y), [mv(1, 6), mv(2, 3), mv(2, 6), mv(2, 7), mv(2, 8)]);

// The fifth goat wins it for the tigers.
s = T.play(at(["TG..T", ".....", ".....", ".....", "T..GT"], 1, { taken: 4 }), mv(0, 2));
assert.deepEqual([s.over, s.winner, s.why, T.score(s)[1]], [true, 1, "taken", 5]);
assert.deepEqual(T.moves(s), []);
// All four tigers shut in wins it for the goats.
s = at(["TTGG.", "TTGG.", "GGG..", "GGG.G", "....."], 0);
assert.equal(T.trapped(s.b).length, 3);
s = T.play(s, mv(19, 18));
assert.deepEqual([s.over, s.winner, s.why], [true, 0, "trapped"]);
assert.deepEqual(T.score(s), [4, 0]);
// Three times in the same position is a tie.
s = at(["T...T", ".....", "..G..", ".....", "T...T"], 0, { taken: 4 });
for (let k = 0; !s.over; k++) { s = T.play(s, [mv(12, 11), mv(0, 1), mv(11, 12), mv(1, 0)][k % 4]); assert.ok(k < 12); }
assert.deepEqual([s.winner, s.why], [null, "again"]);
// Seen from the other side.
s = T.play(T.start(0), T.PUT + 2);
assert.deepEqual(T.flip(T.flip(s)), s);
assert.deepEqual([T.flip(s).goats, T.flip(s).turn], [1, 0]);
assert.deepEqual(T.play(T.flip(s), mv(0, 5)), T.flip(T.play(s, mv(0, 5))), "the same game from either side");

// Whole games, checking that everything adds up. 1: the tigers won, -1: the goats, 0: a tie.
function game(goats, tigers, ms, start) {
  let g = start || T.start(0), n = 0;
  while (!g.over) {
    const m = T.choose(g, g.turn === g.goats ? goats : tigers, rnd, ms);
    assert.ok(T.moves(g).includes(m));
    const before = JSON.stringify(g);
    const next = T.play(g, m);
    assert.equal(JSON.stringify(g), before, "a move leaves the old state alone");
    g = next;
    assert.equal(g.b.filter((x) => x === 2).length, 4);
    assert.equal(g.b.filter((x) => x === 1).length + g.hand + g.taken, 20);
    assert.ok(g.over || T.moves(g).length);
    assert.ok(++n < 1200);
  }
  return g.winner === null ? 0 : g.winner === g.goats ? -1 : 1;
}
for (let i = 0; i < 60; i++) game("easy", "easy");
if (process.argv[2] !== "rules") {
  const tally = (a, b, n, ms) => { const r = { goats: 0, tigers: 0, tie: 0 }; for (let i = 0; i < n; i++) { const w = game(a, b, ms); r[w < 0 ? "goats" : w ? "tigers" : "tie"]++; } return r; };
  for (const [hi, lo, n, ms] of [["medium", "easy", 30], ["hard", "medium", 6, 40]]) {
    const x = tally(hi, lo, n, ms), y = tally(lo, hi, n, ms);
    console.log(`${hi} goats v ${lo} tigers`, x, `| ${lo} goats v ${hi} tigers`, y);
    const points = x.goats + y.tigers + (x.tie + y.tie) / 2;
    assert.ok(points / (2 * n) > 0.6, `${hi} should beat ${lo}`);
  }
  console.log("easy v easy", tally("easy", "easy", 30));
}
console.log("Goats and Tigers: all tests passed");
