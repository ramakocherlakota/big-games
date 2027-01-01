/* Goats and Tigers: the board and the words. Turns, the computer, panels and speech are in
   ../shared/duel.js; the rules are in engine.js. */
(function () {
  "use strict";
  const T = window.Tigers;
  const points = [];
  const place = (at) => `row ${Math.floor(at / 5) + 1}, column ${(at % 5) + 1}`;
  const goatsTurn = (s) => s.turn === s.goats;
  const putting = (s) => goatsTurn(s) && s.hand > 0;
  const count = (n, one) => `${n === 1 ? "one" : n} ${one}${n === 1 ? "" : "s"}`;
  const mine = (s) => (goatsTurn(s) ? 1 : 2);
  const NAMES = ["empty", "goat", "tiger"];

  const HELP = "One player has 20 goats, the other has 4 tigers. The board has 5 rows of 5 points, joined by lines. " +
    "The tigers start in the corners, and the goats go first. " +
    "The goats are put on the board one at a time, on any empty point. When all 20 are down, a goat moves one step along a line. " +
    "A tiger moves one step along a line on every turn. " +
    "Or it jumps over a goat beside it, in a straight line, to an empty point just behind the goat. That takes the goat off the board. A tiger takes one goat at a time, and never has to. " +
    "The tigers win when they have taken 5 goats. The goats win when no tiger can move. " +
    "Goats are rings with a G. Tigers are solid squares with a T. " +
    "To put a goat down, tap a point. To move, tap a goat or tiger of yours, then tap one of the dots. You see what the move does. Tap the green button to play it, or tap the same point again to clear it. " +
    "The rows are numbered down the side, from the top, and the columns along the top, from the left. " +
    "Hold your finger on any point to hear its row and column, what is there, and what you can do there. " +
    "Or tap the Move buttons to go through every move you can make. " +
    "A goat with an exclamation mark could be taken by a tiger next. " +
    "If the same position comes up three times, or 100 moves go by with no goat put down or taken, it's a tie. " +
    "Tap Hint for a good move and the reason for it. Then tap Why?, beside the hint, to learn more: the idea behind it, and how it compares with another move. " +
    "When you're looking at a move of your own choice, the Hint button changes to Good? Tap it to hear whether it's a good move, and why. Tap the words above the board to hear them again. After a game against the computer, tap Where did I go wrong? to see the moves that cost you the most, and what would have been better. To play with no help, as on a real board, tap Menu, then No help, like a real board. To take a move back, or to see pictures of the animals, tap Menu. " +
    "To play with a friend on their own phone, tablet or computer, tap Menu, then Play with a friend. " +
    "Tips for the goats: fill the edges first, and keep your goats close together, so there's never an empty point behind one. " +
    "A tip for the tigers: stay near the middle, and don't let the goats shut you in.";

  /* ---------- The board ---------- */
  let board, edges, duel = null, held = null, heldIn = null, looking = null, warn = true, bare = false;
  // The piece you've tapped belongs to one position only.
  const holding = (s) => (heldIn === s ? held : null);
  function hold(s, at) { held = at; heldIn = s; }

  function emptyBoard() {
    const e = document.createElement("div");
    e.className = "board";
    const at = (k) => 5 + 10 * k;
    let d = "";
    for (let k = 0; k < 5; k++) d += `M5 ${at(k)}H45M${at(k)} 5V45`;
    d += "M5 5L45 45M45 5L5 45M25 5L45 25L25 45L5 25Z";
    e.innerHTML = `<svg class="lines" viewBox="0 0 50 50" aria-hidden="true"><path d="${d}"/></svg>`;
    return e;
  }
  const letter = (d, pictures) => (!d ? "" : pictures ? (d === 1 ? "🐐" : "🐯") : d === 1 ? "G" : "T");
  function build(space, tap) {
    board = emptyBoard();
    for (let k = 0; k < 25; k++) {
      const b = document.createElement("button");
      b.type = "button";
      b.append(document.createElement("span"));
      b.addEventListener("click", () => tap(k));
      points.push(b);
      board.append(b);
    }
    edges = window.Duel.numbered(space, board, 5);
  }
  // What holding a point shows and says.
  function describe(v, at, danger, shut) {
    const s = v.s, d = s.b[at], from = holding(s), mover = NAMES[mine(s)];
    const lines = [`Row ${Math.floor(at / 5) + 1}`, `Column ${(at % 5) + 1}`];
    if (d) {
      const i = d === 1 ? s.goats : 1 - s.goats, p = duel && duel.game && duel.game.players;
      lines.push(!p ? NAMES[d] : p[1].kind !== "human" && i === 0 ? `Your ${NAMES[d]}` : `${p[i].name}'s ${NAMES[d]}`);
      if (shut.has(at)) lines.push("Trapped");
      if (danger.has(at)) lines.push(v.pick === null ? "In danger" : "In danger after this move");
      const ways = v.moves.filter((m) => T.from(m) === at);
      if (!bare && ways.length) lines.push(`Can go to ${count(ways.length, "place")}`);
      if (!bare && ways.some((m) => T.over(m) !== null)) lines.push("Can take a goat");
    } else if (bare || !v.moves.length) lines.push("Empty");
    else if (putting(s)) {
      lines.push("You can put a goat here");
      if (warn && T.inDanger(T.play(s, T.PUT + at).b).includes(at)) lines.push("A tiger could take it");
    } else {
      const ways = v.moves.filter((m) => T.to(m) === at && (from === null || T.from(m) === from));
      if (from !== null) lines.push(ways.length ? `The ${mover} you chose can go here` : `Empty. The ${mover} you chose can't go here`);
      else lines.push(ways.length ? `${ways.length === 1 ? "One" : ways.length} of your ${mover}s can go here` : `Empty. None of your ${mover}s can go here`);
      if (ways.some((m) => T.over(m) !== null)) lines.push("It would take a goat");
    }
    if (v.last !== null && T.to(v.last) === at && d) lines.push("The last move");
    return lines.join("\n");
  }
  function draw(v) {
    const s = v.s, pick = v.pick, from = holding(s), step = v.step, pictures = v.settings.pictures;
    looking = pick;
    warn = v.settings.warn;
    bare = v.settings.real;
    board.classList.toggle("pictures", !!pictures);
    // The numbers of the point you're looking at stand out, and those of the piece that goes there.
    edges.show(v.settings.numbers);
    if (step) edges.mark(step.at, step.from); else if (pick !== null) edges.mark(T.to(pick), T.from(pick)); else edges.mark(null, from);
    const can = new Set(), takes = pick === null ? null : T.over(pick);
    if (!bare && v.moves.length && (putting(s) || from !== null)) for (const m of v.moves) if (putting(s) || T.from(m) === from) can.add(T.to(m));
    // Goats in danger, now or after the move being looked at.
    const danger = new Set(warn && !step && !s.over ? T.inDanger(pick === null ? s.b : T.play(s, pick).b) : []);
    const shut = new Set(bare ? [] : T.trapped(s.b));
    for (let at = 0; at < 25; at++) {
      const b = points[at], here = s.b[at];
      const goes = pick !== null && T.to(pick) === at, leaves = pick !== null && T.from(pick) === at;
      const d = goes ? mine(s) : here;
      const cls = ["pt"];
      if (d) cls.push(NAMES[d]);
      if (goes) cls.push("pick"); else if (can.has(at)) cls.push("can");
      if (leaves || (pick === null && from === at)) cls.push("held");
      if (at === takes || (step && step.takes === at)) cls.push("taken");
      else if (danger.has(at)) cls.push("danger");
      if (pick === null && !step && shut.has(at)) cls.push("shut");
      if (step ? step.at === at : v.last !== null && T.to(v.last) === at && pick === null && from !== at) cls.push("last");
      if (step ? step.from === at : v.last !== null && T.from(v.last) === at && pick === null && !here) cls.push("left");
      b.className = cls.join(" ");
      b.firstChild.textContent = letter(d, pictures);
      b.setAttribute("aria-label", `${place(at)}, ${NAMES[here]}${here === 2 && shut.has(at) ? ", trapped" : ""}${danger.has(at) && here ? ", in danger" : ""}${can.has(at) ? ", you can go here" : ""}`);
      b.dataset.hold = describe(v, at, danger, shut);
    }
  }

  // The board before a move of yours, with where it went and where the better one goes, and the pieces they move.
  function lookedBack(space, s, m, best, settings) {
    const old = emptyBoard();
    old.classList.toggle("pictures", !!settings.pictures);
    for (let at = 0; at < 25; at++) {
      const e = document.createElement("div"), here = s.b[at], went = T.to(m) === at, better = T.to(best) === at, says = [];
      const cls = ["pt"];
      if (here) cls.push(NAMES[here]);
      if (went) { cls.push("wrong"); says.push("You went here"); }
      if (better) { cls.push("right"); says.push("The better move goes here"); }
      if (T.from(m) === at) { cls.push("wrong-from"); says.push("You moved this one"); }
      if (T.from(best) === at) { cls.push("right-from"); says.push("The better move is with this one"); }
      e.className = cls.join(" ");
      e.append(document.createElement("span"));
      e.firstChild.textContent = went && better ? "✗✓" : went ? "✗" : better ? "✓" : letter(here, settings.pictures);
      e.setAttribute("role", "img");
      e.setAttribute("aria-label", [place(at), NAMES[here], ...says].join(", "));
      e.dataset.hold = [`Row ${Math.floor(at / 5) + 1}`, `Column ${(at % 5) + 1}`, here ? NAMES[here][0].toUpperCase() + NAMES[here].slice(1) : "", ...says].filter(Boolean).join("\n");
      old.append(e);
    }
    const nums = window.Duel.numbered(space, old, 5);
    nums.show(settings.numbers);
    nums.mark(T.to(best), T.to(m));
  }

  // Which move a tap means: null if none yet (it may have chosen a piece to move).
  function nearest(s, at) {
    const list = T.moves(s);
    note = "";
    if (putting(s)) return s.b[at] ? null : T.PUT + at;
    if (looking !== null && T.to(looking) === at && list.includes(looking)) return looking;
    if (s.b[at] === mine(s)) {
      const n = list.filter((m) => T.from(m) === at).length;
      if (!n) { hold(s, null); note = `That ${NAMES[mine(s)]} can't move.`; }
      else if (holding(s) === at && looking === null) { hold(s, null); note = `Put back. Tap a ${NAMES[mine(s)]}.`; }
      else { hold(s, at); note = bare ? `Tap where this ${NAMES[mine(s)]} should go.` : `This ${NAMES[mine(s)]} can go to ${count(n, "place")}. Tap ${n === 1 ? "the dot" : "a dot"}.`; }
      return null;
    }
    if (s.b[at]) return null;
    const from = holding(s), ways = list.filter((m) => T.to(m) === at && (from === null || T.from(m) === from));
    if (ways.length === 1) { hold(s, T.from(ways[0])); return ways[0]; }
    note = from !== null ? `It can't go there. Tap ${bare ? "another point" : "a dot"}, or another ${NAMES[mine(s)]}.`
      : ways.length ? `${ways.length} of your ${NAMES[mine(s)]}s can go there. Tap the one you want.` : `None of your ${NAMES[mine(s)]}s can go there.`;
    return null;
  }
  let note = "";

  /* ---------- The words ---------- */
  const animals = (s, i) => (i === s.goats ? "goats" : "tigers");
  const has = (who, i) => `${who(i)} ${who.verb(i, "have", "has")}`;
  // Goats this move would leave for a tiger to take.
  function risk(s, m) {
    if (!goatsTurn(s) || !warn) return "";
    const n = T.inDanger(T.play(s, m).b).length;
    return n ? ` Careful: a tiger could take ${n === 1 ? "a goat" : `one of ${n} goats`} next.` : " No goat is in danger.";
  }

  duel = window.Duel.create({
    prefix: "tigers.v1.", title: "Goats and Tigers", help: HELP, rules: T, build, draw, nearest,
    defaults: { side: "turns", pictures: false, warn: true, numbers: true },
    options: (settings) => ({ side: settings.side }),
    about: (x) => (x.side === "goats" ? "Whoever started the table has the goats." : x.side === "tigers" ? "Whoever started the table has the tigers." : "You take turns having the goats."),
    levels: { easy: "Rose makes mistakes.", medium: "Rose thinks a little ahead.", hard: "Rose plans well ahead." },
    choose: (s) => (putting(s) ? `Tap a dot · ${s.hand} left` : holding(s) !== null ? "Tap a dot" : `Tap a ${NAMES[mine(s)]}`),
    cleared: (s) => (putting(s) ? "Tap a dot." : holding(s) !== null ? `Tap a dot, or another ${NAMES[mine(s)]}.` : `Tap a ${NAMES[mine(s)]}.`),
    bare: {
      note: "No help means no hints, no dots, no Move buttons, and nothing about goats in danger or trapped tigers. The score at the top still counts them.",
      settings: { warn: false },
      choose: (s) => (putting(s) ? `Tap a point · ${s.hand} left` : holding(s) !== null ? "Tap a point" : `Tap a ${NAMES[mine(s)]}`),
      cleared: (s) => (putting(s) ? "Tap a point." : holding(s) !== null ? `Tap a point, or another ${NAMES[mine(s)]}.` : `Tap a ${NAMES[mine(s)]}.`),
      look: (s, m) => (T.over(m) !== null ? { text: "Jump over the goat and take it.", button: "Take the goat" }
        : T.from(m) === null ? { text: "Put a goat here.", button: "Put it here" } : { text: `Move this ${NAMES[mine(s)]} here.`, button: "Move here" }),
    },
    over: "The game is over.",
    sides: (s, who) => `${has(who, s.goats)} the goats, and ${has(who, 1 - s.goats).replace("You", "you")} the tigers.`,
    first: () => "Tap a point to put a goat there.",
    list: (s) => T.moves(s).filter((m) => holding(s) === null || T.from(m) === holding(s)),
    points: (s, i) => (i === s.goats ? `${T.trapped(s.b).length}/4` : `${s.taken}/5`),
    scoreText: (s, who) => `${has(who, s.goats)} the goats: ${T.trapped(s.b).length} of 4 tigers trapped. ${has(who, 1 - s.goats)} the tigers: ${s.taken} of 5 goats taken.` +
      (s.hand && !s.over ? ` ${count(s.hand, "goat")} still to put down.`.replace(" one", " One") : ""),
    place: (m) => (T.from(m) === null ? place(T.to(m)) : `${place(T.from(m))}, to ${place(T.to(m))}`),
    no(s, at, who) {
      if (note) return note;
      return s.b[at] === mine(s) ? `There's a ${NAMES[s.b[at]]} there already.` : `That's ${who.theirs(1 - s.turn)} ${NAMES[s.b[at]]}.`;
    },
    look(s, m) {
      const n = T.play(s, m), took = T.over(m) !== null;
      if (n.why === "taken") return { text: "This takes the fifth goat, and wins!", button: "Play · wins!" };
      if (n.why === "trapped") return { text: "This traps the last tiger, and wins!", button: "Play · wins!" };
      if (n.why === "again") return { text: "This position has come up twice before, so this makes it a tie.", button: "Play · a tie" };
      if (took) return { text: "This jumps over a goat and takes it.", button: "Play · takes a goat" };
      if (T.from(m) === null) return { text: `Put a goat here.${risk(s, m)}`, button: "Put it here" };
      const shut = T.trapped(n.b).length - T.trapped(s.b).length;
      return { text: `Move this ${NAMES[mine(s)]} here.${goatsTurn(s) && shut > 0 ? " It traps a tiger!" : ""}${risk(s, m)}`, button: "Move here" };
    },
    done(s, m, n, who) {
      const i = s.turn, took = T.over(m) !== null;
      let text = T.from(m) === null ? `${who(i)} put a goat on ${place(T.to(m))}.`
        : `${who(i)} moved a ${NAMES[mine(s)]} to ${place(T.to(m))}${took ? " and took a goat!" : "."}`;
      if (took && !n.over) text += ` | That's ${n.taken} of 5.`;
      const shut = T.trapped(n.b).length;
      if (!bare && goatsTurn(s) && shut > T.trapped(s.b).length && !n.over) text += ` | ${shut === 1 ? "One tiger is" : `${shut} tigers are`} trapped.`;
      if (T.from(m) === null && !n.hand) text += " | All the goats are down. Now they move along the lines.";
      const n2 = !n.over && warn && goatsTurn(n) ? T.inDanger(n.b).length : 0;
      if (n2) text += ` | ${n2 === 1 ? "One goat is" : `${n2} goats are`} in danger.`;
      return text;
    },
    // Hint: the reason in a sentence, and the lesson behind it (coach.js) for the Why? button beside it.
    learn: (s, m, who, looked) => window.TigersCoach.explain(s, m, { looked }),
    // While you're looking at a move of your own, Hint says whether it's a good one.
    judge: (s, m, who, best) => window.TigersCoach.judge(s, m, { best }),
    // Where did I go wrong? The explanation there leaves out the numbers.
    review: {
      gap: (s, m, ms) => (T.moves(s).length > 1 ? window.TigersCoach.weigh(s, m, null, ms).gap : 0),
      judge(s, m, who, later) {
        const x = window.TigersCoach.judge(s, m, { best: null, ms: 900 });
        // What came of it: a goat left in danger, and taken.
        const took = ["danger", "fifth"].includes(x.id) && later.length && T.over(later[0].m) !== null;
        return window.Judge.inHindsight(x, { small: ["room", "trap", "threat", "shut"], over: 500,
          next: took ? `${who(1 - s.turn)} took ${x.id === "fifth" ? "the fifth goat, and won" : "a goat right away"}.` : null });
      },
      board: lookedBack,
    },
    result(s) {
      return { taken: "The tigers took five goats.", trapped: "All four tigers are trapped.", stuck: "The goats can't move.",
        again: "The same position came up three times.", long: "100 moves went by with no goat taken." }[s.why];
    },
    // The piece goes across, and then a goat it jumped comes off.
    steps(s, m) {
      const b = s.b.slice(), from = T.from(m), at = T.to(m), takes = T.over(m);
      if (from !== null) b[from] = 0;
      b[at] = mine(s);
      const still = Object.assign({}, s, { b });
      return [{ s: still, step: { at, from, takes: null }, ms: 700 }].concat(takes === null ? [] : [{ s: still, step: { at, from, takes }, ms: 1100 }]);
    },
  });
  duel.render();       // again, now that the players' names are known
  window.__tigers = duel;
})();
