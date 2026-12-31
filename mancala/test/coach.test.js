// node mancala/test/coach.test.js [print]      (print: show some lessons, to read them)
const assert = require("assert");
const M = require("../engine.js");
const C = require("../coach.js");
let seed = 5;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const text = (x) => x.parts.map((p) => p.text).join(" ");
const at = (b, turn) => ({ b, turn: turn || 0, over: false, again: false });

// The rule of 7: a cup's number and its stones add up to 7 exactly when the last one lands in the store (up to 12 stones).
for (const p of [0, 1]) for (let c = 0; c < 6; c++) for (let n = 1; n < 13; n++) {
  const b = new Array(14).fill(1);
  b[c + 7 * p] = n;
  assert.equal(M.trace(at(b, p), c + 7 * p).end === M.store(p), c + 1 + n === 7);
}

// Every lesson is true of its position, whichever move it's about.
const seen = {};
for (let g = 0; g < 150; g++) {
  let s = M.start(g % 2, { stones: 3 + (g % 4) });
  while (!s.over) {
    const list = M.moves(s), m = g % 2 ? list[Math.floor(rnd() * list.length)] : M.choose(s, "medium", rnd);
    let looked = rnd() < 0.5 ? null : list[Math.floor(rnd() * list.length)];
    if (looked === m) looked = null;
    const x = C.explain(s, m, { them: "Rose", looked, ms: 15 }), t = M.trace(s, m), next = t.next, all = `${x.short} ${text(x)}`;
    assert.ok(!/undefined|NaN|null|Infinity/.test(all), all);
    assert.ok(x.against === null ? list.length === 1 : list.includes(x.against) && x.against !== m);
    if (looked !== null) assert.equal(x.against, looked);
    const could = (b) => Math.max(0, ...M.moves(at(b, 1 - s.turn)).map((c) => M.trace(at(b, 1 - s.turn), c).captured));
    if (x.id === "again") assert.ok(next.again);
    else if (!["only", "end"].includes(x.id)) assert.ok(!next.again);
    if (x.id === "take") assert.ok(x.short.includes(`takes ${t.captured} stone`));
    if (x.id === "end") assert.ok(next.over);
    if (x.id === "safe") assert.equal(could(next.b), 0);
    if (x.id === "save") assert.ok(x.short.includes(`take ${could(s.b)}.`) && could(next.b) < could(s.b));
    if (x.id === "store") assert.ok(next.b[M.store(s.turn)] > s.b[M.store(s.turn)]);
    seen[x.id] = seen[x.id] || { s, x, m };
    s = next;
  }
}
for (const id of ["only", "end", "again", "take", "count", "save", "safe", "spoil", "ready", "store", "ahead"]) assert.ok(seen[id], id);

// Judging a move: the verdict fits how the moves compare, and what's said is true.
const verdicts = {};
for (let g = 0; g < 40; g++) {
  let s = M.start(g % 2);
  while (!s.over) {
    const list = M.moves(s), m = list[Math.floor(rnd() * list.length)], x = C.judge(s, m, { them: "Rose", best: null, ms: 10 });
    const all = `${x.short} ${text(x)}`, t = M.trace(s, m), b = M.trace(s, x.best);
    const could = (n) => (n.over || n.again ? 0 : C.chances(n.b, 1 - s.turn).most);
    assert.ok(!/undefined|NaN|null|Infinity/.test(all), all);
    assert.ok(list.includes(x.best));
    assert.equal(x.verdict === "only", list.length === 1);
    assert.equal(["best", "only"].includes(x.verdict), x.best === m);
    assert.equal(/Good move\.|Great choice/.test(x.short), ["best", "good"].includes(x.verdict));
    if (["fair", "weak"].includes(x.verdict)) {
      if (x.id === "again") assert.ok(b.next.again && !t.next.again);
      if (x.id === "take") assert.ok(b.captured > t.captured);
      if (x.id === "lets") assert.ok(x.short.includes(`take ${could(t.next)} stone`) && could(t.next) > could(b.next));
      if (x.id === "store") assert.ok(t.next.b[M.store(s.turn)] === s.b[M.store(s.turn)] && b.next.b[M.store(s.turn)] > s.b[M.store(s.turn)]);
      if (x.id === "order") assert.ok(t.next.again && b.next.again && M.trace(t.next, x.best).end !== M.store(s.turn));
      const y = C.judge(s, m, { them: "Rose", best: x.best, ms: 10 });
      assert.ok(y.best === x.best && y.verdict !== "best");
    }
    verdicts[x.verdict] = (verdicts[x.verdict] || 0) + 1;
    s = M.play(s, rnd() < 0.5 ? m : x.best);
  }
}
for (const v of ["best", "good", "fair", "weak"]) assert.ok(verdicts[v] > 10, v);

// Near the end, what it says about perfect play matches trying everything.
const full = (s, me) => { if (s.over) return s.b[M.store(me)] - s.b[M.store(1 - me)]; const v = M.moves(s).map((k) => full(M.play(s, k), me)); return s.turn === me ? Math.max(...v) : Math.min(...v); };
for (let g = 0, done = 0; done < 25; g++) {
  assert.ok(g < 2000);
  let s = M.start(g % 2);
  const inCups = () => 48 - s.b[6] - s.b[13];
  while (!s.over && inCups() > 8) { const l = M.moves(s); s = M.play(s, l[Math.floor(rnd() * l.length)]); }
  if (s.over) continue;
  const list = M.moves(s), v = list.map((k) => full(M.play(s, k), s.turn)), best = Math.max(...v);
  // And a move judged the best is one.
  for (const k of list.length > 1 ? list : []) {
    const x = C.judge(s, k, { them: "Rose", best: null, ms: 5000 });
    assert.equal(x.verdict === "best", v[list.indexOf(k)] === best);
    assert.equal(v[list.indexOf(x.best)], best);
  }
  const said = text(C.explain(s, list[v.indexOf(best)], { them: "Rose", looked: null, ms: 5000 }));
  const want = best ? `you ${best > 0 ? "win" : "lose"} by ${Math.abs(best)} stone` : "it's a tie";
  assert.ok(said.includes(want), `${want}: ${said}`);
  done++;
}
if (process.argv[2] === "print") for (const id in seen) {
  const { s, x, m } = seen[id];
  console.log(`\n=== ${id}: player ${s.turn} cup ${(m % 7) + 1}   ${s.b.slice(0, 7)} | ${s.b.slice(7)}`);
  for (const p of x.parts) console.log(`[${p.title}] ${p.text}`);
}
console.log("ok");
