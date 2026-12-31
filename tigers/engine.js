/* Goats and Tigers (Bagh-Chal, from Nepal): the rules and the computer player.
   No screen code, so it runs in Node too.
   The board has 25 points, 5 rows of 5, joined by lines. A state is
     { b: 25 points (0 empty, 1 a goat, 2 a tiger), turn, goats, hand, taken, over, winner, why, seen }
   goats: which player (0 or 1) has the goats; the other has the tigers. hand: goats still to
   be put on the board. taken: goats the tigers have taken. winner: a player, or null for a
   tie; why: "taken", "trapped" (the tigers), "stuck" (the goats), "again" or "long" (ties).
   seen: the positions since the last goat was put down or taken, to notice them coming round.
   A move is a number: 625 + the point for putting a goat down, else 25 * from + to. */
(function (root) {
  "use strict";
  const GOATS = 20, TO_WIN = 5;
  const LONG = 100;            // moves with no goat put down or taken before it's a tie
  const PUT = 625;
  const on = (r, c) => r >= 0 && r < 5 && c >= 0 && c < 5;
  // Along the lines: the points next to each point, and the jumps (over one, to the next).
  const NEXT = [], JUMPS = [];
  for (let at = 0; at < 25; at++) {
    const r = Math.floor(at / 5), c = at % 5;
    NEXT.push([]);
    JUMPS.push([]);
    for (const [y, x] of [[-1, 0], [0, 1], [1, 0], [0, -1], [-1, -1], [-1, 1], [1, 1], [1, -1]]) {
      if (x && y && (r + c) % 2) continue;            // only every other point has diagonal lines
      if (on(r + y, c + x)) NEXT[at].push((r + y) * 5 + c + x);
      if (on(r + 2 * y, c + 2 * x)) JUMPS[at].push([(r + y) * 5 + c + x, (r + 2 * y) * 5 + c + 2 * x]);
    }
  }
  const from = (m) => (m >= PUT ? null : Math.floor(m / 25));
  const to = (m) => m % 25;
  // The goat a move jumps over, or null.
  function over(m) {
    const a = from(m), z = to(m);
    if (a === null || NEXT[a].includes(z)) return null;
    return (a + z) / 2;
  }

  /* settings.side: "goats" or "tigers", what player 0 has; otherwise players take turns, and
     first says who has the goats this time. The goats always move first. */
  function start(first, settings) {
    const side = settings && settings.side;
    const goats = side === "goats" ? 0 : side === "tigers" ? 1 : first || 0;
    const b = new Array(25).fill(0);
    b[0] = b[4] = b[20] = b[24] = 2;
    return { b, turn: goats, goats, hand: GOATS, taken: 0, over: false, winner: null, why: null, seen: [] };
  }

  function tigerMoves(b, only) {
    const out = [];
    for (let at = 0; at < 25; at++) {
      if (b[at] !== 2 || (only !== undefined && at !== only)) continue;
      for (const [mid, z] of JUMPS[at]) if (b[mid] === 1 && !b[z]) out.push(at * 25 + z);
      for (const z of NEXT[at]) if (!b[z]) out.push(at * 25 + z);
    }
    return out;
  }
  function goatMoves(b, hand) {
    const out = [];
    for (let at = 0; at < 25; at++) {
      if (hand) { if (!b[at]) out.push(PUT + at); } else if (b[at] === 1) for (const z of NEXT[at]) if (!b[z]) out.push(at * 25 + z);
    }
    return out;
  }
  const movesFor = (b, hand, goatsTurn) => (goatsTurn ? goatMoves(b, hand) : tigerMoves(b));
  const moves = (s) => (s.over ? [] : movesFor(s.b, s.hand, s.turn === s.goats));
  // Tigers that can't move at all.
  function trapped(b) {
    const out = [];
    for (let at = 0; at < 25; at++) if (b[at] === 2 && !tigerMoves(b, at).length) out.push(at);
    return out;
  }
  // Goats a tiger could take on its next move, if it were the tigers' turn.
  const inDanger = (b) => [...new Set(tigerMoves(b).map(over).filter((x) => x !== null))];
  // The same number whichever player looks at it.
  const key = (b, goatsNext) => b.reduce((n, x) => n * 3 + x, goatsNext ? 1 : 0);

  function play(s, m) {
    if (!moves(s).includes(m)) throw new Error("You can't play there.");
    const b = s.b.slice(), a = from(m), mid = over(m), goatsTurn = s.turn === s.goats;
    const n = { b, turn: 1 - s.turn, goats: s.goats, hand: s.hand, taken: s.taken, over: false, winner: null, why: null, seen: s.seen };
    b[to(m)] = goatsTurn ? 1 : 2;
    if (a === null) n.hand--; else b[a] = 0;
    if (mid !== null) { b[mid] = 0; n.taken++; }
    const end = (winner, why) => { n.over = true; n.winner = winner; n.why = why; };
    const k = key(b, !goatsTurn);
    n.seen = a === null || mid !== null ? [k] : s.seen.concat(k);
    if (n.taken >= TO_WIN) end(1 - s.goats, "taken");
    else if (!moves(n).length) end(s.turn, goatsTurn ? "trapped" : "stuck");
    else if (n.seen.filter((x) => x === k).length >= 3) end(null, "again");
    else if (n.seen.length > LONG) end(null, "long");
    return n;
  }
  // What each player is trying to do: goats taken, or tigers trapped.
  function score(s) {
    const n = [0, 0];
    n[s.goats] = trapped(s.b).length;
    n[1 - s.goats] = s.taken;
    return n;
  }

  // The same game (or move) as the other player sees it: they become player 0.
  const flip = (s) => Object.assign({}, s, { turn: 1 - s.turn, goats: 1 - s.goats, winner: s.winner === null ? null : 1 - s.winner });
  const flipMove = (m) => m;

  /* ---------- The computer player ----------
     Looks ahead on one board, making and unmaking moves. Values are from the tigers' side. */
  const WIN = 100000;
  const TIME_UP = {};
  function rate(b, hand, taken) {
    let v = taken * 1000, tigers = 0, shut = 0;
    for (let at = 0; at < 25; at++) {
      if (b[at] === 2) {
        let free = 0;
        for (const z of NEXT[at]) if (!b[z]) free++;
        for (const [mid, z] of JUMPS[at]) if (b[mid] === 1 && !b[z]) { free++; v += 60; }
        tigers += free;
        if (!free) shut++;
      } else if (b[at] === 1) {
        // Goats are safest round the edge.
        const r = Math.floor(at / 5), c = at % 5;
        if (r === 0 || r === 4 || c === 0 || c === 4) v -= 6;
      }
    }
    return v + tigers * 7 - shut * 130;
  }
  function look(g, goatsTurn, depth, alpha, beta) {
    if (g.taken >= TO_WIN) return WIN + depth;
    if (g.stop && (++g.count & 255) === 0 && Date.now() > g.stop) throw TIME_UP;
    const list = movesFor(g.b, g.hand, goatsTurn);
    if (!list.length) return goatsTurn ? WIN + depth : -WIN - depth;
    if (depth <= 0) return rate(g.b, g.hand, g.taken);
    let top = goatsTurn ? Infinity : -Infinity;
    for (const m of list) {
      const v = tryMove(g, goatsTurn, m, depth, alpha, beta);
      if (goatsTurn) { if (v < top) top = v; if (v < beta) beta = v; } else { if (v > top) top = v; if (v > alpha) alpha = v; }
      if (alpha >= beta) break;
    }
    return top;
  }
  function tryMove(g, goatsTurn, m, depth, alpha, beta) {
    const b = g.b, a = from(m), z = to(m), mid = goatsTurn ? null : over(m);
    b[z] = goatsTurn ? 1 : 2;
    if (a === null) g.hand--; else b[a] = 0;
    if (mid !== null) { b[mid] = 0; g.taken++; }
    try {
      return look(g, !goatsTurn, depth - 1, alpha, beta);
    } finally {
      b[z] = 0;
      if (a === null) g.hand++; else b[a] = goatsTurn ? 1 : 2;
      if (mid !== null) { b[mid] = 1; g.taken--; }
    }
  }
  const looking = (s, stop) => ({ b: s.b.slice(), hand: s.hand, taken: s.taken, stop, count: 0 });
  // How good a move is for the player making it; exact if it's above low.
  function worth(g, s, m, depth, low) {
    const n = s.seen.length > 3 ? play(s, m) : null;
    if (n && n.over && n.winner === null) return 0;       // a tie
    const v = s.turn === s.goats ? -tryMove(g, true, m, depth, -Infinity, -low) : tryMove(g, false, m, depth, low, Infinity);
    // Going round in circles is dull, so anything else as good is better.
    return n && s.seen.includes(n.seen[n.seen.length - 1]) ? v - 25 : v;
  }
  const value = (s, m, depth, low, stop) => worth(looking(s, stop), s, m, depth, low);
  function best(s, depth, stop, list) {
    const g = looking(s, stop);
    let pick = list[0], top = -Infinity;
    for (const m of list) {
      const v = worth(g, s, m, depth, top);
      if (v > top) { top = v; pick = m; }
    }
    return pick;
  }
  function choose(s, level, random, ms) {
    const rnd = random || Math.random;
    const list = moves(s).map((m) => [rnd(), m]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
    if (list.length < 2) return list[0];
    if (level === "easy") return rnd() < 0.4 ? list[0] : best(s, 1, 0, list);
    if (level === "medium") return rnd() < 0.08 ? list[0] : best(s, 3, 0, list);
    const stop = Date.now() + (ms || 700);
    let pick = best(s, 2, 0, list);
    try {
      for (let d = 3; d <= 24; d++) pick = best(s, d, stop, [pick, ...list.filter((m) => m !== pick)]);
    } catch (e) { if (e !== TIME_UP) throw e; }
    return pick;
  }

  const api = { start, moves, play, score, choose, value, trapped, inDanger, from, to, over, flip, flipMove, NEXT, JUMPS, PUT, GOATS, TO_WIN, LONG, winner: (s) => s.winner };
  if (typeof module !== "undefined") module.exports = api; else root.Tigers = api;
})(this);
