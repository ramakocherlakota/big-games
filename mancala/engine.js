/* Mancala (Kalah, the usual game in the United States): the rules and the computer player.
   No screen code, so it runs in Node too.
   A state is { b: 14 counts, turn, over, again }. Player 0's cups are 0 to 5 and store 6;
   player 1's cups are 7 to 12 and store 13. Stones go round in that order, missing the
   other player's store. again: the last move earned another turn. */
(function (root) {
  "use strict";
  const store = (p) => (p ? 13 : 6);
  const cups = (p) => (p ? [7, 8, 9, 10, 11, 12] : [0, 1, 2, 3, 4, 5]);
  const across = (at) => 12 - at;
  const owner = (at) => (at > 6 ? 1 : 0);

  function start(first, settings) {
    const each = (settings && settings.stones) || 4;
    return { b: Array.from({ length: 14 }, (_, i) => (i % 7 === 6 ? 0 : each)), turn: first || 0, over: false, again: false };
  }
  const moves = (s) => (s.over ? [] : cups(s.turn).filter((c) => s.b[c]));

  /* A move step by step, for showing it: { steps: [{ b, at }], end, captured, swept },
     where end is where the last stone landed, captured is how many went to the store
     (the last stone included), and swept is what each player gathered up at the end. */
  function trace(s, at) {
    if (s.over || owner(at) !== s.turn || at === 6 || at === 13 || !s.b[at]) throw new Error("You can't play that cup.");
    const b = s.b.slice(), steps = [], mine = store(s.turn), theirs = store(1 - s.turn);
    let hand = b[at], k = at;
    b[at] = 0;
    steps.push({ b: b.slice(), at, kind: "lift" });
    while (hand) {
      k = (k + 1) % 14;
      if (k === theirs) continue;
      b[k]++;
      hand--;
      steps.push({ b: b.slice(), at: k, kind: "drop" });
    }
    let captured = 0;
    if (k !== mine && owner(k) === s.turn && b[k] === 1 && b[across(k)]) {
      captured = 1 + b[across(k)];
      b[k] = b[across(k)] = 0;
      b[mine] += captured;
      steps.push({ b: b.slice(), at: mine, kind: "capture" });
    }
    const again = k === mine;
    let swept = null;
    const over = [0, 1].some((p) => cups(p).every((c) => !b[c]));
    if (over) {
      swept = [0, 1].map((p) => cups(p).reduce((n, c) => n + b[c], 0));
      for (const p of [0, 1]) { b[store(p)] += swept[p]; for (const c of cups(p)) b[c] = 0; }
      if (swept[0] || swept[1]) steps.push({ b: b.slice(), at: null, kind: "sweep" });
    }
    return { steps, end: k, captured, swept, again: again && !over,
      next: { b, turn: again && !over ? s.turn : 1 - s.turn, over, again: again && !over } };
  }
  const play = (s, at) => trace(s, at).next;
  const score = (s) => [s.b[6], s.b[13]];

  // The same game (or move) as the other player sees it: they become player 0.
  const flip = (s) => Object.assign({}, s, { b: s.b.slice(7).concat(s.b.slice(0, 7)), turn: 1 - s.turn });
  const flipMove = (at) => (at + 7) % 14;

  /* ---------- The computer player ---------- */
  function rate(s) {
    const mine = store(s.turn), theirs = store(1 - s.turn);
    const side = (p) => cups(p).reduce((n, c) => n + s.b[c], 0);
    return 10 * (s.b[mine] - s.b[theirs]) + 2 * (side(s.turn) - side(1 - s.turn));
  }
  const TIME_UP = {};
  // The same move without the record of each step, for looking ahead quickly.
  function quick(s, at) {
    const b = s.b.slice(), mine = store(s.turn), theirs = store(1 - s.turn);
    let hand = b[at], k = at;
    b[at] = 0;
    while (hand) { k = k === 13 ? 0 : k + 1; if (k !== theirs) { b[k]++; hand--; } }
    if (k !== mine && owner(k) === s.turn && b[k] === 1 && b[12 - k]) { b[mine] += 1 + b[12 - k]; b[k] = b[12 - k] = 0; }
    const x = b[0] + b[1] + b[2] + b[3] + b[4] + b[5], y = b[7] + b[8] + b[9] + b[10] + b[11] + b[12];
    if (!x || !y) {
      b[6] += x; b[13] += y;
      for (let i = 0; i < 6; i++) b[i] = b[i + 7] = 0;
      return { b, turn: 1 - s.turn, over: true, again: false };
    }
    return { b, turn: k === mine ? s.turn : 1 - s.turn, over: false, again: k === mine };
  }
  function search(s, depth, alpha, beta, stop) {
    if (s.over) { const d = s.b[store(s.turn)] - s.b[store(1 - s.turn)]; return 10000 * Math.sign(d) + 10 * d; }
    if (depth <= 0) return rate(s);
    if (stop && Date.now() > stop) throw TIME_UP;
    for (const m of moves(s).reverse()) {
      const n = quick(s, m);
      const v = n.turn === s.turn && !n.over ? search(n, depth - 1, alpha, beta, stop) : -search(n, depth - 1, -beta, -alpha, stop);
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return alpha;
  }
  function best(s, depth, stop, list) {
    let pick = null, top = -Infinity;
    for (const m of list) {
      const n = quick(s, m);
      const v = n.turn === s.turn && !n.over ? search(n, depth - 1, top, Infinity, stop) : -search(n, depth - 1, -Infinity, -top, stop);
      if (v > top) { top = v; pick = m; }
    }
    return pick;
  }
  function choose(s, level, random, ms) {
    const rnd = random || Math.random;
    const list = moves(s).map((m) => [rnd(), m]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
    if (list.length < 2) return list[0];
    if (level === "easy") return rnd() < 0.45 ? list[0] : best(s, 1, 0, list);
    if (level === "medium") return rnd() < 0.1 ? list[0] : best(s, 3, 0, list);
    const stop = Date.now() + (ms || 600);
    let pick = best(s, 4, 0, list);
    try {
      for (let d = 5; d <= 40; d++) pick = best(s, d, stop, [pick, ...list.filter((m) => m !== pick)]);
    } catch (e) { if (e !== TIME_UP) throw e; }
    return pick;
  }

  const api = { start, moves, trace, play, quick, score, choose, search, store, cups, across, flip, flipMove };
  if (typeof module !== "undefined") module.exports = api; else root.Mancala = api;
})(this);
