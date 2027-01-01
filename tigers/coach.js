/* Goats and Tigers: the lesson behind a hint. It measures a move (goats in danger, tigers
   trapped, how many moves the tigers have), compares it with your other moves, and puts the
   difference into words.
   No screen code, so it runs in Node too. Every sentence is about something it has checked. */
(function (root) {
  "use strict";
  const T = typeof module !== "undefined" ? require("./engine.js") : root.Tigers;
  const J = typeof module !== "undefined" ? require("../shared/judge.js") : root.Judge;

  const edge = (at) => at < 5 || at > 19 || at % 5 === 0 || at % 5 === 4;
  // The tigers' moves, if it were their turn.
  const tigerMoves = (s, b) => T.moves({ b, turn: 1 - s.goats, goats: s.goats, hand: 0, over: false });
  function measure(s, m) {
    const next = T.play(s, m);
    return { m, next, takes: T.over(m) !== null, danger: T.inDanger(next.b).length, shut: T.trapped(next.b).length, free: tigerMoves(s, next.b).length };
  }

  /* ---------- The words ---------- */
  const point = (at) => `row ${Math.floor(at / 5) + 1}, column ${(at % 5) + 1}`;
  const place = (m) => (T.from(m) === null ? point(T.to(m)) : `${point(T.from(m))}, to ${point(T.to(m))}`);
  const count = (n, one) => `${n || "no"} ${one}${n === 1 ? "" : "s"}`;
  const range = (list) => { const a = Math.min(...list), b = Math.max(...list); return a === b ? `${a || "none"}` : `${a} to ${b}`; };

  const ahead = (best) => ({
    id: "ahead", short: `Looking several moves ahead, it comes out ${best ? "best" : "well"}.`,
    idea: "No single rule picks this move. The computer tried each move, then the answers to it, and liked where this one led. When your moves look alike, do the same on a small scale: picture the best answer to each one.",
    ask: "What is their best answer to this move?",
  });
  // The main reason for the move: { id, short (one sentence), idea, ask }
  function reason(s, m, others, before, best) {
    const goats = s.turn === s.goats;
    const mean = (k) => others.reduce((n, x) => n + x[k], 0) / others.length;
    const share = (test) => others.filter(test).length * 2 > others.length;
    if (m.next.over && m.next.winner === s.turn) return {
      id: "win", short: "It wins!",
      idea: goats ? "The last tiger can't move, so the goats win. Shutting the tigers in one at a time is how the goats win." : m.next.why === "taken" ? "That's the fifth goat, so the tigers win." : "The goats have no move left, so the tigers win.",
      ask: "Can I win right now?",
    };
    if (m.next.over) return {
      id: "tie", short: "It makes a tie.",
      idea: (best ? "The computer didn't find anything better. " : "") + "When you're in trouble, going back and forth to repeat the position can save the game. When you're doing well, avoid it.",
      ask: "Am I doing well enough to play on?",
    };
    if (!others.length) return {
      id: "only", short: "It's your only move.",
      idea: goats ? "You have no choice this time. Once the goats are all down, keep an empty point or two that only goats can use, so you always have a safe move." : "You have no choice this time. That's a warning: the goats win by leaving the tigers nowhere to go, so look for ways to open the board up.",
      ask: "Will I still have a choice of moves on my next turn?",
    };
    if (goats) {
      const risky = others.filter((x) => x.danger).length;
      if (m.shut > before.shut) return {
        id: "trap", short: `It traps ${m.shut - before.shut === 1 ? "a tiger" : "more than one tiger"}.`,
        idea: `A tiger is trapped when every point beside it is full, and every point it could jump to is full too. That makes ${m.shut} of 4. ` + (m.danger ? "" : "And it leaves no goat in danger. ") + "A trapped tiger can get out again if you move a goat away, so leave those goats where they are.",
        ask: "Which tiger has the fewest ways out, and can I fill one?",
      };
      if (m.danger < before.danger) {
        const jumps = tigerMoves(s, s.b).filter((k) => T.over(k) !== null);
        const fills = jumps.some((k) => T.to(k) === T.to(m.m)), away = T.from(m.m) !== null && jumps.some((k) => T.over(k) === T.from(m.m));
        return {
          id: "save", short: `It keeps ${before.danger - m.danger === 1 ? "a goat" : `${before.danger - m.danger} goats`} from being taken.`,
          idea: (fills ? "A tiger was ready to jump a goat and land on this point. With a goat here, there's nowhere to land. " : away ? "This goat could have been jumped, so it moves out of the way. " : "") +
            "A tiger needs three points in a straight line: itself, your goat, and an empty point behind it. Fill that empty point and the goat is safe." + (m.danger ? " It can't save every goat this time." : ""),
          ask: "Is there an empty point straight behind any goat that's beside a tiger?",
        };
      }
      if (m.danger) return {
        id: "risk", short: risky === others.length ? `Every move leaves a goat in danger. This ${best ? "looks like the best of them" : "is one of the better ones"}.` : `It leaves a goat in danger, but looking ahead ${best ? "it still seems best" : "it seems worth it"}.`,
        idea: s.taken === T.TO_WIN - 1 ? "Be careful: the tigers have four goats already, and one more wins the game for them. From here, a goat in danger is a last resort."
          : risky === others.length ? "You can't keep every goat safe this time. The tigers need five, so losing one isn't the end. Give up the one that costs you least." : "Losing a goat is usually bad, so this is an exception. The computer looked several moves ahead and still liked it. Sometimes one goat is worth it to draw a tiger out of place.",
        ask: "If they take this goat, what do I get for it?",
      };
      if (risky * 3 >= others.length) return {
        id: "avoid", short: `It leaves no goat in danger. ${risky === others.length ? "Every other move does." : `${risky} of your other moves ${risky === 1 ? "does" : "do"}.`}`,
        idea: "The tigers win only by taking goats, so not losing any is the biggest part of playing the goats well. Before you play, look at each goat beside a tiger, and at the point straight behind it.",
        ask: "After my move, can a tiger jump any goat?",
      };
      if (m.free <= mean("free") - 1 && share((x) => x.free > m.free)) return {
        id: "squeeze", short: `It leaves the tigers ${count(m.free, "move")}, fewer than most moves would.`,
        idea: "The goats win by taking away the tigers' space a little at a time. No goat is in danger after this move, so you gain room for free.",
        ask: "Which safe move leaves the tigers the least room?",
      };
      if (T.from(m.m) === null && edge(T.to(m.m))) return {
        id: "edge", short: "It's a safe place, at the edge of the board.",
        idea: T.to(m.m) % 20 === 0 || T.to(m.m) % 20 === 4 ? "A goat in a corner can never be jumped, because there's no point behind it. Fill the edges first, then work inward with your goats close together."
          : "A goat at the edge can only be jumped along that edge, but one in the middle can be jumped from many sides. Fill the edges first, then work inward with your goats close together.",
        ask: "Is there a safe point at the edge I can fill first?",
      };
      return ahead(best);
    }
    if (m.takes) return {
      id: "take", short: "It takes a goat.",
      idea: `That's ${m.next.taken} of the 5 you need. Each goat you take also opens up the board, which makes the tigers harder to trap. Just look where you land: the goats sometimes give one up to lead a tiger into a corner.`,
      ask: "Can I take a goat, and can my tiger get away afterward?",
    };
    if (m.danger > before.danger && m.danger > 1) return {
      id: "fork", short: `It threatens ${m.danger} goats at once.`,
      idea: "The goats have one move each turn. If you threaten two goats, they often can't save both. Making two threats together is the tigers' best weapon.",
      ask: "Which point lets my tigers threaten two goats at once?",
    };
    if (m.danger > before.danger) return {
      id: "threat", short: "It threatens to take a goat.",
      idea: "The goats now have to spend their move saving it, instead of shutting you in. Look for a goat with an empty point straight behind it, and put a tiger on the other side.",
      ask: "Which goats have an empty point behind them, and can I get beside one?",
    };
    if (m.shut < before.shut) return {
      id: "free", short: `It frees ${before.shut - m.shut === 1 ? "a trapped tiger" : "trapped tigers"}.`,
      idea: "The goats win when no tiger can move, so every tiger that's shut in brings that closer. Open a way out while you still can: later there may be none.",
      ask: "Is any tiger nearly shut in, and can I make room for it?",
    };
    if (m.free >= mean("free") + 1 && share((x) => x.free < m.free)) return {
      id: "room", short: `It gives your tigers room: ${count(m.free, "move")}, more than most moves would.`,
      idea: "Tigers that can move are hard to trap and can threaten in more places. When there's nothing to take, choose the move that keeps the most ways open.",
      ask: "Which move leaves my tigers the most places to go?",
    };
    if (T.NEXT[T.to(m.m)].length === 8 && T.NEXT[T.from(m.m)].length < 8) return {
      id: "middle", short: "It puts a tiger on a point with 8 lines to move along.",
      idea: "Points differ: some have 8 lines, some only 3 or 4. A tiger where many lines meet can go more ways, and is harder to shut in. The 9 points in the middle of the board hold all the ones with 8.",
      ask: "How many lines leave the point I'm moving to?",
    };
    return ahead(best);
  }

  // The move to compare with: the one you were looking at, else a tempting or a bad one.
  function rival(s, m, others, looked) {
    const mine = others.find((x) => x.m === looked);
    if (mine) return { x: mine, title: "The move you were looking at" };
    if (!others.length) return null;
    const goats = s.turn === s.goats;
    if (!goats && !m.takes && others.some((x) => x.takes)) return { x: others.find((x) => x.takes), title: "The tempting move" };
    const bad = (x) => (goats ? x.danger * 100 + x.free : -x.free);
    return { x: others.reduce((p, x) => (bad(x) > bad(p) ? x : p)), title: "Another move" };
  }
  // close: x is the better one, but only just.
  function compare(s, m, x, close) {
    const goats = s.turn === s.goats, says = [], but = [];
    const wins = (k) => k.next.over && k.next.winner === s.turn;
    if (wins(x)) says.push("It wins too.".replace(wins(m) ? "" : " too", ""));
    else if (wins(m)) but.push("It doesn't win yet.");
    else if (x.next.over) but.push("It makes a tie.");
    else {
      if (goats) {
        if (x.danger > m.danger) but.push(`It leaves ${count(x.danger, "goat")} in danger, not ${m.danger || "none"}.`);
        if (x.danger < m.danger) says.push(`It leaves ${x.danger ? "fewer goats" : "no goat"} in danger.`);
      } else {
        if (x.takes) says.push(`It takes a goat${m.takes ? " too" : ""}.`);
        else if (m.takes) but.push("It doesn't take a goat.");
        if (x.danger < m.danger) but.push(`It threatens ${count(x.danger, "goat")}, not ${m.danger}.`);
        if (x.danger > m.danger) says.push(`It threatens ${count(x.danger, "goat")}, not ${m.danger || "none"}.`);
      }
      if (x.shut !== m.shut) (goats === (x.shut < m.shut) ? but : says).push(`It leaves ${x.shut || "none"} of the 4 tigers trapped, not ${m.shut || "none"}.`);
      if (Math.abs(x.free - m.free) >= 2) (goats === (x.free > m.free) ? but : says).push(`It leaves the tigers ${count(x.free, "move")}, not ${m.free}.`);
    }
    if (close && !wins(x)) but.push("The computer likes it a little better, but there's not much between them.");
    if (!but.length) but.push(wins(x) ? (wins(m) ? "Either one will do." : "That's better, because the game is won at once.") : says.length
      ? "So it has something going for it, but the computer liked the other one better when it looked further ahead."
      : "On these simple measures there isn't much between them. The computer chose by looking further ahead.");
    return [`${place(x.m).replace("row", "Row")}.`, ...says, ...but].join(" ");
  }

  /* About the move at, in state s. o: { looked: the move you were looking at (or null) }
     Gives { id, short: for the message, parts: [{ title, text }], against: the move compared with } */
  function explain(s, at, o) {
    const goats = s.turn === s.goats, all = T.moves(s).map((k) => measure(s, k));
    const m = all.find((x) => x.m === at), others = all.filter((x) => x !== m);
    const before = { danger: T.inDanger(s.b).length, shut: T.trapped(s.b).length };
    const why = reason(s, m, others, before, o.best !== false), other = rival(s, m, others, o.looked);
    const parts = [{ title: "The idea", text: `${why.short} ${why.idea}` }];
    if (!m.next.over) parts.push({ title: "What this move does", text: facts(s, m, others) });
    if (other) parts.push({ title: other.title, text: compare(s, m, other.x, o.best === false) });
    parts.push({ title: "Next time, ask yourself", text: why.ask });
    return { id: why.id, short: why.short, parts, against: other ? other.x.m : null };
  }
  // What a move does, in numbers.
  function facts(s, m, others) {
    const goats = s.turn === s.goats;
    if (m.next.over) return m.next.winner === null ? "It ends the game in a tie." : "It ends the game.";
    const than = (k) => (others.length ? ` With your other ${others.length === 1 ? "move" : "moves"} it's ${range(others.map((x) => x[k]))}.` : "");
    return [
      goats ? `After it, ${count(m.danger, "goat")} can be taken next.${than("danger")}` : `After it, your tigers threaten ${count(m.danger, "goat")}.${than("danger")}`,
      `The tigers have ${count(m.free, "move")}.${than("free")} ${goats ? "Fewer" : "More"} is better for you.`,
      `${m.shut || "None"} of the 4 tigers ${m.shut === 1 ? "is" : "are"} trapped, and ${m.next.taken || "none"} of the 5 goats the tigers need ${m.next.taken === 1 ? "has" : "have"} been taken.`,
    ].join(" ");
  }

  /* ---------- Is it a good move? ---------- */
  // What's wrong with x, when m is better. The first is the main thing.
  function fault(s, m, x, before) {
    const goats = s.turn === s.goats, wins = (k) => k.next.over && k.next.winner === s.turn;
    if (wins(m) && !wins(x)) return { id: "win", short: "You could win right now with another move.",
      idea: goats ? "Three tigers are shut in already. Look for the last way out of the fourth, and fill it." : m.next.why === "taken" ? "You have four goats, and one more wins. Look at each goat beside a tiger, and at the point straight behind it." : "The goats are nearly out of moves. Look for the point that leaves them none.",
      ask: "Can I win right now?" };
    if (x.next.over) return { id: "tie", short: "It makes a tie, and you could do better.",
      idea: "The same position three times is a tie. That's useful when you're in trouble, but here another move gives you more.", ask: "Am I doing well enough to play on?" };
    if (goats) {
      if (x.danger && !m.danger && s.taken === T.TO_WIN - 1) return { id: "fifth", short: "It lets the tigers take their fifth goat, and win.",
        idea: "The tigers have four goats already, so one more ends the game. From here on, keeping every goat safe comes before everything else.", ask: "After my move, can a tiger jump any goat?" };
      if (x.danger > m.danger) return before.danger && x.danger >= before.danger
        ? { id: "danger", short: `${before.danger === 1 ? "A goat is" : `${before.danger} goats are`} in danger, and this doesn't help.`,
          idea: "When a tiger is ready to take a goat, deal with that first. Fill the empty point behind the goat, or, once all the goats are down, move the goat away.", ask: "Is any goat in danger right now?" }
        : { id: "danger", short: `It leaves ${x.danger === 1 ? "a goat" : `${x.danger} goats`} in danger.`,
          idea: "A tiger needs three points in a straight line: itself, your goat, and an empty point behind it. Before you play, check each goat beside a tiger for an empty point behind it.", ask: "After my move, can a tiger jump any goat?" };
      if (m.shut > x.shut) return { id: "trap", short: "Another move would trap a tiger.",
        idea: "A tiger is trapped when every point beside it is full, and every point it could jump to is full too. Look for a tiger with only one way out.", ask: "Which tiger has the fewest ways out, and can I fill one?" };
      if (x.free >= m.free + 2) return { id: "room", short: `It leaves the tigers ${count(x.free, "move")}, when you could leave only ${m.free || "none"}.`,
        idea: "The goats win by taking away the tigers' space a little at a time. When no goat is in danger, choose the safe move that leaves the tigers the least room.", ask: "Which safe move leaves the tigers the least room?" };
      return J.later("the tigers'");
    }
    if (m.takes && !x.takes) return { id: "take", short: "You could take a goat instead.",
      idea: "You need five goats, and each one you take opens up the board too. Look at each goat beside a tiger: if the point straight behind it is empty, you can jump it.", ask: "Can I take a goat, and can my tiger get away afterward?" };
    if (m.danger > x.danger) return { id: "threat", short: `Another move would threaten ${m.danger === 1 ? "a goat" : `${m.danger} goats`}.`,
      idea: "A threat makes the goats spend their move on saving a goat, instead of shutting you in. Two threats at once are better still, because the goats often can't stop both.", ask: "Where can a tiger go to get beside a goat with an empty point behind it?" };
    if (x.shut > m.shut) return { id: "shut", short: `It leaves ${x.shut} of your tigers trapped, when it could be ${m.shut || "none"}.`,
      idea: "The goats win when no tiger can move, so keep a way out for every tiger. It's easier to stay free than to get free later.", ask: "Is any tiger nearly shut in, and can I make room for it?" };
    if (x.free <= m.free - 2) return { id: "room", short: `It leaves your tigers ${count(x.free, "move")}, when you could have ${m.free}.`,
      idea: "Tigers that can move are hard to trap and can threaten in more places. When there's nothing to take, choose the move that keeps the most ways open.", ask: "Which move leaves my tigers the most places to go?" };
    return J.later("the goats'");
  }
  const GOOD = 20, FAIR = 150;       // a goat taken is worth 1000, a tiger trapped 130, a tiger's move 7 (see rate in engine.js)

  function weigh(s, at, best, ms) {
    const w = J.weigh({ moves: T.moves(s), at, best, ms, from: 2, to: 24, value: (k, d, low, stop) => T.value(s, k, d, low, stop) });
    // Looking ahead, winning now or later (or losing) is nearly the same. To a player it isn't.
    const x = T.play(s, at), m = T.play(s, w.best), wins = (n) => n.over && n.winner === s.turn;
    const fifth = (n) => s.turn === s.goats && s.taken === T.TO_WIN - 1 && T.inDanger(n.b).length > 0;
    if (wins(m) && !wins(x)) w.gap = Math.max(w.gap, GOOD + 1);
    if (fifth(x) && !fifth(m)) w.gap = Math.max(w.gap, FAIR + 1);
    return w;
  }

  /* Is the move at a good one? o: { best: the move already suggested this turn (or null), ms }
     Gives what explain does, and best: the best move it found; verdict: "only", "best", "good", "fair" or "weak";
     same: whether it makes no difference to who wins, as far as it can see. */
  function judge(s, at, o) {
    const moves = T.moves(s), about = (x) => explain(s, at, x || {});
    if (moves.length === 1) return Object.assign(about(), { verdict: "only", best: at });
    const w = weigh(s, at, o.best, o.ms || 700);
    const all = moves.map((k) => measure(s, k)), x = all.find((k) => k.m === at), m = all.find((k) => k.m === w.best);
    const before = { danger: T.inDanger(s.b).length };
    // same: looking ahead, this move wins (or loses) the game just as the best one does.
    const same = Math.min(Math.abs(w.own), Math.abs(w.top)) > 50000 && Math.sign(w.own) === Math.sign(w.top);
    return Object.assign(J.verdict({
      at, w, good: GOOD, fair: FAIR, about, fault: () => fault(s, m, x, before),
      facts: () => facts(s, x, all.filter((k) => k !== x)),
      better: () => `${place(m.m).replace("row", "Row")}. ${explain(s, m.m, { looked: at }).short}`,
    }), { same });
  }

  const api = { explain, judge, weigh };
  if (typeof module !== "undefined") module.exports = api; else root.TigersCoach = api;
})(this);
