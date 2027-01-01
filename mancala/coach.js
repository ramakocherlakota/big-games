/* Mancala: the lesson behind a hint. It measures a move (another turn, stones taken, what the
   other player could take next, free turns made or spoiled), compares it with your other
   moves, and puts the difference into words.
   No screen code, so it runs in Node too. Every sentence is about something it has checked. */
(function (root) {
  "use strict";
  const M = typeof module !== "undefined" ? require("./engine.js") : root.Mancala;
  const J = typeof module !== "undefined" ? require("../shared/judge.js") : root.Judge;
  const SOLVE = 18;          // with this many stones or fewer in the cups, try playing it out to the end

  const inCups = (s) => [0, 1].reduce((n, p) => n + M.cups(p).reduce((k, c) => k + s.b[c], 0), 0);
  // What a player could do if it were their turn: the cups that give another turn, and the most one move takes.
  function chances(b, p) {
    const s = { b, turn: p, over: false, again: false }, out = { free: [], most: 0 };
    for (const c of M.moves(s)) {
      const t = M.trace(s, c);
      if (t.end === M.store(p)) out.free.push(c);
      out.most = Math.max(out.most, t.captured);
    }
    return out;
  }
  function measure(s, at) {
    const me = s.turn, t = M.trace(s, at), next = t.next;
    return {
      at, next, again: next.again, takes: t.captured, end: null,
      got: next.b[M.store(me)] - s.b[M.store(me)] - (t.swept ? t.swept[me] : 0),
      them: chances(next.b, 1 - me), mine: chances(next.b, me),
    };
  }
  // How many stones ahead you finish if both sides play perfectly from here; null if there isn't time.
  function finish(s, next, stop) {
    try {
      const v = M.search(next, 1000, -Infinity, Infinity, stop) * (next.turn === s.turn ? 1 : -1);
      return (v - 10000 * Math.sign(v)) / 10;
    } catch (e) {
      if (e instanceof Error) throw e;
      return null;          // out of time
    }
  }

  /* ---------- The words ---------- */
  const place = (at) => `cup ${(at % 7) + 1}`;
  const stones = (n) => `${n || "no"} stone${n === 1 ? "" : "s"}`;
  const range = (list) => { const a = Math.min(...list), b = Math.max(...list); return a === b ? `${a || "none"}` : `${a} to ${b}`; };
  const ending = (n) => (n ? `you ${n > 0 ? "win" : "lose"} by ${stones(Math.abs(n))}` : "it's a tie");
  const SEVEN = "Here's a quick way to spot it: number your cups 1 to 6, with 6 beside your store. If a cup's number and its stones add up to 7, its last stone lands in your store.";

  // The main reason for the move: { id, short (one sentence), idea, ask }
  function reason(s, m, all, others, before, them, best) {
    if (!others.length) return {
      id: "only", short: "It's your only move.",
      idea: "All your other cups are empty, so you have no choice this time. It helps to keep stones in several cups: you have more to choose from, and the stones left on your side at the end are yours.",
      ask: "Will I still have a choice of cups on my next turn?",
    };
    if (m.next.over) return {
      id: "end", short: `It ends the game, and ${ending(m.end)}.`,
      idea: "The game stops as soon as one side is empty, and each player keeps the stones on their own side. So when you are ahead, ending it quickly can be a good plan.",
      ask: "If the game ended now, who would have more stones?",
    };
    if (m.again) {
      const free = all.filter((x) => x.again), last = free.every((x) => x.at <= m.at);
      return {
        id: "again", short: "The last stone lands in your store, so you go again.",
        idea: `Another turn is worth a lot: you gain a stone, and ${them} gets no chance to answer. ${SEVEN}` +
          (free.length > 1 && last ? " You have more than one cup like that. It's usually best to play the one nearest your store first, because playing the others would add a stone to it and spoil it." : ""),
        ask: "Do any of my cups add up to 7?",
      };
    }
    if (m.takes) return {
      id: "take", short: `It takes ${stones(m.takes)}.`,
      idea: "When your last stone lands in an empty cup of yours, you take it and everything in the cup across from it. So your empty cups are useful: each one is a trap, if another cup of yours has just enough stones to reach it.",
      ask: "Which of my cups are empty, what is across from them, and can I land there?",
    };
    if (m.end !== null) return {
      id: "count", short: `Played perfectly to the end, ${ending(m.end)}.`,
      idea: `Few stones are left, so the computer worked the game out to the end. In the ending, remember that stones still on your side when a side runs out are yours. If ${them} is running out of stones, holding on to yours can pay.`,
      ask: "Which side will be empty first, and who gets the stones that are left?",
    };
    if (before.them.most >= 3 && m.them.most <= before.them.most - 3) return {
      id: "save", short: `It protects your stones: ${them} was ready to take ${before.them.most}.`,
      idea: `Before this move, one move by ${them} could take ${stones(before.them.most)}. Now the most is ${m.them.most || "none"}. ${them} takes stones by landing in an empty cup on their own side, so watch for their empty cups with a lot of your stones across from them. You can move those stones, or drop a stone into the empty cup.`,
      ask: "If it were their turn right now, what could they take?",
    };
    const risky = others.filter((x) => !x.again && x.them.most >= 2);
    if (!m.them.most && risky.length * 2 > others.length) return {
      id: "safe", short: `After it, ${them} can't take any stones with one move.`,
      idea: `Most of your other moves would leave stones for ${them} to take. A big cup of yours is in danger when the cup across from it is empty. When you have no free turn and nothing to take, look for the move that leaves nothing to lose.`,
      ask: "After my move, which of their cups are empty, and what do I have across from them?",
    };
    if (m.them.free.length < before.them.free.length) return {
      id: "spoil", short: `It spoils a free turn for ${them}.`,
      idea: `${them} had ${before.them.free.length === 1 ? "a cup" : `${before.them.free.length} cups`} ready to land exactly in their store. Dropping a stone into a cup like that makes it go one too far.`,
      ask: "Do any of their cups add up to 7, and can I drop a stone in one?",
    };
    const ready = m.mine.free.filter((c) => !before.mine.free.includes(c));
    if (ready.length) return {
      id: "ready", short: `It gets ${place(ready[0])} ready for a free turn.`,
      idea: `Next time, ${place(ready[0])} will land exactly in your store, unless ${them} drops a stone in it first. ${SEVEN}`,
      ask: "Which move makes one of my cups add up to 7?",
    };
    if (m.got) return {
      id: "store", short: "It puts a stone in your store, where nobody can take it.",
      idea: "Stones in your cups can still be lost, but a stone in your store is yours for good. A steady trickle into the store adds up when there's nothing bigger to do.",
      ask: "Does this move pass my store?",
    };
    return {
      id: "ahead", short: `Looking several moves ahead, it comes out ${best ? "best" : "well"}.`,
      idea: "No single rule picks this move. The computer tried each cup, then the answers to it, and liked where this one led. When your moves look alike, do the same on a small scale: picture the best answer to each one.",
      ask: "What is their best answer to this move?",
    };
  }

  // The move to compare with: the one you were looking at, else the one that gains the most now, else a risky one.
  function rival(m, others, looked) {
    const mine = others.find((x) => x.at === looked);
    if (mine) return { x: mine, title: "The move you were looking at" };
    if (!others.length) return null;
    const most = others.reduce((p, x) => (x.got > p.got ? x : p));
    if (most.got > m.got) return { x: most, title: "The tempting move" };
    const bad = (x) => (x.again ? -10 : x.them.most);
    return { x: others.reduce((p, x) => (bad(x) > bad(p) ? x : p)), title: "Another move" };
  }
  // close: x is the better one, but only just.
  function compare(m, x, them, close) {
    const says = [], but = [];
    if (x.again) says.push("It gives you another turn too.".replace(m.again ? "" : " too", ""));
    else if (m.again) but.push("It doesn't give you another turn.");
    if (x.takes) says.push(`It takes ${stones(x.takes)}.`);
    else if (m.takes) but.push("It doesn't take anything.");
    if (!x.takes && x.got > m.got) says.push(`It puts ${stones(x.got)} in your store.`);
    // After another turn, what the other player could do isn't settled yet.
    if (!x.again && !x.next.over) {
      if (x.them.most && (m.again || m.next.over || x.them.most > m.them.most)) but.push(`It lets ${them} take ${stones(x.them.most)}.`);
      if (x.them.free.length && (m.again || m.next.over || x.them.free.length > m.them.free.length)) but.push(`It leaves ${them} ${x.them.free.length === 1 ? "a free turn" : `${x.them.free.length} free turns to pick from`}.`);
    }
    const same = x.end !== null && x.end === m.end;
    if (same) says.push("Played perfectly to the end, it comes out just the same, so it's just as good.");
    else if (x.end !== null && m.end !== null) but.push(`Played perfectly to the end, ${ending(x.end)}.`);
    if (close && !same) but.push("The computer likes it a little better, but there's not much between them.");
    if (!but.length && !same) but.push(says.length
      ? "So it has something going for it, but the computer liked the other one better when it looked further ahead."
      : "On these simple measures there isn't much between them. The computer chose by looking further ahead.");
    return [`${place(x.at).replace("cup", "Cup")}.`, ...says, ...but].join(" ");
  }

  /* About the move at, in state s. o: { them: the other player's name, looked: the move you
     were looking at (or null), ms: time for playing out the end }
     Gives { id, short: for the message, parts: [{ title, text }], against: the move compared with } */
  function explain(s, at, o) {
    const them = o.them, me = s.turn, all = M.moves(s).map((c) => measure(s, c));
    const m = all.find((x) => x.at === at), others = all.filter((x) => x !== m);
    const before = { them: chances(s.b, 1 - me), mine: chances(s.b, me) };
    const other = rival(m, others, o.looked);
    if (inCups(s) <= SOLVE || m.next.over) {
      const stop = Date.now() + (o.ms || 500);
      m.end = finish(s, m.next, stop);
      if (m.end !== null && other) other.x.end = finish(s, other.x.next, stop);
      // The hint ran out of time and missed something: don't claim it's perfect. (An ended game is certain.)
      if (other && other.x.end !== null && other.x.end > m.end) { other.x.end = null; if (!m.next.over) m.end = null; }
    }
    const why = reason(s, m, all, others, before, them, o.best !== false);
    const parts = [{ title: "The idea", text: `${why.short} ${why.idea}` }, { title: "What this move does", text: facts(s, m, others, them, why.id) }];
    if (other) parts.push({ title: other.title, text: compare(m, other.x, them, o.best === false) });
    parts.push({ title: "Next time, ask yourself", text: why.ask });
    return { id: why.id, short: why.short, parts, against: other ? other.x.at : null };
  }
  // What a move does, in numbers.
  function facts(s, m, others, them, id) {
    const me = s.turn;
    const facts = [`You play ${stones(s.b[m.at])}, and ${m.got ? `${m.got} ${m.got === 1 ? "goes" : "go"}` : "none go"} in your store.`];
    if (!m.next.over) {
      const total = s.b.reduce((n, x) => n + x, 0), have = m.next.b[M.store(me)], need = Math.floor(total / 2) + 1;
      facts.push(have >= need ? `That makes ${have}, more than half of all the stones, so you can't lose.` : `That makes ${have}. You need ${need} to be sure of winning.`);
      if (m.again) {
        const then = m.mine;
        if (then.free.length) facts.push(`Then ${place(then.free[then.free.length - 1])} can give you yet another turn.`);
        if (then.most) facts.push(`${then.free.length ? "Or you" : "Then you"} can take ${stones(then.most)}.`);
      } else {
        const rest = others.filter((x) => !x.again && !x.next.over);
        if (!m.them.most && rest.every((x) => !x.them.most)) facts.push(`After it, ${them} can't take anything with one move.`);
        else facts.push(`After it, the most ${them} can take with one move is ${m.them.most || "none"}.${rest.length ? ` With your other ${rest.length === 1 ? "move" : "moves"} it's ${range(rest.map((x) => x.them.most))}.` : ""} Fewer is better for you.`);
        if (m.them.free.length) facts.push(`${them} has ${m.them.free.length === 1 ? "a free turn" : `${m.them.free.length} free turns`} ready.`);
      }
      if (m.end !== null && id !== "count") facts.push(`Played perfectly to the end, ${ending(m.end)}.`);
    } else if (id !== "end") facts.push(`That ends the game, and ${ending(m.end)}.`);
    return facts.join(" ");
  }

  /* ---------- Is it a good move? ---------- */
  // What's wrong with x, when m is better. The first is the main thing.
  function fault(m, x, them) {
    const lets = x.again || x.next.over ? 0 : x.them.most, less = m.again || m.next.over ? 0 : m.them.most;
    const loses = { id: "lets", short: `It lets ${them} take ${stones(lets)}.`,
      idea: `${them} takes stones by landing in an empty cup on their own side, with yours across from it. Before you play, look at each empty cup of theirs, and at what you have across from it.`, ask: "After my move, what could they take?" };
    if (lets > less && lets >= 3 && lets >= m.takes) return loses;
    if (m.again && !x.again) return { id: "again", short: "Another cup would give you another turn.",
      idea: `Another turn is worth a lot: you gain a stone, and ${them} gets no chance to answer. ${SEVEN}`, ask: "Do any of my cups add up to 7?" };
    if (m.takes > x.takes) return { id: "take", short: x.takes ? `It takes ${stones(x.takes)}, but another cup could take ${m.takes}.` : `Another cup could take ${stones(m.takes)}.`,
      idea: "When your last stone lands in an empty cup of yours, you take it and everything in the cup across from it. Look at each of your empty cups, and count whether another cup can just reach it.", ask: "Can I land in an empty cup of mine, and what is across from it?" };
    if (m.again && x.again && m.at > x.at) return { id: "order", short: "It gives you another turn, but it's better to play another cup first.",
      idea: "You have more than one cup that gives another turn. Play the one nearest your store first. Playing this one first adds a stone to the other, and spoils its free turn.", ask: "Which of my free turns is nearest my store?" };
    if (lets > less) return loses;
    if (x.end !== null && m.end !== null && x.end < m.end) return { id: "count", short: `Played perfectly to the end, ${ending(x.end)}. With the best move, ${ending(m.end)}.`,
      idea: "With so few stones left, the computer can work out how the game finishes. Here it's worth counting: which side will be empty first, and who keeps the stones that are left?", ask: "Which side will be empty first?" };
    if (!x.again && !x.next.over && !m.again && !m.next.over && x.them.free.length > m.them.free.length) return { id: "free", short: `It leaves ${them} ${x.them.free.length === 1 ? "a free turn" : `${x.them.free.length} free turns to pick from`}.`,
      idea: `A free turn comes when a cup's number and its stones add up to 7. You can spoil one of ${them}'s by dropping a stone into that cup.`, ask: "Do any of their cups add up to 7, and can I drop a stone in one?" };
    if (!x.got && m.got) return { id: "store", short: "It doesn't put anything in your store.",
      idea: "Stones in your cups can still be lost, but a stone in your store is yours for good. When there's nothing bigger to do, a move that passes your store gains one for sure.", ask: "Does this move pass my store?" };
    return J.later(`${them}'s`);
  }
  const GOOD = 12, FAIR = 40;       // a stone in the store is worth 10 (see rate in engine.js)

  function weigh(s, at, best, ms) {
    const moves = M.moves(s), nexts = new Map(moves.map((k) => [k, M.quick(s, k)]));
    return J.weigh({ moves, at, best, ms, from: 4, to: 40, value(k, d, low, stop) {
      const n = nexts.get(k);
      return n.turn === s.turn && !n.over ? M.search(n, d - 1, low, Infinity, stop) : -M.search(n, d - 1, -Infinity, -low, stop);
    } });
  }

  /* Is the move at a good one? o: { them, best: the move already suggested this turn (or null), ms }
     Gives what explain does, and best: the best move it found; verdict: "only", "best", "good", "fair" or "weak";
     same: near the end, whether it makes no difference to who wins. */
  function judge(s, at, o) {
    const them = o.them, moves = M.moves(s), about = (x) => explain(s, at, Object.assign({ them, ms: 150 }, x));
    if (moves.length === 1) return Object.assign(about(), { verdict: "only", best: at });
    const w = weigh(s, at, o.best, o.ms || 600);
    const all = moves.map((k) => measure(s, k)), x = all.find((k) => k.at === at), m = all.find((k) => k.at === w.best);
    const few = inCups(s) <= SOLVE;
    for (const k of [x, m]) if (few || k.next.over) k.end = finish(s, k.next, Date.now() + 150);
    // same: the game is worked out to the end, and this move wins (or loses) it just as the best one does.
    const same = Math.min(Math.abs(w.own), Math.abs(w.top)) > 5000 && Math.sign(w.own) === Math.sign(w.top);
    return Object.assign(J.verdict({
      at, w, good: GOOD, fair: FAIR, about, fault: () => fault(m, x, them),
      facts: (id) => facts(s, x, all.filter((k) => k !== x), them, id),
      better: () => `${place(m.at).replace("cup", "Cup")}. ${explain(s, m.at, { them, looked: at, ms: 150 }).short}`,
    }), { same });
  }

  const api = { explain, judge, weigh, chances };
  if (typeof module !== "undefined") module.exports = api; else root.MancalaCoach = api;
})(this);
