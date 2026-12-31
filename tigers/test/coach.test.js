// node tigers/test/coach.test.js [print]      (print: show some lessons, to read them)
const assert = require("assert");
const T = require("../engine.js");
const C = require("../coach.js");
let seed = 3;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const text = (x) => x.parts.map((p) => p.text).join(" ");

// Every lesson is true of its position, whichever move it's about.
const seen = {};
for (let g = 0; g < 60; g++) {
  let s = T.start(g % 2);
  while (!s.over) {
    // Some games play at random, some well, and some with only one side playing well.
    const list = T.moves(s), wild = [0.9, 0.1, s.turn === s.goats ? 0.05 : 0.9, s.turn === s.goats ? 0.9 : 0.05][g % 4];
    const m = rnd() < wild ? list[Math.floor(rnd() * list.length)] : T.choose(s, "medium", rnd);
    let looked = rnd() < 0.5 ? null : list[Math.floor(rnd() * list.length)];
    if (looked === m) looked = null;
    const x = C.explain(s, m, { looked }), next = T.play(s, m), all = `${x.short} ${text(x)}`;
    assert.ok(!/undefined|NaN|null|Infinity/.test(all), all);
    assert.ok(x.against === null ? list.length === 1 : list.includes(x.against) && x.against !== m);
    if (looked !== null) assert.equal(x.against, looked);
    const danger = [s, next].map((k) => T.inDanger(k.b).length), shut = [s, next].map((k) => T.trapped(k.b).length), goats = s.turn === s.goats;
    const check = {
      win: next.winner === s.turn, tie: next.over && next.winner === null, only: list.length === 1,
      trap: goats && shut[1] > shut[0], save: goats && danger[1] < danger[0], risk: goats && danger[1] > 0,
      avoid: goats && !danger[1], squeeze: goats && !danger[1], edge: goats && !danger[1] && T.NEXT[T.to(m)].length < 8,
      take: !goats && next.taken === s.taken + 1, fork: !goats && danger[1] > 1, threat: !goats && danger[1] === 1 && !danger[0],
      free: !goats && shut[1] < shut[0], room: !goats, middle: !goats, ahead: true,
    };
    assert.ok(check[x.id], `${x.id}: ${all}`);
    (seen[x.id + (goats ? " (goats)" : " (tigers)")] = seen[x.id + (goats ? " (goats)" : " (tigers)")] || { s, x, m });
    s = next;
  }
}
const ids = Object.keys(seen).map((k) => k.split(" ")[0]);
for (const id of ["win", "trap", "save", "risk", "avoid", "squeeze", "edge", "take", "fork", "threat", "free", "room", "middle", "ahead"]) assert.ok(ids.includes(id), id);
// The board's shape, as the lessons describe it: the points with 8 lines are all in the middle 9; a corner goat is never jumped.
T.NEXT.forEach((l, k) => { if (l.length === 8) assert.ok(k > 5 && k < 19 && k % 5 > 0 && k % 5 < 4); });
assert.ok(T.JUMPS.every((l) => l.every(([mid]) => ![0, 4, 20, 24].includes(mid))));

if (process.argv[2] === "print") for (const id in seen) {
  const { s, x, m } = seen[id];
  console.log(`\n=== ${id}: ${T.from(m)} to ${T.to(m)}   ${[0, 5, 10, 15, 20].map((r) => s.b.slice(r, r + 5).map((d) => ".GT"[d]).join("")).join(" ")}`);
  for (const p of x.parts) console.log(`[${p.title}] ${p.text}`);
}
console.log("ok");
