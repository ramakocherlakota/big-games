/* Does judgment beat taking the highest score? Same words, same luck: each deal is
   played twice, swapping who goes first.  node word-board/test/strategy.test.js [deals] [seed] [level] [keep] [danger] */
"use strict";
const assert = require("assert");
const W = require("../engine.js");
const dict = W.buildDictionary(require("../words.js"));
const [deals, first, level, keep, danger] = [Number(process.argv[2]) || 40, Number(process.argv[3]) || 1, process.argv[4] || "hard", Number(process.argv[5] || 1), Number(process.argv[6] || 0.5)];
Object.assign(W.TUNE, { keep, danger });

// The simple player: the highest score (Medium: one of the six highest).
function greedy(g, i, random) {
  const list = W.plays(g.board, g.players[i].rack, dict, level);
  if (!list.length) return g.bag.length >= 7 ? { type: "swap", letters: g.players[i].rack.slice() } : { type: "pass" };
  return { type: "play", tiles: list[level === "medium" ? Math.floor(random() * Math.min(6, list.length)) : 0].tiles };
}
let wins = 0, diff = 0, sq = 0, slow = 0;
const total = [0, 0], triples = [0, 0];
for (let k = 0; k < deals; k++) for (const seat of [0, 1]) {
  let s = (first * 1000 + k) * 7919 + 13;
  const random = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const g = W.newGame([{ name: "a" }, { name: "b" }], { random });
  while (!g.over) {
    const me = g.turn, t0 = Date.now();
    const move = me === seat ? W.decide(g, me, dict, level, random) : greedy(g, me, random);
    if (me === seat) slow = Math.max(slow, Date.now() - t0);
    if (move.type === "play" && move.tiles.some((t) => W.BONUS[t.at] === "T")) triples[me === seat ? 0 : 1]++;
    W.act(g, move, dict, random);
  }
  const a = g.players[seat].score, b = g.players[1 - seat].score;
  total[0] += a; total[1] += b; diff += a - b; sq += (a - b) ** 2; wins += a > b ? 1 : a === b ? 0.5 : 0;
}
const n = deals * 2, mean = diff / n, err = Math.sqrt((sq / n - mean * mean) / n);
console.log(`${level} keep=${keep} danger=${danger}: judgment wins ${wins}/${n}, average ${total.map((x) => Math.round(x / n)).join(" to ")}, ahead by ${mean.toFixed(1)} ± ${err.toFixed(1)}, triple words ${triples.join(" v ")}, slowest ${slow}ms`);
if (keep === 1 && danger === 0.5) assert.ok(mean > 0, "judgment should beat plain scoring");
