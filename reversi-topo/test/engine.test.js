// node reversi-topo/test/engine.test.js [rules]      (rules: skip checking how well each level plays)
const assert = require("assert");
const T = require("../engine.js"), C = require("../coach.js");
let seed = 11;
const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 2147483648; };
const kinds = [];
for (const topology of Object.keys(T.SHAPES)) for (const size of T.SIZES) for (const loops of [true, false]) kinds.push({ topology, size, loops });
// A board of size 8 with these squares filled: { "row,col": disc }, counting from 0.
function set(topology, loops, discs, turn) {
  const s = T.start(0, { topology, size: 8, loops });
  s.b.fill(0);
  for (const [k, d] of Object.entries(discs)) { const [r, c] = k.split(",").map(Number); s.b[r * 8 + c] = d; }
  return Object.assign(s, { turn: turn || 0 });
}
const sq = (r, c) => r * 8 + c;
const line = (n, f) => Object.fromEntries(Array.from({ length: n }, (_, i) => [f(i + 1), 2]));
const turned = (s, at) => T.flips(s, at).sort((a, b) => a - b);

// A line across the left and right sides, on all three.
for (const t of Object.keys(T.SHAPES)) assert.deepEqual(turned(set(t, true, { "3,7": 2, "3,0": 2, "3,1": 1 }), sq(3, 6)), [sq(3, 0), sq(3, 7)]);
// Over the top: not on a cylinder; straight on a torus; to the mirrored column on a Klein bottle.
assert.deepEqual(turned(set("cylinder", true, { "0,2": 2, "7,2": 1, "7,5": 1 }), sq(1, 2)), []);
assert.deepEqual(turned(set("torus", true, { "0,2": 2, "7,2": 1 }), sq(1, 2)), [sq(0, 2)]);
assert.deepEqual(turned(set("torus", true, { "0,2": 2, "7,5": 1 }), sq(1, 2)), []);
assert.deepEqual(turned(set("klein", true, { "0,2": 2, "7,5": 1 }), sq(1, 2)), [sq(0, 2)]);
assert.deepEqual(turned(set("klein", true, { "0,2": 2, "7,2": 1 }), sq(1, 2)), []);
// A diagonal over the top: up and right from (0,2) goes to column 3, mirrored to 4, and then on to the left.
assert.deepEqual(turned(set("klein", true, { "0,2": 2, "7,4": 2, "6,3": 1 }), sq(1, 1)), [sq(0, 2), sq(7, 4)]);
assert.deepEqual(turned(set("torus", true, { "0,2": 2, "7,3": 2, "6,4": 1 }), sq(1, 1)), [sq(0, 2), sq(7, 3)]);

// Seven in a row, and the last square: trapped or not, as chosen.
const row = line(7, (i) => `3,${i}`), col = line(7, (i) => `${i},3`), diag = line(7, (i) => `${i},${i}`);
for (const t of Object.keys(T.SHAPES)) {
  assert.equal(T.flips(set(t, true, row), sq(3, 0)).length, 7);
  assert.equal(T.loops(set(t, true, row), sq(3, 0)), 1);
  assert.equal(T.flips(set(t, false, row), sq(3, 0)).length, 0);
  // With one of your own in the row, the choice makes no difference.
  for (const loops of [true, false]) assert.equal(T.flips(set(t, loops, { ...row, "3,4": 1 }), sq(3, 0)).length, 6);
  // One gap, and it isn't a loop.
  assert.equal(T.flips(set(t, true, { ...row, "3,4": 0 }), sq(3, 0)).length, 0);
}
assert.equal(T.flips(set("torus", true, col), sq(0, 3)).length, 7);
assert.equal(T.flips(set("torus", true, diag), sq(0, 0)).length, 7);
assert.equal(T.flips(set("cylinder", true, col), sq(0, 3)).length, 0);
assert.equal(T.flips(set("cylinder", true, diag), sq(0, 0)).length, 0);
// On a Klein bottle a loop up and down goes through two columns.
assert.equal(T.flips(set("klein", true, col), sq(0, 3)).length, 0);
assert.equal(T.flips(set("klein", true, { ...col, ...line(8, (i) => `${i - 1},4`) }), sq(0, 3)).length, 15);

