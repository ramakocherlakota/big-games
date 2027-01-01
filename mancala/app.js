/* Mancala: the board and the words. Turns, the computer, panels and speech are in
   ../shared/duel.js; the rules are in engine.js.
   Held upright, the board stands on end: player 0's cups go down the left to the store at
   the bottom, player 1's go up the right to the store at the top. Sideways, player 0's cups
   are along the bottom, going right. Either way the stones go round the same way. */
(function () {
  "use strict";
  const M = window.Mancala;
  const cells = [];
  const stones = (n) => `${n} stone${n === 1 ? "" : "s"}`;
  const isStore = (at) => at === 6 || at === 13;
  const place = (at) => `cup ${(at % 7) + 1}`;

  const HELP = "Each player has six cups and one store. The number in each is how many stones it holds. " +
    "Hold your phone or tablet upright and your cups are on the left, with your store at the bottom. Hold it sideways and your cups are along the bottom, with your store on the right. " +
    "A game usually starts with four stones in each cup. You can pick three to six when you start a new game. " +
    "Choose one of your cups. Its stones are dropped one at a time in the cups that follow: along your side, into your store, then back along the other side. They never go in the other player's store. " +
    "If the last stone lands in your store, you go again. " +
    "If the last stone lands in an empty cup of yours, and there are stones in the cup across from it, you take them all, and your last stone too. " +
    "When all six cups on one side are empty, the game is over. The other player keeps the stones still on their side. " +
    "Whoever has more stones in their store wins. " +
    "Tap one of your cups to see where its last stone would land. Tap the green button to play it, or tap the cup again to clear it. " +
    "Hold your finger on any cup to hear how many stones it has, where its last stone would land, and how many stones are across from it. " +
    "Or tap the Move buttons to go through the cups you can play. " +
    "Tap Hint for a good move and the reason for it. Then tap Why?, beside the hint, to learn more: the idea behind it, and how it compares with another move. " +
    "When you're looking at a cup of your own choice, the Hint button changes to Good? Tap it to hear whether it's a good move, and why. Tap the words above the board to hear them again. " +
    "While the stones are moving, tap the board to skip to the end. " +
    "After a game against the computer, tap Where did I go wrong? to see the moves that cost you the most, and what would have been better. " +
    "To play with no help, as on a real board, tap Menu, then No help, like a real board. " +
    "To take a move back, or change how fast the stones move, tap Menu. " +
    "To play with a friend on their own phone, tablet or computer, tap Menu, then Play with a friend.";

  let board;
  function build(space, tap) {
    board = document.createElement("div");
    board.className = "board";
    for (let at = 0; at < 14; at++) {
      const b = document.createElement("button");
      b.type = "button";
      const n = document.createElement("span"), dots = document.createElement("span");
      n.className = "n";
      dots.className = "dots";
      dots.setAttribute("aria-hidden", "true");
      b.append(n, dots);
      if (isStore(at)) { const who = document.createElement("span"); who.className = "whose"; b.append(who); }
      b.addEventListener("click", () => tap(at));
      cells.push(b);
      board.append(b);
    }
    space.append(board);
  }
  // What holding a cup or a store shows and says.
  function describe(v, at) {
    const s = v.s, n = s.b[at], side = at > 6 ? 1 : 0, name = (p) => whose(p) || (p === side ? "This" : "The other");
    if (isStore(at)) {
      const half = Math.floor(s.b.reduce((k, x) => k + x, 0) / 2);
      return [`${name(side)} store`, stones(n), n > half ? "More than half of them all" : `${half + 1} wins`].join("\n");
    }
    const lines = [`${name(side)} ${place(at)}`, n ? stones(n) : "Empty"], bare = v.settings.real;
    if (!bare && v.moves.includes(at)) {
      const t = M.trace(s, at), last = n === 1 ? "It" : "The last one";
      const own = whose(s.turn).replace("Your", "your");
      lines.push(t.end === M.store(s.turn) ? `${last} lands in ${own} store${t.next.over ? "" : ": go again"}`
        : t.captured ? `${last} lands in ${own} ${place(t.end)} and takes ${t.captured}`
        : `${last} lands in ${(t.end > 6 ? 1 : 0) === s.turn ? own : whose(1 - s.turn)} ${place(t.end)}`);
    }
    if (!bare) lines.push(`Across from it: ${s.b[M.across(at)] || "none"}`);
    if (at === v.last) lines.push("The last cup played");
    return lines.join("\n");
  }
  function draw(v) {
    const can = new Set(v.moves);
    const plan = v.pick === null || v.settings.real ? null : M.trace(v.s, v.pick);
    board.classList.toggle("p1-turn", v.s.turn === 1);
    for (let at = 0; at < 14; at++) {
      const b = cells[at], n = v.s.b[at], side = at > 6 ? 1 : 0;
      b.className = `${isStore(at) ? "store" : "cup"} c${at} side${side}` + (n ? "" : " none") + (can.has(at) ? " can" : "") +
        (at === v.pick ? " pick" : "") + (plan && at === plan.end && at !== v.pick ? " end" : "") +
        (plan && plan.captured && at === M.across(plan.end) ? " taken" : "") +
        (v.step && at === v.step.at ? " now" : "") + (at === v.last ? " last" : "");
      b.querySelector(".n").textContent = n;
      const dots = b.querySelector(".dots"), show = Math.min(n, 12);
      if (!isStore(at) && dots.childElementCount !== show) dots.replaceChildren(...Array.from({ length: show }, () => document.createElement("i")));
      const name = duel ? whose(side) : "";
      if (isStore(at)) b.querySelector(".whose").textContent = name && `${name} store`;
      b.dataset.hold = describe(v, at);
      b.setAttribute("aria-label", `${isStore(at) ? `${name} store` : `${name} ${place(at)}`}, ${stones(n)}`);
    }
  }
  const whose = (side) => {
    const p = duel.game && duel.game.players;
    if (!p) return "";
    return p[1].kind !== "human" && side === 0 ? "Your" : `${p[side].name}'s`;
  };

  // The board before a move of yours, with that cup and the better one marked.
  function lookedBack(space, s, at, best) {
    const old = document.createElement("div");
    old.className = "board";
    for (let k = 0; k < 14; k++) {
      const e = document.createElement("div"), n = document.createElement("span"), side = k > 6 ? 1 : 0;
      const what = k === at ? "You played this one" : k === best ? "The better one" : "";
      const name = `${whose(side)} ${isStore(k) ? "store" : place(k)}`;
      e.className = `cell ${isStore(k) ? "store" : "cup"} c${k} side${side}${s.b[k] ? "" : " none"}${k === at ? " wrong" : k === best ? " right" : ""}`;
      n.className = "n";
      n.textContent = s.b[k];
      e.append(n);
      if (isStore(k)) { const w = document.createElement("span"); w.className = "whose"; w.textContent = name; e.append(w); }
      e.setAttribute("role", "img");
      e.setAttribute("aria-label", [name, stones(s.b[k]), what].filter(Boolean).join(", "));
      e.dataset.hold = [name, stones(s.b[k]), what].filter(Boolean).join("\n");
      old.append(e);
    }
    space.append(old);
  }

  let duel = null;
  duel = window.Duel.create({
    prefix: "mancala.v1.", title: "Mancala", help: HELP, rules: M, build,
    draw(v) { if (duel) draw(v); }, place,       // (drawn below, once duel is set)
    defaults: { pace: 500, stones: 4 },
    bare: {
      note: "No help means no hints, and nothing about where the last stone would land or what it would take. You still see how many stones are in each cup.",
      moves: true,
      look: (s, at) => ({ text: `${stones(s.b[at])}.`, button: "Play this cup" }),
    },
    options: (settings) => ({ stones: settings.stones }),
    about: (x) => `${x.stones} stones in each cup.`,
    levels: { easy: "Rose often just picks a cup.", medium: "Rose thinks a little way ahead.", hard: "Rose plans well ahead." },
    choose: "Tap a cup",
    over: "The game is over.",
    first: (who, i) => (who(i) === "You" ? "Tap one of your cups." : `Tap one of ${who.theirs(i)} cups.`),
    nearest: (s, at) => (M.moves(s).includes(at) ? at : null),
    no(s, at, who) {
      if (isStore(at)) return `${cap(who.theirs(at === 6 ? 0 : 1))} store has ${stones(s.b[at])}.`;
      if ((at > 6 ? 1 : 0) !== s.turn) return `That's ${who.theirs(1 - s.turn)} cup. It has ${stones(s.b[at])}.`;
      return "That cup is empty.";
    },
    look(s, at, who) {
      const t = M.trace(s, at), mine = who(s.turn) === "You" ? "your" : who.theirs(s.turn);
      const land = t.end === M.store(s.turn) ? `the last one lands in ${mine} store${t.next.over ? "" : ": go again!"}`
        : t.captured ? `the last one takes ${t.captured}!`
        : (t.end > 6 ? 1 : 0) === s.turn ? `the last one lands on ${mine} side` : `the last one lands on ${who.theirs(1 - s.turn)} side`;
      const one = s.b[at] === 1;
      return { text: `${stones(s.b[at])}: ${one ? land.replace("the last one", "it") : land}.`.replace("!.", "!"), button: t.next.again ? "Play · go again" : t.captured ? `Play · take ${t.captured}` : `Play · ${stones(s.b[at])}` };
    },
    done(s, at, next, who) {
      const t = M.trace(s, at), i = s.turn, got = next.b[M.store(i)] - s.b[M.store(i)] - (t.swept ? t.swept[i] : 0);
      let text = `${who(i)} played ${stones(s.b[at])}` + (t.captured ? ` and took ${t.captured}.` : got && !next.again ? `, and ${got === 1 ? "one" : got} went in ${who(i) === "You" ? "your" : "the"} store.` : ".");
      if (next.again) text += ` | The last one landed in ${who(i) === "You" ? "your" : "the"} store: ${who(i) === "You" ? "go" : `${who(i)} goes`} again!`;
      if (t.swept) for (const p of [0, 1]) if (t.swept[p]) text += ` | ${who(p)} ${who.verb(p, "keep", "keeps")} the ${stones(t.swept[p])} left.`;
      return text;
    },
    // Hint: the reason in a sentence, and the lesson behind it (coach.js) for the Why? button beside it.
    learn: (s, at, who, looked) => window.MancalaCoach.explain(s, at, { them: who(1 - s.turn), looked }),
    // While you're looking at a move of your own, Hint says whether it's a good one.
    judge: (s, at, who, best) => window.MancalaCoach.judge(s, at, { them: who(1 - s.turn), best }),
    // Where did I go wrong? The explanation there leaves out the numbers.
    review: {
      gap: (s, at, ms) => (M.moves(s).length > 1 ? window.MancalaCoach.weigh(s, at, null, ms).gap : 0),
      judge(s, at, who, later) {
        const x = window.MancalaCoach.judge(s, at, { them: who(1 - s.turn), best: null, ms: 900 });
        // What came of it: stones taken in the other side's very next turn (it can be a few moves long).
        const end = later.findIndex((k) => k.s.turn === s.turn);
        const took = (end < 0 ? later : later.slice(0, end)).map((k) => M.trace(k.s, k.m).captured).find((n) => n);
        return window.Judge.inHindsight(x, { small: ["store", "free", "order"], over: 60,
          next: took && x.id === "lets" ? `${who(1 - s.turn)} took ${stones(took)} on the next turn.` : null });
      },
      board: lookedBack,
    },
    steps(s, at, settings) {
      const list = M.trace(s, at).steps;
      return list.map((x) => ({
        s: { b: x.b, turn: s.turn, over: false, again: false }, step: x,
        ms: x.kind === "drop" ? settings.pace : Math.max(700, settings.pace * 1.6),
      }));
    },
  });
  function cap(t) { return t[0].toUpperCase() + t.slice(1); }
  duel.render();
  window.__mancala = duel;
})();
