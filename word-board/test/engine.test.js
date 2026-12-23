// node word-board/test/engine.test.js [games]
"use strict";
const assert = require("assert");
const W = require("../engine.js");
const text = require("../words.js");

let seed = 7;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

console.time("word list");
const dict = W.buildDictionary(text);
console.timeEnd("word list");

// The word list says exactly what words.js says.
const listed = new Map(text.split(" ").map((w) => { const m = /^([a-z]+)(\d?)$/.exec(w); return [m[1], Number(m[2]) || 4]; }));
for (const [w, f] of listed) assert.equal(dict.mark(w), f, w);
for (const w of listed.keys()) {
  for (const x of [w.slice(0, -1), w + "q", "x" + w]) assert.equal(dict.has(x), listed.has(x), x);
}

// The board and the letters.
assert.equal(W.BONUS.length, 225);
const count = (c) => [...W.BONUS].filter((x) => x === c).length;
assert.deepEqual(["T", "D", "t", "d"].map(count), [8, 17, 12, 24]);
for (let at = 0; at < 225; at++) {
  assert.equal(W.BONUS[at], W.BONUS[224 - at]);
  assert.equal(W.BONUS[at], W.BONUS[W.col(at) * 15 + W.row(at)]);
}
assert.equal(Object.values(W.COUNTS).reduce((a, b) => a + b), 100);
assert.equal(Object.keys(W.COUNTS).reduce((s, l) => s + W.COUNTS[l] * W.VALUES[l], 0), 187);

const at = (r, c) => r * 15 + c;
const lay = (word, r, c, across) => [...word].map((l, i) => ({ at: across ? at(r, c + i) : at(r + i, c), l: l.toLowerCase(), blank: l !== l.toLowerCase() }));
const blank = () => new Array(225).fill(null);
const after = (b, tiles) => { const x = b.slice(); for (const t of tiles) x[t.at] = { l: t.l, blank: t.blank }; return x; };

// Known scores.
let c = W.check(blank(), lay("cat", 7, 6, true), dict);
assert.ok(c.ok); assert.equal(c.score, 10);
c = W.check(blank(), lay("quizzed", 7, 3, true).map((t, i) => (i === 4 ? Object.assign(t, { blank: true }) : t)), dict);
assert.ok(c.ok); assert.equal(c.score, (20 + 1 + 1 + 10 + 0 + 1 + 2) * 2 + 50); assert.ok(c.bingo);
const cat = after(blank(), lay("cat", 7, 6, true));
c = W.check(cat, lay("s", 7, 9, true), dict);
assert.ok(c.ok); assert.equal(c.score, 6); assert.equal(c.words[0].word, "cats");
// Two words at once: "so" down through the s of "cats".
c = W.check(cat, lay("so", 7, 9, false), dict);
assert.ok(c.ok); assert.deepEqual(c.words.map((r) => r.word).sort(), ["cats", "so"]);
assert.equal(c.score, 6 + 2);
// Refusals.
assert.match(W.check(blank(), lay("cat", 0, 0, true), dict).why, /star/);
assert.match(W.check(blank(), lay("a", 7, 7, true), dict).why, /at least 2/);
assert.match(W.check(cat, lay("dog", 0, 0, true), dict).why, /touch/);
assert.match(W.check(cat, lay("ab", 7, 6, false), dict).why, /taken/);
assert.match(W.check(cat, [{ at: at(8, 6), l: "a" }, { at: at(8, 8), l: "a" }], dict).why, /gap/);
assert.match(W.check(cat, [{ at: at(8, 6), l: "a" }, { at: at(9, 7), l: "a" }], dict).why, /one line/);
assert.deepEqual(W.check(cat, lay("q", 7, 9, true), dict).bad, ["catq"]);
// Words don't run on from the end of one row to the start of the next.
assert.equal(W.runThrough(after(blank(), lay("at", 3, 13, true).concat(lay("so", 4, 0, true))), at(3, 13), true).word, "at");

// Guessing which way a word goes from a tapped square (whatever way the last one went).
const guess = (b, r, c, want) => { for (const prefer of [true, false]) assert.equal(W.guessDirection(b, at(r, c), prefer), want, `${r},${c}`); };
const either = (b, r, c) => { for (const prefer of [true, false]) assert.equal(W.guessDirection(b, at(r, c), prefer), prefer); };
either(blank(), 7, 7);
guess(blank(), 4, 7, false); guess(blank(), 7, 5, true);       // toward the star
guess(cat, 7, 9, true); guess(cat, 7, 5, false);               // adding to the end of a word; crossing in front of it
guess(cat, 6, 7, false); guess(cat, 8, 7, false);              // above and below one
guess(cat, 4, 8, false); guess(cat, 7, 2, true);               // on the way to one
guess(cat, 14, 7, true); guess(cat, 14, 0, true);              // bottom row: no room to go down
guess(cat, 0, 14, false); guess(cat, 7, 14, false);            // right edge: no room to go across
const edge = after(blank(), lay("cat", 7, 11, true));          // CAT, one square from the right edge
guess(edge, 7, 14, false); guess(edge, 5, 13, false); guess(edge, 6, 14, false);
const low = after(blank(), lay("cat", 11, 7, false));          // CAT going down, one square from the bottom
guess(low, 14, 7, true); guess(low, 13, 4, true); guess(low, 10, 7, true);
const x = after(cat, lay("ow", 8, 6, false));                  // COW down through the C
guess(x, 10, 6, false); guess(x, 9, 3, true); guess(x, 7, 9, true); guess(x, 9, 7, true);
// A word on the right that goes up to the edge: no use running into it if down works.
const wall = after(after(blank(), lay("cat", 7, 12, true)), lay("so", 10, 9, true));
guess(wall, 7, 11, false); guess(wall, 7, 10, false); guess(wall, 7, 9, false);
const floor = after(after(blank(), lay("cat", 12, 7, false)), lay("so", 9, 10, false));
guess(floor, 11, 7, true); guess(floor, 10, 7, true); guess(floor, 9, 7, true);
// It never picks a way with no room when the other has some, and agrees with itself
// when the board is turned over its diagonal.
const turn = (k) => W.col(k) * 15 + W.row(k);
for (const b of [cat, edge, low, x, wall, floor]) {
  const t = b.map((_, k) => b[turn(k)]);
  for (let k = 0; k < 225; k++) if (!b[k]) {
    const a = W.guessDirection(b, k, true);
    assert.equal(W.guessDirection(t, turn(k), false), !a, String(k));
    if (W.col(k) === 14 && W.row(k) < 14 && !b[k - 1]) assert.ok(!a);
    if (W.row(k) === 14 && W.col(k) < 14 && !b[k - 15]) assert.ok(a);
  }
}

