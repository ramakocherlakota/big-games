// node code/test/engine.test.js [rules]      (rules: skip checking how well each level plays)
"use strict";
const assert = require("assert");
const C = require("../engine.js");
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

// Clues, with shapes that come more than once counted once each.
for (const [s, g, c] of [
  [[0, 1, 2, 3], [0, 1, 2, 3], [4, 0]], [[0, 1, 2, 3], [3, 2, 1, 0], [0, 4]], [[0, 1, 2, 3], [4, 4, 5, 5], [0, 0]],
  [[0, 0, 1, 1], [0, 1, 0, 0], [1, 2]], [[0, 0, 1, 2], [0, 3, 0, 0], [1, 1]], [[1, 2, 3, 3], [3, 3, 3, 3], [2, 0]],
  [[5, 5, 5, 1, 0, 0], [5, 1, 5, 5, 0, 2], [3, 2]],
]) { assert.deepEqual(C.clue(s, g), c); assert.deepEqual(C.clue(g, s), c, "the same both ways round"); }

// What may be chosen.
assert.deepEqual(C.options(), { spaces: 4, shapes: 6, repeats: true, tries: 10 });
assert.deepEqual(C.options({ spaces: 99, shapes: "x", repeats: false, tries: 0 }), { spaces: 4, shapes: 6, repeats: false, tries: 0 });
assert.equal(C.options({ spaces: 6, shapes: 4, repeats: false }).repeats, true, "six places need repeats with four shapes");
const o = C.options({ repeats: false });
assert.ok(C.valid(o, [0, 1, 2, 5]));
for (const bad of [[0, 0, 1, 2], [0, 1, 2], [0, 1, 2, 6], [0, 1, 2, -1], [0, 1, 2, 1.5], "0123", null, [0, 1, 2, "3"]]) assert.ok(!C.valid(o, bad));

// Every code that fits, against trying them all.
for (const x of [{ spaces: 4, shapes: 6 }, { spaces: 3, shapes: 5, repeats: false }, { spaces: 5, shapes: 4 }]) {
  const op = C.options(x), all = C.fitting(op, [], Infinity).list;
  assert.equal(all.length, op.repeats ? op.shapes ** op.spaces : 60);
  for (let k = 0; k < 25; k++) {
    const secret = C.randomCode(op, rnd), gs = [];
    for (let n = 0; n < 3; n++) { const g = C.randomCode(op, rnd); gs.push({ g, c: C.clue(secret, g) }); }
    const slow = all.filter((c) => gs.every((y) => String(C.clue(c, y.g)) === String(y.c)));
    const fast = C.fitting(op, gs, Infinity);
    assert.deepEqual(fast.list, slow);
    assert.equal(fast.count, slow.length);
    assert.ok(slow.some((c) => String(c) === String(secret)));
    assert.equal(C.clash(gs, secret), -1);
    const h = C.hint(op, gs, rnd);
    assert.equal(h.count, slow.length);
    assert.equal(C.clash(gs, h.code), -1);
  }
}

// Alone: cracked, or out of guesses.
let t = C.newTable(["You", "the computer"], { tries: 8 }, true);
C.startGame(t, rnd);
assert.equal(C.view(t, 0).codes[1], null);
assert.ok(!JSON.stringify(C.view(t, 0)).includes(JSON.stringify(t.codes[1])));
t.codes[1] = [0, 1, 2, 3];
for (let k = 0; k < 7; k++) C.act(t, 0, { type: "guess", code: [4, 4, 4, 4] });
assert.equal(t.phase, "play");
const won = JSON.parse(JSON.stringify(t));
C.act(won, 0, { type: "guess", code: [0, 1, 2, 3] });
assert.deepEqual([won.phase, won.winner], ["over", 0]);
C.act(t, 0, { type: "guess", code: [4, 4, 4, 4] });
assert.deepEqual([t.phase, t.winner, C.view(t, 0).codes[1]], ["over", null, [0, 1, 2, 3]]);
assert.throws(() => C.act(t, 0, { type: "guess", code: [0, 1, 2, 3] }));

// Against someone: choose secrets in any order, then take turns, with the same number of guesses each.
function two(first) {
  const x = C.newTable(["A", "B"], {});
  C.startGame(x, () => (first ? 0.9 : 0));
  assert.equal(x.first, first);
  assert.deepEqual(C.pending(x), [0, 1]);
  assert.throws(() => C.act(x, 0, { type: "guess", code: [0, 0, 0, 0] }));
  C.act(x, 1, { type: "set", code: [1, 1, 1, 1] });
  assert.deepEqual([C.pending(x), C.view(x, 0).set, C.view(x, 0).codes, C.view(x, 1).codes], [[0], [false, true], [null, null], [[1, 1, 1, 1], null]]);
  C.act(x, 0, { type: "set", code: [0, 0, 0, 0] });
  assert.deepEqual([x.phase, C.pending(x)], ["play", [first]]);
  return x;
}
const right = [{ type: "guess", code: [1, 1, 1, 1] }, { type: "guess", code: [0, 0, 0, 0] }], wrong = { type: "guess", code: [2, 2, 2, 2] };
for (const f of [0, 1]) {
  let x = two(f);                                    // the first cracks it, the second doesn't
  C.act(x, f, right[f]);
  assert.equal(x.phase, "play");
  assert.throws(() => C.act(x, f, right[f]));
  C.act(x, 1 - f, wrong);
  assert.deepEqual([x.phase, x.winner], ["over", f]);
  assert.deepEqual([C.view(x, f).winner, C.view(x, 1 - f).winner], [0, 1]);
  x = two(f);                                        // both do: a tie
  C.act(x, f, right[f]);
  C.act(x, 1 - f, right[1 - f]);
  assert.deepEqual([x.phase, x.winner], ["over", null]);
  x = two(f);                                        // only the second
  C.act(x, f, wrong);
  C.act(x, 1 - f, right[1 - f]);
  assert.deepEqual([x.phase, x.winner], ["over", 1 - f]);
  C.startGame(x, rnd);
  assert.deepEqual([x.first, x.gameNo, x.phase], [1 - f, 2, "set"], "take turns going first");
}

// How many guesses each level needs, at every size.
function solve(op, level) {
  const secret = C.randomCode(op, rnd), gs = [];
  for (;;) {
    const g = C.choose(op, gs, level, rnd);
    assert.ok(C.valid(op, g));
    gs.push({ g, c: C.clue(secret, g) });
    if (gs[gs.length - 1].c[0] === op.spaces) return gs.length;
    if (gs.length > 200) return 200;
  }
}
for (const spaces of C.LIMITS.spaces) for (const shapes of C.LIMITS.shapes) for (const repeats of [true, false]) solve(C.options({ spaces, shapes, repeats }), "hard");
if (process.argv[2] !== "rules") {
  for (const x of [{}, { spaces: 3, shapes: 4 }, { spaces: 6, shapes: 8 }]) {
    const op = C.options(x), n = x.spaces === 6 ? 8 : 120, avg = {};
    let slow = 0;
    for (const level of ["easy", "medium", "hard"]) {
      let sum = 0;
      for (let k = 0; k < n; k++) { const a = Date.now(); const g = solve(op, level); slow = Math.max(slow, (Date.now() - a) / g); sum += g; }
      avg[level] = +(sum / n).toFixed(1);
    }
    console.log(op.spaces, "places,", op.shapes, "shapes: guesses needed", avg, "| slowest", Math.round(slow), "ms a guess");
    assert.ok(avg.hard < avg.medium && avg.medium < avg.easy);
  }
}
console.log("Crack the Code: all tests passed");
