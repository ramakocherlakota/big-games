/* Reversi on boards with sides that are joined: how the squares connect. The rules and the
   computer player are ../reversi/engine.js. No screen code, so it runs in Node too.
   A state is the one there, plus the kind of board it's on: topology, size, and loops (whether
   a line of discs that goes all the way round and back to the new disc is trapped). */
(function (root) {
  "use strict";
  const R = typeof module !== "undefined" ? require("../reversi/engine.js") : root.Reversi;
  // tall: the top is joined to the bottom too; twist: turned over left to right.
  const SHAPES = {
    cylinder: { tall: false, twist: false },
    torus: { tall: true, twist: false },
    klein: { tall: true, twist: true },
  };
  const SIZES = [6, 8, 10];
  const mod = (a, n) => ((a % n) + n) % n;

  /* The board unrolled: copies of it side by side without end, where x and y can be any whole
     numbers. Gives { at: the square there, mirror: whether that copy is turned over }, or null off the edge. */
  function unrolled(k, x, y) {
    const n = k.size, { tall, twist } = SHAPES[k.topology];
    if (!tall && (y < 0 || y >= n)) return null;
    const mirror = twist && mod(Math.floor(y / n), 2) === 1, col = mod(x, n);
    return { at: mod(y, n) * n + (mirror ? n - 1 - col : col), mirror };
  }
  function step(k, at, dx, dy) {
    const p = unrolled(k, (at % k.size) + dx, Math.floor(at / k.size) + dy);
    return p && [p.at, p.mirror ? -dx : dx, dy];
  }

  const made = {};
  // The rules for the board that k (settings, or a state) is about.
  function board(k) {
    const key = `${k.topology} ${k.size} ${k.loops}`;
    if (made[key]) return made[key];
    const kind = { topology: k.topology, size: k.size, loops: k.loops }, n = k.size;
    const go = (at, dx, dy) => step(kind, at, dx, dy);
    const around = Array.from({ length: n * n }, (_, at) => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
      .map(([dx, dy]) => go(at, dx, dy)).filter(Boolean).map((p) => p[0]));
    // A player's discs that touch an empty square: the ones the other side can use.
    const open = (b, turn) => { let c = 0; for (let at = 0; at < b.length; at++) if (b[at] === turn + 1 && around[at].some((j) => !b[j])) c++; return c; };
    /* There are no corners to aim for, so what counts is having more moves than the other side, and
       fewer discs they can use. On a cylinder, discs on the top and bottom rows are hard to turn. */
    const ends = SHAPES[k.topology].tall ? 0 : 20;
    function rate(b, turn, movesFor) {
      let v = 0;
      if (ends) for (let x = 0; x < n; x++) for (const at of [x, n * n - 1 - x]) if (b[at]) v += b[at] === turn + 1 ? ends : -ends;
      return v + 8 * (movesFor(b, turn).length - movesFor(b, 1 - turn).length) - 3 * (open(b, turn) - open(b, 1 - turn));
    }
    const rules = R.on({ size: n, step: go, joined: true, loops: kind.loops, rate });
    return (made[key] = { kind, rules, around, open });
  }

  // A kind of board from the settings; anything odd becomes the usual choice.
  const kindOf = (x) => ({
    topology: Object.hasOwn(SHAPES, x && x.topology) ? x.topology : "torus",
    size: SIZES.includes(Number(x && x.size)) ? Number(x.size) : 8,
    loops: !x || x.loops !== false,
  });
  const start = (first, settings) => { const { kind, rules } = board(kindOf(settings)); return Object.assign(rules.start(first), kind); };
  const play = (s, at) => { const { kind, rules } = board(s); return Object.assign(rules.play(s, at), kind); };
  const flips = (s, at) => board(s).rules.flips(s.b, s.turn, at);
  const moves = (s) => board(s).rules.moves(s);
  // How many lines a move traps by going all the way round (each is met from both ends).
  function loops(s, at) {
    if (!s.loops || s.b[at]) return 0;
    return board(s).rules.rays[at].filter((ray) => ray.loop && ray.every((k) => s.b[k] === 2 - s.turn)).length / 2;
  }

  const api = {
    SHAPES, SIZES, unrolled, board, start, play, flips, moves, loops, score: R.score,
    choose: (s, level, random, ms) => board(s).rules.choose(s, level, random, ms),
    search: (s, depth, alpha, beta, stop) => board(s).rules.search(s, depth, alpha, beta, stop),
  };
  if (typeof module !== "undefined") module.exports = api; else root.ReversiTopo = api;
})(this);
