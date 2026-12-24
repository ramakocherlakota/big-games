/* Reversi: the rules and the computer player. No screen code, so it runs in Node too.
   A state is { b: 64 squares (0 empty, 1 player 0's disc, 2 player 1's), turn, over,
   passed: the player who had to miss a turn after the last move, or null }. */
(function (root) {
  "use strict";
  const RAYS = Array.from({ length: 64 }, (_, at) => {
    const out = [];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const ray = [];
      for (let x = (at % 8) + dx, y = (at >> 3) + dy; x >= 0 && x < 8 && y >= 0 && y < 8; x += dx, y += dy) ray.push(y * 8 + x);
      if (ray.length > 1) out.push(ray);
    }
    return out;
  });

  function start(first) {
    const b = new Array(64).fill(0);
    b[27] = b[36] = 2;
    b[28] = b[35] = 1;
    return { b, turn: first || 0, over: false, passed: null };
  }
  // The discs a move would turn over; none means it isn't allowed.
  function flips(b, turn, at) {
    if (b[at]) return [];
    const me = turn + 1, them = 2 - turn, out = [];
    for (const ray of RAYS[at]) {
      let n = 0;
      while (n < ray.length && b[ray[n]] === them) n++;
      if (n && n < ray.length && b[ray[n]] === me) for (let i = 0; i < n; i++) out.push(ray[i]);
    }
    return out;
  }
  function movesFor(b, turn) {
    const out = [];
    for (let at = 0; at < 64; at++) if (!b[at] && flips(b, turn, at).length) out.push(at);
    return out;
  }
  const moves = (s) => (s.over ? [] : movesFor(s.b, s.turn));
  function play(s, at) {
    const turned = s.over ? [] : flips(s.b, s.turn, at);
    if (!turned.length) throw new Error("You can't play there.");
    const b = s.b.slice();
    b[at] = s.turn + 1;
    for (const k of turned) b[k] = s.turn + 1;
    const next = { b, turn: 1 - s.turn, over: false, passed: null };
    if (!movesFor(b, next.turn).length) {
      if (movesFor(b, s.turn).length) { next.passed = next.turn; next.turn = s.turn; }
      else next.over = true;
    }
    return next;
  }
  function score(s) {
    const n = [0, 0];
    for (const d of s.b) if (d) n[d - 1]++;
    return n;
  }

  // The same game (or move) as the other player sees it: they become player 0.
  const flip = (s) => Object.assign({}, s, { b: s.b.map((d) => d && 3 - d), turn: 1 - s.turn, passed: s.passed === null ? null : 1 - s.passed });
  const flipMove = (at) => at;

  /* ---------- The computer player ---------- */
  // Corners are worth the most; the squares beside an empty corner give it away.
  const CORNERS = [[0, 1, 8, 9], [7, 6, 15, 14], [56, 57, 48, 49], [63, 62, 55, 54]];
  const ORDER = Array.from({ length: 64 }, (_, at) => {
    const c = CORNERS.find((k) => k.includes(at));
    if (c) return at === c[0] ? 100 : at === c[3] ? -50 : -20;
    return at % 8 === 0 || at % 8 === 7 || at < 8 || at > 55 ? 10 : 0;
  });
  function rate(b, turn) {
    let v = 0;
    const me = turn + 1, side = (at) => (b[at] ? (b[at] === me ? 1 : -1) : 0);
    for (const [c, e1, e2, x] of CORNERS) {
      if (b[c]) v += side(c) * 100 + (side(e1) + side(e2)) * 15;
      else v -= side(x) * 45 + (side(e1) + side(e2)) * 18;
    }
    return v + 8 * (movesFor(b, turn).length - movesFor(b, 1 - turn).length);
  }
  const TIME_UP = {};
  function search(s, depth, alpha, beta, stop) {
    if (s.over) { const n = score(s); return 10000 * Math.sign(n[s.turn] - n[1 - s.turn]) + 10 * (n[s.turn] - n[1 - s.turn]); }
    if (depth <= 0) return rate(s.b, s.turn);
    if (stop && Date.now() > stop) throw TIME_UP;
    for (const m of moves(s).sort((p, q) => ORDER[q] - ORDER[p])) {
      const n = play(s, m);
      const v = n.turn === s.turn ? search(n, depth - 1, alpha, beta, stop) : -search(n, depth - 1, -beta, -alpha, stop);
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return alpha;
  }
  function best(s, depth, stop, list) {
    let pick = null, top = -Infinity;
    for (const m of list) {
      const n = play(s, m);
      const v = n.turn === s.turn ? search(n, depth - 1, top, Infinity, stop) : -search(n, depth - 1, -Infinity, -top, stop);
      if (v > top) { top = v; pick = m; }
    }
    return pick;
  }
  function choose(s, level, random, ms) {
    const rnd = random || Math.random;
    const list = moves(s).map((m) => [rnd(), m]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
    if (list.length < 2) return list[0];
    if (level === "easy") {
      // Turns over as many as it can, or plays anywhere: tempting, but weak.
      if (rnd() < 0.35) return list[0];
      return list.reduce((p, m) => (flips(s.b, s.turn, m).length > flips(s.b, s.turn, p).length ? m : p));
    }
    if (level === "medium") return rnd() < 0.12 ? list[0] : best(s, 2, 0, list);
    // Very hard: look ahead as far as there's time for, to the end if it's near.
    const stop = Date.now() + (ms || 600);
    let pick = best(s, 2, 0, list);
    try {
      for (let d = 3; d <= 64; d++) {
        pick = best(s, d, stop, [pick, ...list.filter((m) => m !== pick)]);
        if (d >= s.b.filter((x) => !x).length) break;
      }
    } catch (e) { if (e !== TIME_UP) throw e; }
    return pick;
  }

  const api = { start, flips, moves, play, score, choose, search, flip, flipMove };
  if (typeof module !== "undefined") module.exports = api; else root.Reversi = api;
})(this);