for (const k of kinds) {
  const { rules } = T.board(k), n = k.size;
  // Going back along any line leads back to where it came from, and no square is on a line twice.
  rules.rays.forEach((rays, at) => rays.forEach((ray) => {
    assert.equal(new Set([at, ...ray]).size, ray.length + 1);
    ray.forEach((end, i) => assert.ok(!i || rules.rays[end].some((back) => ray.slice(0, i).concat(back[i]).every((q, j) => back[i - 1 - j] === q || (j === i && q === at)))));
    if (ray.loop) assert.ok([n - 1, 2 * n - 1].includes(ray.length));
  }));
  // Pushed around, the view always shows every square once.
  for (let i = 0; i < 20; i++) {
    const ox = Math.floor(rnd() * 99) - 50, oy = T.SHAPES[k.topology].tall ? Math.floor(rnd() * 99) - 50 : 0, seen = new Set();
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) seen.add(T.unrolled(k, ox + x, oy + y).at);
    assert.equal(seen.size, n * n);
  }
  // Whole games: legal, each disc turned once, and the kind of board is kept (also when saved).
  for (let g = 0; g < 6; g++) {
    let s = T.start(g % 2, k);
    assert.equal(T.moves(s).length, 4);
    while (!s.over) {
      const before = T.score(s), at = T.choose(s, g % 2 ? "easy" : "medium", rnd), f = T.flips(s, at), t = JSON.parse(JSON.stringify(T.play(s, at))), after = T.score(t);
      assert.equal(new Set(f).size, f.length);
      assert.equal(after[s.turn], before[s.turn] + f.length + 1);
      assert.equal(after[1 - s.turn], before[1 - s.turn] - f.length);
      assert.deepEqual([t.topology, t.size, t.loops], [k.topology, k.size, k.loops]);
      if (g === 5 && rnd() < 0.15) {
        for (const x of [C.explain(s, at, { them: "Rose", looked: T.moves(s)[0] }), C.judge(s, at, { them: "Rose", best: null, ms: 5 })]) {
          assert.ok(x.short && x.parts.every((p) => p.title && p.text && !/undefined|NaN|null/.test(p.text)));
        }
      }
      s = t;
    }
  }
}
assert.deepEqual([T.start(0, { topology: "x", size: 7 })].map((s) => [s.topology, s.size, s.loops])[0], ["torus", 8, true]);
if (process.argv[2] === "rules") { console.log("ok (rules)"); process.exit(); }

// The average number of discs a finishes ahead of b, going first and second equally often. Without
// corners the last move decides most games, whoever plays better, so wins alone say little.
function match(k, a, b, games, ms) {
  let ahead = 0;
  for (let i = 0; i < games; i++) {
    let s = T.start(0, k);
    const me = i % 2;
    while (!s.over) s = T.play(s, T.choose(s, s.turn === me ? a : b, Math.random, ms));
    const n = T.score(s);
    ahead += n[me] - n[1 - me];
  }
  return ahead / games;
}
// Each kind of board can be a run of its own: node engine.test.js levels torus
for (const topology of process.argv[3] ? [process.argv[3]] : Object.keys(T.SHAPES)) {
  const k = { topology, size: 8, loops: true }, em = match(k, "medium", "easy", 60), hm = match(k, "hard", "medium", 10, 40);
  console.log(`${topology}: medium finishes ${em.toFixed(1)} discs ahead of easy, very hard ${hm.toFixed(1)} ahead of medium`);
  assert.ok(em > 0 && hm > 0);
}
console.log("ok");
