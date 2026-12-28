/* Exact poker arithmetic for explanations: instead of simulating, count every hand an
   opponent could hold and every way the remaining cards could come.
   Used only when you ask for the math; the computer players keep their quick estimates.
   Works in the browser (window.HoldemMath) and in Node (require). */
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const H = isNode ? require("./engine.js") : root.Holdem;
  const AI = isNode ? require("./ai.js") : root.HoldemAI;
  const Cards = isNode ? require("../shared/cards.js") : root.Cards;

  const CAT_NAMES = ["High card", "One pair", "Two pair", "Three of a kind", "Straight", "Flush",
    "Full house", "Four of a kind", "Straight flush"];
  const RANK_SHORT = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
  const RANK_NAME = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "jack", "queen", "king", "ace"];
  const SUIT_WORDS = ["spades", "hearts", "diamonds", "clubs"];
  const suitOf = (c) => Math.floor(c / 13);

  function unseen(known) {
    const used = new Set(known);
    const out = [];
    for (let c = 0; c < 52; c++) if (!used.has(c)) out.push(c);
    return out;
  }
  function choose2(n) { return (n * (n - 1)) / 2; }

  /* What an opponent's betting says about their two cards, as a minimum starting-hand
     score (see HoldemAI.ranges), in words. */
  function rangeWords(min) {
    if (min >= 8) return "a strong starting hand, like a big pair or two high cards";
    if (min >= 6) return "a good starting hand";
    if (min >= 3) return "a playable starting hand, not junk";
    return "any two cards";
  }

  /* Right now (no more cards): which of the opponent's possible hands beat yours?
     Returns counts, a breakdown by kind of hand, simple rules ("any king"), and the same
     counts for hands that fit a range (min starting-hand score). */
  function beaters(hole, board, rangeMin) {
    const deck = unseen(hole.concat(board));
    const mine = H.evaluate(hole.concat(board)).score;
    const res = { total: 0, beat: 0, tie: 0, byCat: {}, examples: {}, fit: { total: 0, beat: 0, tie: 0 }, rules: [] };
    const rankAll = new Array(13).fill(0), rankBeat = new Array(13).fill(0);
    const suitAll = [0, 0, 0, 0], suitBeat = [0, 0, 0, 0];
    let pairAll = 0, pairBeat = 0;
    const useRange = rangeMin !== undefined && rangeMin > -99;
    for (let a = 0; a < deck.length; a++) for (let b = a + 1; b < deck.length; b++) {
      const opp = [deck[a], deck[b]];
      const ev = H.evaluate(opp.concat(board));
      const beats = ev.score > mine, ties = ev.score === mine;
      res.total++;
      if (beats) {
        res.beat++;
        const cat = CAT_NAMES[ev.cat];
        res.byCat[cat] = (res.byCat[cat] || 0) + 1;
        (res.examples[cat] = res.examples[cat] || []).push(opp);
      } else if (ties) res.tie++;
      if (useRange && AI.chen(opp) >= rangeMin) {
        res.fit.total++;
        if (beats) res.fit.beat++; else if (ties) res.fit.tie++;
      }
      const ra = H.pr(opp[0]), rb = H.pr(opp[1]);
      rankAll[ra]++; if (rb !== ra) rankAll[rb]++;
      if (beats) { rankBeat[ra]++; if (rb !== ra) rankBeat[rb]++; }
      if (ra === rb) { pairAll++; if (beats) pairBeat++; }
      if (suitOf(opp[0]) === suitOf(opp[1])) { suitAll[suitOf(opp[0])]++; if (beats) suitBeat[suitOf(opp[0])]++; }
    }
    // Simple rules: a card rank that beats you whatever comes with it, any pocket pair,
    // or any two cards of one suit.
    const anyRanks = [];
    for (let r = 12; r >= 0; r--) if (rankAll[r] && rankBeat[r] === rankAll[r]) anyRanks.push(r);
    if (anyRanks.length) res.rules.push({ kind: "ranks", ranks: anyRanks });
    if (pairAll && pairBeat === pairAll) res.rules.push({ kind: "pairs" });
    for (let s = 0; s < 4; s++) if (suitAll[s] && suitBeat[s] === suitAll[s] && board.filter((c) => suitOf(c) === s).length >= 3) res.rules.push({ kind: "suit", suit: s });
    // Keep three examples of each kind, spread out so they aren't all alike.
    for (const cat of Object.keys(res.examples)) {
      const all = res.examples[cat];
      const pick = [];
      for (let k = 0; k < Math.min(3, all.length); k++) pick.push(all[Math.floor((all.length * (k + 0.5)) / Math.min(3, all.length))]);
      res.examples[cat] = pick;
    }
    if (!useRange) res.fit = null;
    return res;
  }

  /* Outs: the next cards that improve your hand to a better kind (counting only
     improvements that use your own cards, not ones the whole table shares). */
  function outs(hole, board) {
    if (board.length < 3 || board.length > 4) return null;
    const deck = unseen(hole.concat(board));
    const nowCat = H.evaluate(hole.concat(board)).cat;
    const groups = {};
    let count = 0;
    for (const c of deck) {
      const nb = board.concat([c]);
      const cat = H.evaluate(hole.concat(nb)).cat;
      const boardCat = nb.length >= 5 ? H.evaluate(nb).cat : boardOnlyCat(nb);
      if (cat > nowCat && cat > boardCat) {
        const k = CAT_NAMES[cat];
        (groups[k] = groups[k] || []).push(c);
        count++;
      }
    }
    const left = deck.length;
    const res = { count, left, groups, nextCard: count / left };
    if (board.length === 3) res.byRiver = 1 - choose2(left - count) / choose2(left);
    return res;
  }
  // The best kind of hand the shared cards make on their own (fewer than five cards).
  function boardOnlyCat(cards) {
    const counts = {};
    for (const c of cards) counts[H.pr(c)] = (counts[H.pr(c)] || 0) + 1;
    const v = Object.values(counts).sort((x, y) => y - x);
    if (v[0] >= 4) return 7;
    if (v[0] === 3) return v[1] >= 2 ? 6 : 3;
    if (v[0] === 2) return v[1] === 2 ? 2 : 1;
    return 0;
  }

  /* Exact chances against one opponent, over every hand they could hold and every way
     the rest of the shared cards can come. A generator, so the browser can do it in
     slices: it yields progress (0..1) and returns the counts. */
  function* exactSteps(hole, board, rangeMin) {
    const deck = unseen(hole.concat(board));
    const need = 5 - board.length;
    const useRange = rangeMin !== undefined && rangeMin > -99;
    const all = { win: 0, tie: 0, lose: 0 }, fit = { win: 0, tie: 0, lose: 0 };
    const runouts = [];
    if (need === 0) runouts.push([]);
    else if (need === 1) for (const c of deck) runouts.push([c]);
    else if (need === 2) for (let a = 0; a < deck.length; a++) for (let b = a + 1; b < deck.length; b++) runouts.push([deck[a], deck[b]]);
    else return null;                      // before the flop: too many boards to count
    // Opponent hands that fit their betting, worked out once.
    const pairs = [];
    for (let a = 0; a < deck.length; a++) for (let b = a + 1; b < deck.length; b++) {
      const opp = [deck[a], deck[b]];
      pairs.push({ a: deck[a], b: deck[b], fits: useRange && AI.chen(opp) >= rangeMin });
    }
    let done = 0;
    for (const run of runouts) {
      const fullBoard = board.concat(run);
      const mine = H.evaluate(hole.concat(fullBoard)).score;
      const r0 = run[0], r1 = run[1];
      for (const p of pairs) {
        if (p.a === r0 || p.a === r1 || p.b === r0 || p.b === r1) continue;
        const s = H.evaluate([p.a, p.b].concat(fullBoard)).score;
        const key = s < mine ? "win" : s > mine ? "lose" : "tie";
        all[key]++;
        if (p.fits) fit[key]++;
      }
      done++;
      if (done % 40 === 0) yield done / runouts.length;
    }
    const share = (x) => { const n = x.win + x.tie + x.lose; return n ? { ...x, n, chance: (x.win + x.tie / 2) / n } : null; };
    return { all: share(all), fit: useRange ? share(fit) : null, runouts: runouts.length };
  }
  function exact(hole, board, rangeMin) {
    const g = exactSteps(hole, board, rangeMin);
    let r = g.next();
    while (!r.done) r = g.next();
    return r.value;
  }

  /* A rule of thumb you can do in your head, for your chance before the flop against
     random hands. Fitted to simulations of all 169 kinds of starting hands against one
     random hand: off by under a point on average, 4 at worst (A-K suited reads 71, really 67).
     Pairs: 50 for 2-2, plus 3 per step up. Otherwise start from the high card, add 1 per
     step the low card is above a 2, 2 if they're in a row, 1 if one apart, 3 if suited.
     Each extra player takes off about 30% of it for a hand under 50, a quarter from 50 to
     70, a fifth above 70 (fitted to 2-5 random opponents: about 3 points off on average).
     Returns { steps: [text], one, all, cut } with cut the share each extra player takes off. */
  const QUICK_BASE = [0, 32, 33, 34, 35, 36, 38, 40, 42, 45, 47, 50, 55];   // by high card, 3 … ace
  const HIGH_WORD = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "jack", "queen", "king", "ace"];
  function quickEstimate(hole, opponents) {
    const [a, b] = hole.map(H.pr).sort((x, y) => y - x);
    const steps = [];
    let one;
    if (a === b) {
      one = 50 + 3 * a;
      steps.push(a === 0 ? "A pair of 2s: about 50" : `A pair: 50 for 2s, plus 3 for each of the ${a} step${a > 1 ? "s" : ""} up to ${RANK_PLURAL[a]}: about ${one}`);
    } else {
      one = QUICK_BASE[a];
      steps.push(`${HIGH_WORD[a][0].toUpperCase() + HIGH_WORD[a].slice(1)}-high starts at about ${one}`);
      if (b > 0) { one += b; steps.push(`the ${HIGH_WORD[b]} is ${b} step${b > 1 ? "s" : ""} above a 2: add ${b}`); }
      const gap = a - b - 1;
      if (gap === 0) { one += 2; steps.push("in a row: add 2"); }
      else if (gap === 1) { one += 1; steps.push("one apart: add 1"); }
      if (Cards.suit(hole[0]) === Cards.suit(hole[1])) { one += 3; steps.push("same suit: add 3"); }
    }
    const cut = one < 50 ? 0.3 : one <= 70 ? 0.25 : 0.2;
    let all = one;
    for (let k = 1; k < (opponents || 1); k++) all *= 1 - cut;
    return { steps, one: one / 100, all: all / 100, cut };
  }
  const RANK_PLURAL = ["2s", "3s", "4s", "5s", "6s", "7s", "8s", "9s", "10s", "jacks", "queens", "kings", "aces"];

  // Before the flop: how your two cards rank among all 1,326 starting hands.
  function startingRank(hole) {
    const score = AI.chen(hole);
    const deck = [...Array(52).keys()];
    let below = 0, total = 0;
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) {
      total++;
      if (AI.chen([deck[a], deck[b]]) < score) below++;
    }
    return { score, better: below / total };
  }

  /* Everything for one decision. Synchronous except the exact count, which is passed
     in (so the browser can compute it in slices). */
  function report(hole, board, info, exactResult) {
    const { toCall = 0, pot = 0, opponents = 1, rangeMin = -99 } = info;
    const needed = toCall ? toCall / (pot + toCall) : 0;
    const out = { street: board.length === 0 ? "preflop" : board.length === 3 ? "flop" : board.length === 4 ? "turn" : "river", needed, toCall, pot, opponents, rangeMin };
    if (board.length === 0) {
      out.start = startingRank(hole);
      return out;
    }
    out.now = beaters(hole, board, rangeMin);
    out.outs = outs(hole, board);
    out.exact = exactResult || null;
    if (out.exact) {
      const one = (out.exact.fit || out.exact.all).chance;
      out.vsAll = Math.pow(one, opponents);          // rough: as if the others were independent
      out.basis = out.exact.fit ? "fit" : "all";
    }
    return out;
  }

  const api = { CAT_NAMES, RANK_SHORT, RANK_NAME, SUIT_WORDS, rangeWords, beaters, outs, exactSteps, exact, startingRank, quickEstimate, QUICK_BASE, HIGH_WORD, RANK_PLURAL, report };
  if (isNode) module.exports = api;
  else root.HoldemMath = api;
})(this);