// Every play the computer finds is legal and scored the same by check(); and a slow,
// independent search of short plays finds nothing it missed.
const key = (tiles) => tiles.map((t) => t.at + t.l + (t.blank ? "*" : "")).sort().join();
function slowPlays(board, rack, most) {
  const out = new Map();
  for (const d of [1, 15]) for (let s = 0; s < 225; s++) {
    if (board[s]) continue;
    const go = (k, tiles, left) => {
      if (tiles.length) { const r = W.check(board, tiles, dict); if (r.ok && !r.words.some((w) => dict.mark(w.word) === 3)) out.set(key(tiles), r.score); }
      if (tiles.length === most) return;
      let nx = k;
      while (nx < 225 && board[nx] && (d === 15 || W.row(nx) === W.row(s))) nx += d;
      if (nx >= 225 || (d === 1 && W.row(nx) !== W.row(s))) return;
      left.forEach((l, i) => {
        const rest = left.filter((_, j) => j !== i);
        for (const x of l === "?" ? "abcdefghijklmnopqrstuvwxyz" : l) go(nx + d, tiles.concat({ at: nx, l: x, blank: l === "?" }), rest);
      });
    };
    go(s, [], rack);
  }
  return out;
}

const games = Number(process.argv[2]) || 60;
const wins = {}, means = {};
let slowest = 0, compared = 0;
for (let k = 0; k < games; k++) {
  const levels = [["easy", "medium"], ["medium", "hard"], ["easy", "hard"]][k % 3];
  const g = W.newGame(levels.map((name) => ({ name, kind: "computer" })), { random, first: Math.floor(k / 3) % 2 });
  for (let turn = 0; !g.over; turn++) {
    assert.ok(turn < 200);
    const me = g.players[g.turn];
    const all = [g.bag, ...g.players.map((p) => p.rack), g.board.filter(Boolean)].reduce((s, a) => s + a.length, 0);
    assert.equal(all, 100, "letters lost or gained");
    const t0 = Date.now();
    const move = W.decide(g, g.turn, dict, me.name, random);
    slowest = Math.max(slowest, Date.now() - t0);
    if (turn % 7 === 0 && k < 12) {
      const list = W.plays(g.board, me.rack, dict, "hard");
      for (const p of list) { const r = W.check(g.board, p.tiles, dict); assert.ok(r.ok, r.why); assert.equal(r.score, p.score); }
      const most = me.rack.includes("?") ? 2 : 3;
      const slow = slowPlays(g.board, me.rack, most);
      const fast = new Map(list.filter((p) => p.tiles.length <= most).map((p) => [key(p.tiles), p.score]));
      assert.deepEqual([...fast].sort(), [...slow].sort());
      compared += slow.size;
    }
    W.act(g, move, dict, random);
  }
  const w = W.winners(g);
  const id = levels.join(" v ");
  wins[id] = wins[id] || [0, 0];
  if (w.length === 1) wins[id][w[0]]++;
  g.players.forEach((p) => (means[p.name] = means[p.name] || []).push(p.score));
}
for (const k of Object.keys(means)) means[k] = Math.round(means[k].reduce((a, b) => a + b) / means[k].length);
console.log("wins", wins, "average scores", means, "slowest move", slowest + "ms", "plays cross-checked", compared);
assert.ok(wins["easy v medium"][1] > wins["easy v medium"][0]);

// Swapping, passing and the end of the game.
const g = W.newGame([{ name: "a" }, { name: "b" }], { random });
W.act(g, { type: "swap", letters: g.players[0].rack.slice(0, 3) }, dict, random);
assert.equal(g.players[0].rack.length, 7); assert.equal(g.bag.length, 86); assert.equal(g.turn, 1);
assert.throws(() => W.act(g, { type: "play", tiles: lay("zzzzzz", 7, 7, true) }, dict));
for (let k = 0; k < 5; k++) W.act(g, { type: "pass" }, dict);
assert.ok(g.over); assert.ok(g.players.every((p) => p.score === -p.left));
const h = W.newGame([{ name: "a" }, { name: "b" }], { random });
h.bag = []; h.players[0].rack = [..."cat"]; h.players[1].rack = ["q", "?"];
W.act(h, { type: "play", tiles: lay("cat", 7, 6, true) }, dict);
assert.ok(h.over); assert.equal(h.players[0].score, 20); assert.equal(h.players[1].score, -10);
const j = W.newGame([{ name: "a" }, { name: "b" }], { random });
j.players[0].rack = [..."zzxqabc"];
assert.throws(() => W.act(j, { type: "play", tiles: lay("zzx", 7, 7, true) }, dict));
W.act(j, { type: "play", tiles: lay("zzx", 7, 7, true), anyway: true }, dict);
assert.equal(j.players[0].score, 56);
console.log("ok");
