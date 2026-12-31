/* Reversi: the lesson behind a hint. It measures a move the way good players do (corners,
   how many moves each side has, discs next to empty squares, discs that are safe for good),
   compares it with your other moves, and puts the difference into words.
   No screen code, so it runs in Node too. Every sentence is about something it has checked. */
(function (root) {
  "use strict";
  const R = typeof module !== "undefined" ? require("./engine.js") : root.Reversi;
  const CORNERS = [0, 7, 56, 63];
  const AXES = [[1, 0], [0, 1], [1, 1], [1, -1]];
  const SOLVE = 10;          // with this many empty squares or fewer, try playing it out to the end

  const step = (at, dx, dy) => {
    const x = (at % 8) + dx, y = (at >> 3) + dy;
    return x < 0 || x > 7 || y < 0 || y > 7 ? -1 : y * 8 + x;
  };
  const AROUND = Array.from({ length: 64 }, (_, at) => [...AXES, ...AXES.map(([x, y]) => [-x, -y])].map(([x, y]) => step(at, x, y)).filter((k) => k >= 0));
  const LINES = Array.from({ length: 64 }, (_, at) => AXES.map(([dx, dy]) => {
    const line = [at];
    for (let k = step(at, dx, dy); k >= 0; k = step(k, dx, dy)) line.push(k);
    for (let k = step(at, -dx, -dy); k >= 0; k = step(k, -dx, -dy)) line.push(k);
    return line;
  }));

  const movesOf = (b, turn) => R.moves({ b, turn, over: false });
  // A player's discs that touch an empty square: the ones the other side can use.
  const open = (b, turn) => b.filter((d, at) => d === turn + 1 && AROUND[at].some((k) => !b[k])).length;
  // A player's discs that can never be turned over: in each direction the whole line is
  // full, or the disc is against the edge or another safe disc of the same player.
  function safe(b, turn) {
    const me = turn + 1, sure = new Set();
    for (let again = true; again;) {
      again = false;
      for (let at = 0; at < 64; at++) {
        if (b[at] !== me || sure.has(at)) continue;
        const held = AXES.every(([dx, dy], i) => LINES[at][i].every((k) => b[k]) ||
          [step(at, dx, dy), step(at, -dx, -dy)].some((k) => k < 0 || sure.has(k)));
        if (held) { sure.add(at); again = true; }
      }
    }
    return sure.size;
  }
  // The empty corner a square is next to, or null.
  function besideCorner(b, at) {
    const c = CORNERS.find((k) => !b[k] && AROUND[at].includes(k));
    return c === undefined ? null : c;
  }

  function measure(s, at) {
    const me = s.turn, them = 1 - me, next = R.play(s, at), replies = movesOf(next.b, them);
    return {
      at, next,
      turns: R.flips(s.b, me, at).length,
      corner: CORNERS.includes(at),
      replies: replies.length,
      gives: replies.filter((k) => CORNERS.includes(k)),
      open: open(next.b, me),
      safer: safe(next.b, me) - safe(s.b, me),
      aims: movesOf(next.b, me).filter((k) => CORNERS.includes(k) && !movesOf(s.b, me).includes(k)),
      beside: CORNERS.includes(at) ? null : besideCorner(s.b, at),
      end: null,
    };
  }
  // How many discs ahead you finish if both sides play perfectly from here; null if there isn't time.
  function finish(s, move, stop) {
    const next = move.next;
    try {
      const v = R.search(next, 64, -Infinity, Infinity, stop) * (next.turn === s.turn ? 1 : -1);
      return (v - 10000 * Math.sign(v)) / 10;
    } catch (e) {
      if (e instanceof Error) throw e;
      return null;          // out of time
    }
  }

  /* ---------- The words ---------- */
  const place = (at) => `row ${(at >> 3) + 1}, column ${(at % 8) + 1}`;
  const count = (n, one) => `${n || "no"} ${one}${n === 1 ? "" : "s"}`;
  const range = (list) => { const a = Math.min(...list), b = Math.max(...list); return a === b ? `${a || "none"}` : `${a} to ${b}`; };
  const ending = (n) => (n ? `you ${n > 0 ? "win" : "lose"} by ${count(Math.abs(n), "disc")}` : "it's a tie");

  // The main reason for the move: { id, short (one sentence), idea, ask }
  function reason(s, m, others, blocks, left, them, best) {
    const worse = others.filter((x) => x.gives.length && !m.gives.length);
    const mean = (k) => others.reduce((n, x) => n + x[k], 0) / others.length;
    const most = (k) => others.filter((x) => x[k] > m[k]).length * 2 > others.length;
    if (!others.length) return {
      id: "only", short: "It's your only move.",
      idea: "You have no choice this time. Having few moves is a danger in Reversi: you can be forced to play a square you don't want. Good players try to keep plenty of moves for themselves, and few for the other side.",
      ask: "Will I still have a choice of moves on my next turn?",
    };
    if (left === 60) return {
      id: "open", short: "The board is the same from every side, so all your first moves are equally good.",
      idea: "The real choices start after this. In the opening, stay near the middle, turn over few discs, and keep away from the squares next to the corners.",
      ask: "Can I stay near the middle and turn over just a few discs?",
    };
    if (m.corner) return {
      id: "corner", short: "It's a corner, so it can never be turned back.",
      idea: "A corner has no square beyond it, so a disc there can never be trapped. It also protects discs next to it: your discs that run along the edge from the corner can't be turned over either." +
        (m.safer > 1 ? ` This move gives you ${m.safer} more discs that are safe for the rest of the game.` : ""),
      ask: "Can I take a corner? If not, which move could give me one later?",
    };
    if (m.end !== null) return {
      id: "count", short: `Played perfectly to the end, ${ending(m.end)}.`,
      idea: `Only ${count(left, "empty square")} ${left === 1 ? "is" : "are"} left, so the computer worked the game out to the end. Near the end, the rules of thumb matter less, and counting matters more. Try to work out who gets the last square in each empty area: the last disc in an area can't be answered there.`,
      ask: "If I play here, what will they play, and then what is left for me?",
    };
    if (m.next.over) return { id: "end", short: "It ends the game.", idea: "After this, neither side can move, so the discs are counted.", ask: "Who has more discs if the game stops now?" };
    if (m.next.passed !== null) return {
      id: "pass", short: `${them} can't move after it, so you go again.`,
      idea: `Leaving the other side with no move is one of the strongest things you can do. ${them} misses a turn, and you get two moves in a row.`,
      ask: "Is there a move that leaves them with nothing to play?",
    };
    if (m.gives.length) {
      const all = others.every((x) => x.gives.length);
      return {
        id: "gives", short: all ? `Every move you have lets ${them} take a corner. This ${best ? "looks like the best of them" : "is one of the better ones"}.` : `It lets ${them} take a corner, but looking ahead ${best ? "it still seems best" : "you get enough back"}.`,
        idea: `Giving up a corner is usually a mistake, so this is an exception. ${all ? "Here you can't avoid it, so choose the move that loses least." : "The computer looked several moves ahead, and expects you to get enough back for it. Don't make a habit of it."}`,
        ask: "Does this move give away a corner? If so, what do I get for it?",
      };
    }
    if (blocks.length) return {
      id: "block", short: `It stops ${them} from taking the corner at ${place(blocks[0])}.`,
      idea: `Before this move, ${them} was ready to play at ${place(blocks[0])}. To take a corner, they need one of your discs next to it, with one of theirs at the other end of the line. This move spoils that.`,
      ask: "If it were their turn right now, could they take a corner?",
    };
    if (worse.length && worse.length * 3 >= others.length) return {
      id: "avoid", short: `It keeps ${them} away from the corners. ${worse.length === others.length ? "Every other move gives" : `${worse.length} of your other moves ${worse.length === 1 ? "gives" : "give"}`} one away.`,
      idea: `Nobody can take a corner unless the other side lets them, usually by playing on one of the three squares next to it. So a big part of the game is waiting: play safe moves, and let ${them} run out of them first.`,
      ask: "After my move, can they reach a corner?",
    };
    if (m.replies <= mean("replies") - 1 && most("replies")) return {
      id: "moves", short: `It leaves ${them} ${count(m.replies, "move")}, fewer than most moves would.`,
      idea: `The fewer moves ${them} has, the sooner they must play a bad one, such as a square next to a corner. In the first two thirds of the game this matters much more than how many discs you have.`,
      ask: "Which of my moves leaves them the fewest places to play?",
    };
    if (m.open <= mean("open") - 1 && most("open")) return {
      id: "quiet", short: "It's a quiet move: it leaves fewer of your discs touching empty squares.",
      idea: `${them} can only trap your discs from an empty square next to them. Discs in the middle, with others all around, give ${them} nothing to use. So try to turn over discs on the inside, not the outside.`,
      ask: "Are the discs I turn over surrounded, or do they touch empty squares?",
    };
    if (m.safer > 0) return {
      id: "safe", short: `It gives you ${count(m.safer, "more disc")} that can never be turned back.`,
      idea: "Discs joined to a corner you own, or closed in on every line, are yours for the rest of the game. Building out from them is a steady way to win.",
      ask: "Can I add to discs that are already safe?",
    };
    if (m.aims.length) return {
      id: "aim", short: `It puts you in line for the corner at ${place(m.aims[0])}.`,
      idea: `If ${them} does nothing about it, you can take that corner next turn. Even if they stop you, they had to spend their move on it.`,
      ask: "Which move would make them worry about a corner?",
    };
    return {
      id: "ahead", short: `Looking several moves ahead, it comes out ${best ? "best" : "well"}.`,
      idea: "No single rule picks this move. The computer tried each move, then the answers to it, and liked where this one led. When your moves look alike, do the same on a small scale: picture the best answer to each one.",
      ask: "What is their best answer to this move?",
    };
  }

  // The move to compare with: the one you were looking at, else the one that turns over the most, else a bad one.
  function rival(m, others, looked) {
    const mine = others.find((x) => x.at === looked);
    if (mine) return { x: mine, title: "The move you were looking at" };
    if (!others.length) return null;
    const most = others.reduce((p, x) => (x.turns > p.turns ? x : p));
    if (most.turns > m.turns) return { x: most, title: "The tempting move" };
    const bad = (x) => (m.corner ? 0 : x.gives.length * 100) + x.replies;
    return { x: others.reduce((p, x) => (bad(x) > bad(p) ? x : p)), title: "Another move" };
  }
  // close: x is the better one, but only just.
  function compare(m, x, them, close) {
    const but = [], says = [];
    if (x.turns > m.turns) says.push(`It turns over ${count(x.turns, "disc")}, not ${m.turns}. But discs are only counted at the end, and most of them change sides many times before that.`);
    if (m.corner && !x.corner) but.push("It leaves the corner for later, and the chance may be gone by then.");
    if (x.corner && !m.corner) says.push("It takes a corner, which is usually right.");
    if (x.gives.length && !m.gives.length) but.push(`It lets ${them} take the corner at ${place(x.gives[0])}.`);
    else if (x.beside !== null && m.beside === null) but.push(`It's right next to the empty corner at ${place(x.beside)}, which can help ${them} get there later.`);
    if (x.replies >= m.replies + 2) but.push(`It leaves ${them} ${count(x.replies, "move")}, not ${m.replies}.`);
    if (x.open >= m.open + 2) but.push(`It leaves ${x.open} of your discs touching empty squares, not ${m.open}.`);
    if (x.end !== null && m.end !== null) {
      if (x.end < m.end) but.push(`Played perfectly to the end, ${ending(x.end)}.`);
      else if (x.end === m.end) says.push("Played perfectly to the end, it comes out just the same, so it's just as good.");
    }
    if (x.replies <= m.replies - 2) says.push(`It leaves ${them} fewer moves: ${x.replies}, not ${m.replies}.`);
    if (x.open <= m.open - 2) says.push(`It leaves fewer of your discs touching empty squares: ${x.open}, not ${m.open}.`);
    if (close) but.push("The computer likes it a little better, but there's not much between them.");
    if (!but.length && !(x.end !== null && x.end === m.end)) but.push(m.next.passed !== null && x.next.passed === null ? `But ${them} can still move after it.` : says.length > (x.turns > m.turns ? 1 : 0)
      ? "So the simple measures speak for it, but the computer liked the other one better when it looked further ahead."
      : "On these simple measures there isn't much between them. The computer chose by looking further ahead.");
    return [`${place(x.at).replace("row", "Row")}.`, ...says, ...but].join(" ");
  }

  /* About the move at, in state s. o: { them: the other player's name, looked: the move you
     were looking at (or null), ms: time for playing out the end }
     Gives { id, short: for the message, parts: [{ title, text }], against: the move compared with } */
  function explain(s, at, o) {
    const them = o.them, all = R.moves(s).map((k) => measure(s, k));
    const m = all.find((x) => x.at === at), others = all.filter((x) => x !== m);
    const left = s.b.filter((d) => !d).length;
    const other = rival(m, others, o.looked);
    if (left <= SOLVE) {
      const stop = Date.now() + (o.ms || 500);
      m.end = finish(s, m, stop);
      if (m.end !== null && other) other.x.end = finish(s, other.x, stop);
      // The hint ran out of time and missed something: don't claim it's perfect.
      if (other && other.x.end > m.end) m.end = other.x.end = null;
    }
    const could = movesOf(s.b, 1 - s.turn).filter((k) => CORNERS.includes(k));
    const blocks = m.gives.length ? [] : could.filter((k) => k !== at);
    const why = reason(s, m, others, blocks, left, them, o.best !== false);

    const alike = why.id === "open";      // nothing to compare
    const parts = [{ title: "The idea", text: `${why.short} ${why.idea}` }, { title: "What this move does", text: facts(m, others, them, why.id) }];
    if (other && !alike) parts.push({ title: other.title, text: compare(m, other.x, them, o.best === false) });
    parts.push({ title: "Next time, ask yourself", text: why.ask });
    return { id: why.id, short: why.short, parts, against: other && !alike ? other.x.at : null };
  }
  // What a move does, in numbers.
  function facts(m, others, them, id) {
    const facts = [`You turn over ${count(m.turns, "disc")}.`];
    if (!m.next.over) {
      facts.push(`${them} then has ${count(m.replies, "move")}.${others.length ? ` Your other ${others.length === 1 ? "move leaves" : "moves leave"} ${range(others.map((x) => x.replies))}.` : ""} Fewer is better for you.`);
      facts.push(`${m.open || "None"} of your discs ${m.open === 1 ? "touches" : "touch"} an empty square.${others.length ? ` With your other ${others.length === 1 ? "move" : "moves"} it's ${range(others.map((x) => x.open))}.` : ""} Fewer is better here too.`);
      if (m.gives.length && id !== "gives") facts.push(`It does let ${them} take the corner at ${place(m.gives[0])}.`);
      if (m.beside !== null) facts.push(`Take care: this square is next to the empty corner at ${place(m.beside)}. That's often risky${m.gives.length ? "." : `, but ${them} can't take a corner right after it.`}`);
    }
    if (m.end !== null && id !== "count") facts.push(`Played perfectly to the end, ${ending(m.end)}.`);
    return facts.join(" ");
  }

  /* ---------- Is it a good move? ---------- */
  // How much worse a move is than the best, looking ahead for ms: { gap (0: nothing better), best,
  // ends: { [move]: how many discs ahead you finish } if it looked to the very end, else null }
  // best: the move already suggested this turn, if there is one, to compare with only that.
  function weigh(s, at, best, ms) {
    const left = s.b.filter((d) => !d).length, stop = Date.now() + ms;
    const nexts = new Map(R.moves(s).map((k) => [k, R.play(s, k)]));
    let list = best === null || best === undefined ? [...nexts.keys()].filter((k) => k !== at) : best === at ? [] : [best];
    const value = (k, d, low, until) => {
      const n = nexts.get(k);
      return n.turn === s.turn ? R.search(n, d - 1, low, Infinity, until) : -R.search(n, d - 1, -Infinity, -low, until);
    };
    let out = null;
    try {
      for (let d = 2; d <= Math.max(2, left); d++) {
        const own = value(at, d, -Infinity, d > 2 && stop);
        let top = own, pick = at;
        for (const k of list) { const v = value(k, d, top, d > 2 && stop); if (v > top) { top = v; pick = k; } }
        const discs = (v) => (v - 10000 * Math.sign(v)) / 10;
        out = { gap: top - own, best: pick, ends: d >= left ? { [at]: discs(own), [pick]: discs(top) } : null };
        list = [...list.filter((k) => k === pick), ...list.filter((k) => k !== pick)];
      }
    } catch (e) { if (e instanceof Error) throw e; }        // out of time: keep the last full look
    // As good as the move already suggested: that one stays the computer's choice.
    if (list.length && best !== null && best !== undefined) out.best = best;
    return out;
  }
  // What's wrong with x, when m is better. The first is the main thing.
  function fault(m, x, them) {
    if (m.corner && !x.corner) return { id: "miss", short: `You could take the corner at ${place(m.at)} instead.`,
      idea: "A disc in a corner can never be turned back, and it protects your discs beside it. It's nearly always right to take a corner while you can, because the chance may be gone next turn.", ask: "Can I take a corner?" };
    if (x.gives.length && !m.gives.length) return { id: "gives", short: `It lets ${them} take the corner at ${place(x.gives[0])}.`,
      idea: `Nobody can take a corner unless the other side lets them. Before you play, picture the board after your move, and look at each corner: could ${them} trap a line of your discs from there?`, ask: "After my move, can they reach a corner?" };
    if (x.end !== null && m.end !== null && x.end < m.end) return { id: "count", short: `Played perfectly to the end, ${ending(x.end)}. With the best move, ${ending(m.end)}.`,
      idea: "So close to the end, the computer can work out how the game finishes. Here it's worth counting: picture your move, their best answer, and what is left for you.", ask: "If I play here, what will they play, and then what is left for me?" };
    if (x.beside !== null && m.beside === null) return { id: "beside", short: `It's right next to the empty corner at ${place(x.beside)}.`,
      idea: `Your disc there can become the one ${them} traps to reach the corner, if not now, then later. Stay off the squares around an empty corner unless you have a good reason.`, ask: "Is this square next to an empty corner?" };
    if (x.replies >= m.replies + 2) return { id: "moves", short: `It leaves ${them} ${count(x.replies, "move")}, when you could leave only ${m.replies || "none"}.`,
      idea: `The more moves ${them} has, the easier it is to find a good one. Try to leave few, so that sooner or later only bad ones are left.`, ask: "Which of my moves leaves them the fewest places to play?" };
    if (x.open >= m.open + 2) return { id: "open", short: `It leaves ${x.open} of your discs touching empty squares, when it could be ${m.open || "none"}.`,
      idea: `${them} can only trap your discs from an empty square next to them, so discs on the outside help ${them}. Try to turn over discs on the inside.`, ask: "Are the discs I turn over surrounded, or do they touch empty squares?" };
    return { id: "ahead", short: "The trouble comes a few moves later.",
      idea: `Nothing looks wrong with it at first sight. But the computer tried ${them}'s answers, and your answers to those, and another move came out better.`, ask: "What is their best answer to this move?" };
  }
  const GOOD = 16, FAIR = 50;       // a move is worth 8, a corner 100 (see rate in engine.js), a disc at the end 10

  /* Is the move at a good one? o: { them, best: the move already suggested this turn (or null), ms }
     Gives what explain does, and best: the best move it found; verdict: "only", "best", "good", "fair" or "weak". */
  function judge(s, at, o) {
    const them = o.them, moves = R.moves(s), about = (x) => explain(s, at, Object.assign({ them, ms: 300 }, x));
    if (moves.length === 1) return Object.assign(about(), { verdict: "only", best: at });
    const w = weigh(s, at, o.best, o.ms || 600), isBest = w.best === at;
    if (w.gap <= GOOD) {
      const x = about({ looked: isBest ? null : w.best, best: isBest });
      for (const p of x.parts) if (!isBest && p.title === "The move you were looking at") p.title = "The computer's choice";
      return Object.assign(x, { verdict: isBest ? "best" : "good", best: w.best, short: `${isBest ? "Great choice! The computer would play it too." : "Good move."} ${x.short}` });
    }
    const all = moves.map((k) => measure(s, k)), x = all.find((k) => k.at === at), m = all.find((k) => k.at === w.best);
    if (w.ends) { x.end = w.ends[at]; m.end = w.ends[w.best]; }
    const wrong = fault(m, x, them), fair = w.gap <= FAIR;
    const short = `${fair ? "Not bad, but there's a better move." : "Not a good move."} ${wrong.short}`;
    const better = explain(s, w.best, { them, looked: at, ms: 300 });
    return {
      id: wrong.id, verdict: fair ? "fair" : "weak", best: w.best, against: w.best, short,
      parts: [{ title: fair ? "What could be better" : "What's wrong with it", text: `${wrong.short} ${wrong.idea}` },
        { title: "What this move does", text: facts(x, all.filter((k) => k !== x), them, wrong.id) },
        { title: "A better move", text: `${place(m.at).replace("row", "Row")}. ${better.short}` },
        { title: "Next time, ask yourself", text: wrong.ask }],
    };
  }

  const api = { explain, judge, weigh, measure, safe, open };
  if (typeof module !== "undefined") module.exports = api; else root.ReversiCoach = api;
})(this);
