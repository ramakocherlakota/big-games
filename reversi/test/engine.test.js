// node reversi/test/engine.test.js [rules]      (rules: skip checking how well each level plays)
const assert = require("assert");
const R = require("../engine.js");
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const draw = (rows) => rows.join("").split("").map((c) => ".XO".indexOf(c));

// The number of positions after each number of moves is known (counting a pass as a move).
function count(s, depth) {
  if (!depth || s.over) return 1;
  let n = 0;
  for (const m of R.moves(s)) {
    const t = R.play(s, m);
    n += t.passed === null || depth === 1 ? count(t, depth - 1) : count(t, depth - 2);
  }
  return n;
}
assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => count(R.start(), d)), [4, 12, 56, 244, 1396, 8200, 55092]);

// Turning in every direction at once.
const star = R.play({ b: draw(["X..X..X.", ".O.O.O..", "..OOO...", "XOO.OOOX", "..OOO...", ".O.O.O..", "X..O..X.", "...X...."]), turn: 0, over: false, passed: null }, 27);
assert.deepEqual(R.score(star), [27, 0]);
assert.ok(star.over);
// Nothing turns without your own disc at the far end.
assert.deepEqual(R.flips(draw([".OOOOOOO", ...Array(7).fill("........")]), 0, 0), []);
assert.throws(() => R.play(R.start(), 0));
// A player with no move misses a turn; when neither has one, it's over.
const pass = R.play({ b: draw([".OX.....", "........", "........", "........", "........", "........", "........", "XOO....."]), turn: 0, over: false, passed: null }, 0);
assert.deepEqual([pass.turn, pass.passed, pass.over], [0, 1, false]);
assert.ok(R.play(pass, 59).over);

// Whole games: always legal, always ends properly, and never more than 64 discs.
function game(a, b, ms) {
  let s = R.start(), n = 0;
  while (!s.over) {
    const before = R.score(s), m = R.choose(s, [a, b][s.turn], rnd, ms), turned = R.flips(s.b, s.turn, m).length;
    assert.ok(R.moves(s).includes(m));
    const t = R.play(s, m), after = R.score(t);
    assert.equal(after[s.turn], before[s.turn] + turned + 1);
    assert.equal(after[1 - s.turn], before[1 - s.turn] - turned);
    assert.ok(t.over || R.moves(t).length);
    s = t; n++;
  }
  assert.ok(n <= 60);
  const [x, y] = R.score(s);
  return Math.sign(x - y);
}
function match(a, b, games, ms) {
  let wins = 0;
  for (let i = 0; i < games; i++) wins += ((i % 2 ? -game(b, a, ms) : game(a, b, ms)) + 1) / 2;
  return wins / games;
}
// Seen from the other side, it's the same game.
for (let s = R.start(), i = 0; !s.over; i++) {
  const list = R.moves(s), m = list[i % list.length], next = R.play(s, m);
  assert.deepEqual(R.flip(R.flip(s)), s);
  assert.deepEqual(R.moves(R.flip(s)).map(R.flipMove).sort(), list.slice().sort());
  assert.deepEqual(R.play(R.flip(s), R.flipMove(m)), R.flip(next));
  s = next;
}
if (process.argv[2] === "rules") { console.log("ok (rules)"); process.exit(); }
const em = match("medium", "easy", 60), mh = match("hard", "medium", 10, 25);
console.log(`medium beats easy ${Math.round(em * 100)}%, very hard beats medium ${Math.round(mh * 100)}%`);
assert.ok(em > 0.75 && mh > 0.75);
console.log("ok");
