// node reversi/test/coach.test.js [print]      (print: show some lessons, to read them)
const assert = require("assert");
const R = require("../engine.js");
const C = require("../coach.js");
let seed = 11;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const draw = (rows) => rows.join("").split("").map((c) => ".XO".indexOf(c));
const CORNERS = [0, 7, 56, 63];
const text = (x) => x.parts.map((p) => p.text).join(" ");

// Safe discs: none to begin with; an edge from a corner; everything on a full board.
assert.equal(C.safe(R.start().b, 0), 0);
assert.equal(C.safe(draw(["XXX.....", ...Array(7).fill("........")]), 0), 3);
assert.equal(C.safe(draw([".XXX....", ...Array(7).fill("........")]), 0), 0);
assert.equal(C.safe(draw(Array(8).fill("XOXOXOXO")), 0), 32);
assert.equal(C.open(R.start().b, 0), 2);

// "Safe" is a promise: over whole games, a safe disc is never turned over.
// And every lesson is true of its position, whichever move it's about.
const seen = {};
for (let g = 0; g < 40; g++) {
  let s = R.start(g % 2), low = [0, 0];
  while (!s.over) {
    const list = R.moves(s), left = s.b.filter((d) => !d).length;
    const m = left > 6 || g % 4 ? list[Math.floor(rnd() * list.length)] : R.choose(s, "hard", rnd, 200);
    const looked = rnd() < 0.5 ? null : list[Math.floor(rnd() * list.length)];
    const x = C.explain(s, m, { them: "Rose", looked: looked === m ? null : looked, ms: 40 }), next = R.play(s, m);
    const all = [x.short, text(x)].join(" ");
    assert.ok(!/undefined|NaN|null|Infinity/.test(all), all);
    assert.ok(x.against === null ? list.length === 1 || left === 60 : list.includes(x.against) && x.against !== m);
    if (looked !== null && looked !== m && left < 60) assert.equal(x.against, looked);
    const replies = R.moves({ b: next.b, turn: 1 - s.turn, over: false }), gives = replies.some((k) => CORNERS.includes(k));
    if (x.id === "corner") assert.ok(CORNERS.includes(m));
    if (x.id === "pass") assert.ok(next.passed === 1 - s.turn);
    if (x.id === "gives") assert.ok(gives);
    if (["block", "avoid", "moves", "quiet", "safe", "aim", "ahead"].includes(x.id)) assert.ok(!gives && !CORNERS.includes(m));
    if (x.id === "moves") assert.ok(x.short.includes(`leaves Rose ${replies.length} move`));
    seen[x.id] = seen[x.id] || { s, x, m };
    s = next;
    const now = [C.safe(s.b, 0), C.safe(s.b, 1)];
    assert.ok(now[0] >= low[0] && now[1] >= low[1]);
    low = now;
  }
}
for (const id of ["open", "only", "corner", "count", "pass", "gives", "block", "avoid", "moves", "quiet", "ahead"]) assert.ok(seen[id], id);

// Judging a move: the verdict fits how the moves compare, and what's said is true.
const verdicts = {};
for (let g = 0; g < 30; g++) {
  let s = R.start(g % 2);
  while (!s.over) {
    const list = R.moves(s), at = list[Math.floor(rnd() * list.length)], x = C.judge(s, at, { them: "Rose", best: null, ms: 15 });
    const all = `${x.short} ${text(x)}`, gives = (k) => R.moves({ b: R.play(s, k).b, turn: 1 - s.turn, over: false }).some((c) => CORNERS.includes(c));
    assert.ok(!/undefined|NaN|null|Infinity/.test(all), all);
    assert.ok(list.includes(x.best));
    assert.equal(x.verdict === "only", list.length === 1);
    assert.equal(["best", "only"].includes(x.verdict), x.best === at);
    assert.equal(/Good move\.|Great choice/.test(x.short), ["best", "good"].includes(x.verdict));
    if (["fair", "weak"].includes(x.verdict)) {
      if (x.id === "miss") assert.ok(CORNERS.includes(x.best) && !CORNERS.includes(at));
      if (x.id === "gives") assert.ok(gives(at) && !gives(x.best));
      // Compared with the hint already given, it's judged against that one.
      const y = C.judge(s, at, { them: "Rose", best: x.best, ms: 15 });
      assert.ok(y.best === x.best && y.verdict !== "best");
    }
    verdicts[x.verdict] = (verdicts[x.verdict] || 0) + 1;
    s = R.play(s, rnd() < 0.5 ? at : x.best);
  }
}
for (const v of ["best", "good", "fair", "weak"]) assert.ok(verdicts[v] > 20, v);

