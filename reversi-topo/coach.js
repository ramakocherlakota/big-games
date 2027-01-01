/* Reversi on joined boards: the reason for a hint, and whether a move is a good one. The corners
   that ../reversi/coach.js is mostly about don't exist here, so this looks at moves left, discs in
   the open and loops. No screen code, so it runs in Node too. */
(function (root) {
  "use strict";
  const T = typeof module !== "undefined" ? require("./engine.js") : root.ReversiTopo;
  const J = typeof module !== "undefined" ? require("../shared/judge.js") : root.Judge;
  const place = (s, at) => `Row ${Math.floor(at / s.size) + 1}, column ${(at % s.size) + 1}`;
  const count = (n, one) => `${n || "no"} ${one}${n === 1 ? "" : "s"}`;
  const has = (b) => b.filter((d) => d).length;

  function measure(s, at) {
    const next = T.play(s, at), replies = T.moves(Object.assign({}, next, { over: false, turn: 1 - s.turn }));
    return { at, next, turns: T.flips(s, at).length, loops: T.loops(s, at), replies: replies.length, open: T.board(s).open(next.b, s.turn) };
  }
  // The main reason for a move: { id, short (one sentence), idea, ask }
  function reason(m, others, them) {
    const mean = (k) => others.reduce((n, x) => n + x[k], 0) / others.length;
    if (!others.length) return { id: "only", short: "It's your only move.", idea: "Having few moves is a danger: you can be forced to play where you don't want to.", ask: "Will I still have a choice of moves on my next turn?" };
    if (m.next.over) return { id: "end", short: "It ends the game.", idea: "After this, neither side can move, so the discs are counted.", ask: "Who has more discs if the game stops now?" };
    if (m.next.passed !== null) return { id: "pass", short: `${them} can't move after it, so you go again.`, idea: "Leaving the other side with no move is one of the strongest things you can do.", ask: "Is there a move that leaves them with nothing to play?" };
    if (m.replies <= mean("replies") - 1) return { id: "moves", short: `It leaves ${them} ${count(m.replies, "move")}, fewer than most moves would.`,
      idea: `The fewer moves ${them} has, the sooner they must play a bad one.`, ask: "Which of my moves leaves them the fewest places to play?" };
    if (m.open <= mean("open") - 1) return { id: "quiet", short: "It's a quiet move: it leaves fewer of your discs touching empty squares.",
      idea: `${them} can only trap your discs from an empty square next to them, and that can be across a joined side.`, ask: "Are the discs I turn over surrounded, or do they touch empty squares?" };
    if (m.loops) return { id: "loop", short: `It closes ${m.loops === 1 ? "a loop" : `${m.loops} loops`}, all the way round the board.`,
      idea: "Your one new disc is at both ends of the line, so everything between is trapped.", ask: "Is a line full except for one square?" };
    return { id: "ahead", short: "Looking several moves ahead, it comes out well.", idea: "No single rule picks this move. The computer tried the moves, then the answers to them, and liked where this one led.", ask: "What is their best answer to this move?" };
  }
  function facts(m, them) {
    return [`You turn over ${count(m.turns, "disc")}${m.loops ? ", closing a loop" : ""}.`,
      ...(m.next.over ? [] : [`${them} then has ${count(m.replies, "move")}.`, `${m.open || "None"} of your discs ${m.open === 1 ? "touches" : "touch"} an empty square. Fewer is better for both.`])].join(" ");
  }
  function explain(s, at, o) {
    const all = T.moves(s).map((k) => measure(s, k)), m = all.find((x) => x.at === at), others = all.filter((x) => x !== m);
    const why = reason(m, others, o.them), other = others.find((x) => x.at === o.looked);
    return { id: why.id, short: why.short, parts: [
      { title: "The idea", text: `${why.short} ${why.idea}` },
      { title: "What this move does", text: facts(m, o.them) },
      ...(other ? [{ title: "The move you were looking at", text: `${place(s, other.at)}. ${facts(other, o.them)}` }] : []),
      { title: "Next time, ask yourself", text: why.ask }] };
  }
  function weigh(s, at, best, ms) {
    const nexts = new Map(T.moves(s).map((k) => [k, T.play(s, k)]));
    return J.weigh({ moves: [...nexts.keys()], at, best, ms, from: 2, to: s.b.length - has(s.b), value(k, d, low, stop) {
      const n = nexts.get(k);
      return n.turn === s.turn ? T.search(n, d - 1, low, Infinity, stop) : -T.search(n, d - 1, -Infinity, -low, stop);
    } });
  }
  // What's wrong with x, when m is better.
  function fault(m, x, them) {
    if (x.replies >= m.replies + 2) return { id: "moves", short: `It leaves ${them} ${count(x.replies, "move")}, when you could leave only ${m.replies || "none"}.`,
      idea: "Try to leave few, so that sooner or later only bad ones are left.", ask: "Which of my moves leaves them the fewest places to play?" };
    if (x.open >= m.open + 2) return { id: "open", short: `It leaves ${x.open} of your discs touching empty squares, when it could be ${m.open || "none"}.`,
      idea: `${them} can only trap your discs from an empty square next to them.`, ask: "Are the discs I turn over surrounded, or do they touch empty squares?" };
    return J.later(`${them}'s`);
  }
  // Like judge in ../reversi/coach.js.
  function judge(s, at, o) {
    const about = (x) => explain(s, at, Object.assign({ them: o.them }, x));
    if (T.moves(s).length === 1) return Object.assign(about(), { verdict: "only", best: at });
    const w = weigh(s, at, o.best, o.ms || 600), x = measure(s, at), m = measure(s, w.best);
    return J.verdict({ at, w, good: 16, fair: 50, about, fault: () => fault(m, x, o.them), facts: () => facts(x, o.them),
      better: () => `${place(s, m.at)}. ${explain(s, m.at, { them: o.them }).short}` });
  }

  const api = { explain, judge, measure };
  if (typeof module !== "undefined") module.exports = api; else root.ReversiTopoCoach = api;
})(this);
