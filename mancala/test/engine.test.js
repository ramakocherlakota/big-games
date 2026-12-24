// node mancala/test/engine.test.js [rules]      (rules: skip checking how well each level plays)
const assert = require("assert");
const M = require("../engine.js");
let seed = 5;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const at = (b, turn) => ({ b, turn, over: false, again: false });
const sum = (b) => b.reduce((x, y) => x + y, 0);

// The opening move that earns another turn.
let t = M.trace(M.start(), 2);
assert.deepEqual(t.next, { b: [4, 4, 0, 5, 5, 5, 1, 4, 4, 4, 4, 4, 4, 0], turn: 0, over: false, again: true });
assert.deepEqual(t.steps.map((s) => s.at), [2, 3, 4, 5, 6]);
// Past your store to the other side, and the turn changes.
assert.deepEqual(M.play(M.start(), 5), { b: [4, 4, 4, 4, 4, 0, 1, 5, 5, 5, 4, 4, 4, 0], turn: 1, over: false, again: false });
// The other player's store is missed out, both ways round. (Here the ninth stone lands in
// an empty cup, so it also takes the two across from it.)
assert.deepEqual(M.play(at([0, 0, 0, 0, 1, 9, 0, 1, 1, 1, 1, 1, 1, 0], 0), 5).b, [1, 0, 0, 0, 1, 0, 1 + 3, 2, 2, 2, 2, 0, 2, 0]);
assert.equal(M.play(at([1, 1, 1, 1, 1, 1, 7, 1, 1, 1, 1, 1, 9, 0], 1), 12).b[6], 7);
// Landing in your own empty cup takes it and the cup across.
t = M.trace(at([1, 0, 0, 0, 0, 3, 0, 2, 2, 2, 2, 5, 2, 0], 0), 0);
assert.equal(t.captured, 6);
assert.deepEqual(t.next.b, [0, 0, 0, 0, 0, 3, 6, 2, 2, 2, 2, 0, 2, 0]);
assert.equal(t.next.turn, 1);
// ...but not if the cup across is empty, nor on the other side.
assert.equal(M.trace(at([1, 0, 0, 0, 0, 3, 0, 2, 2, 2, 2, 0, 2, 0], 0), 0).captured, 0);
assert.equal(M.trace(at([1, 0, 0, 0, 0, 3, 0, 2, 0, 2, 2, 2, 2, 0], 0), 5).captured, 0);
// All the way round (13 stones) back to the cup it came from takes the one across.
t = M.trace(at([13, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 0], 0), 0);
assert.deepEqual([t.end, t.captured], [0, 3]);
// When one side is empty, the other player gathers up what's left.
t = M.trace(at([0, 0, 0, 0, 0, 1, 20, 3, 0, 0, 0, 0, 4, 20], 0), 5);
assert.deepEqual([t.next.over, t.swept, M.score(t.next)], [true, [0, 7], [21, 27]]);
assert.throws(() => M.play(M.start(), 7));
assert.throws(() => M.play(M.start(), 6));

assert.deepEqual(M.start(1, { stones: 6 }), { b: [6, 6, 6, 6, 6, 6, 0, 6, 6, 6, 6, 6, 6, 0], turn: 1, over: false, again: false });
function game(a, b, ms, stones) {
  const all = 12 * (stones || 4);
  let s = M.start(0, { stones }), n = 0;
  while (!s.over) {
    const m = M.choose(s, [a, b][s.turn], rnd, ms);
    assert.ok(M.moves(s).includes(m));
    const tr = M.trace(s, m);
    assert.deepEqual(M.quick(s, m), tr.next);
    for (const st of tr.steps) assert.ok(sum(st.b) <= all);
    assert.deepEqual(tr.steps[tr.steps.length - 1].b, tr.next.b);
    s = tr.next;
    assert.equal(sum(s.b), all);
    assert.ok(s.over || M.moves(s).length);
    assert.ok(++n < 400);
  }
  const [x, y] = M.score(s);
  assert.equal(x + y, all);
  return Math.sign(x - y);
}
function match(a, b, games, ms) {
  let wins = 0;
  for (let i = 0; i < games; i++) wins += ((i % 2 ? -game(b, a, ms) : game(a, b, ms)) + 1) / 2;
  return wins / games;
}
// Every number of stones on offer.
for (const stones of [3, 4, 5, 6]) for (let i = 0; i < 40; i++) game("medium", "easy", 0, stones);
// Seen from the other side, it's the same game.
for (let s = M.start(), i = 0; !s.over; i++) {
  const list = M.moves(s), m = list[i % list.length], next = M.play(s, m);
  assert.deepEqual(M.flip(M.flip(s)), s);
  assert.deepEqual(M.moves(M.flip(s)).map(M.flipMove).sort(), list.slice().sort());
  assert.deepEqual(M.play(M.flip(s), M.flipMove(m)), M.flip(next));
  s = next;
}
if (process.argv[2] === "rules") { console.log("ok (rules)"); process.exit(); }
const em = match("medium", "easy", 200), mh = match("hard", "medium", 24, 20);
console.log(`medium beats easy ${Math.round(em * 100)}%, very hard beats medium ${Math.round(mh * 100)}%`);
assert.ok(em > 0.7 && mh > 0.7);
console.log("ok");