// After a game: the moves shown are real mistakes, the costliest first, or none.
{
  const J = require("../../shared/judge.js"), x = (verdict, gap, id) => ({ verdict, gap, id: id || "gives" });
  assert.deepEqual(J.worst([x("best", 0), x("good", 10)]), { big: false, list: [] });
  assert.deepEqual(J.worst([x("fair", 20), x("fair", 40), x("fair", 30)]).list.map((k) => k.gap), [40, 30]);
  const w = J.worst([x("fair", 40), x("weak", 60), x("weak", 20100, "count"), x("weak", 70, "ahead"), x("weak", 90)]);
  const h = (same, gap) => J.inHindsight({ verdict: "weak", same, gap, id: "moves", parts: [{ title: "A", text: "a." }, { title: "What this move does", text: "b." }] }, { small: ["moves"], over: 100, next: "c." });
  assert.equal(h(true, 60).verdict, "fair");
  assert.equal(h(false, 60).verdict, "weak");
  assert.deepEqual(h(false, 60).parts.map((p) => p.text), ["a.", "c."]);
  assert.match(h(false, 200).parts[0].text, /isn't all/);
  assert.deepEqual([w.big, w.list.map((k) => k.gap)], [true, [20100, 90, 60]]);
}

// Near the end, what it says about perfect play matches trying everything.
const full = (s, me) => { if (s.over) { const n = R.score(s); return n[me] - n[1 - me]; } const v = R.moves(s).map((k) => full(R.play(s, k), me)); return s.turn === me ? Math.max(...v) : Math.min(...v); };
for (let g = 0; g < 20; g++) {
  let s = R.start();
  while (!s.over && s.b.filter((d) => !d).length > 6) { const l = R.moves(s); s = R.play(s, l[Math.floor(rnd() * l.length)]); }
  if (s.over) continue;
  const list = R.moves(s), best = Math.max(...list.map((k) => full(R.play(s, k), s.turn)));
  const m = list.find((k) => full(R.play(s, k), s.turn) === best);
  // And a move is judged the best exactly when it is one.
  for (const k of list.length > 1 ? list : []) {
    const x = C.judge(s, k, { them: "Rose", best: null, ms: 5000 });
    assert.equal(x.verdict === "best", full(R.play(s, k), s.turn) === best);
    assert.equal(full(R.play(s, x.best), s.turn), best);
  }
  const said = text(C.explain(s, m, { them: "Rose", looked: null, ms: 5000 }));
  const want = best ? `you ${best > 0 ? "win" : "lose"} by ${Math.abs(best)} disc` : "it's a tie";
  assert.ok(list.length === 1 || said.includes(want), `${want}: ${said}`);
}

if (process.argv[2] === "print") {
  for (const id in seen) {
    const { s, x, m } = seen[id];
    console.log(`\n=== ${id}: ${"XO"[s.turn]} at row ${(m >> 3) + 1}, column ${(m % 8) + 1}`);
    for (let r = 0; r < 8; r++) console.log(s.b.slice(r * 8, r * 8 + 8).map((d) => ".XO"[d]).join(" "));
    for (const p of x.parts) console.log(`[${p.title}] ${p.text}`);
  }
}
console.log("ok");
