/* Reversi: the board and the words. Turns, the computer, panels and speech are in
   ../shared/duel.js; the rules are in engine.js. */
(function () {
  "use strict";
  const R = window.Reversi;
  const squares = [];
  const place = (at) => `row ${(at >> 3) + 1}, column ${(at % 8) + 1}`;
  const discs = (n) => `${n} disc${n === 1 ? "" : "s"}`;
  const corner = (at) => [0, 7, 56, 63].includes(at);
  const NAMES = ["empty", "solid disc", "ring"];

  const HELP = "The board has 8 rows of 8 squares. " +
    "Your discs are solid and the other player's are rings. If two people share the screen, the first has the solid discs. " +
    "Put a disc so that a line of the other player's discs is trapped between it and another of yours. The line can go across, down or diagonally. " +
    "Every disc you trap turns over and becomes yours. " +
    "A move has to turn over at least one disc. If you can't make one, you miss that turn. " +
    "When neither player can move, whoever has more discs wins. " +
    "Tap a square marked with a dot to see what it would turn over. Tap the green button to play there, or tap the square again to clear it. " +
    "You don't have to hit the square exactly: a tap beside it works too, when only one is close. " +
    "The rows are numbered down the side, from the top, and the columns along the top, from the left. " +
    "Hold your finger on any square to hear its row and column, whose disc is there, or how many discs you would turn over by playing there. " +
    "Or tap the Move buttons to go through every place you can play. " +
    "Tap Hint for a good move and the reason for it. Then tap Why?, beside the hint, to learn more: the idea behind it, and how it compares with another move. " +
    "When you've tapped a square of your own, the Hint button changes to Good? Tap it to hear whether that square is a good move, and why. Tap the words above the board to hear them again. " +
    "After a game against the computer, tap Where did I go wrong? to see the moves that cost you the most, and what would have been better. " +
    "To take a move back, tap Menu. " +
    "To play with a friend on their own phone, tablet or computer, tap Menu, then Play with a friend. " +
    "A tip: corners are the best squares, because a disc there can never be turned over. Be careful with the squares next to an empty corner.";

  let board, edges, duel = null;
  function build(space, tap) {
    board = document.createElement("div");
    board.className = "board";
    for (let at = 0; at < 64; at++) {
      const b = document.createElement("button");
      b.type = "button";
      b.append(document.createElement("span"));
      b.addEventListener("click", () => tap(at));
      squares.push(b);
      board.append(b);
    }
    edges = window.Duel.numbered(space, board, 8);
  }
  // What holding a square shows and says.
  function describe(v, at, can) {
    const d = v.s.b[at], p = duel && duel.game && duel.game.players;
    const lines = [`Row ${(at >> 3) + 1}`, `Column ${(at % 8) + 1}`];
    if (d) lines.push(!p ? NAMES[d] : p[1].kind !== "human" && d === 1 ? "Your disc" : `${p[d - 1].name}'s disc`);
    else if (can) lines.push("You can play here", `Turns over ${discs(R.flips(v.s.b, v.s.turn, at).length)}`);
    else lines.push(v.moves.length ? "Empty. You can't play here" : "Empty");
    if (corner(at)) lines.push("A corner");
    if (d && at === v.last) lines.push("The last move");
    return lines.join("\n");
  }
  function draw(v) {
    // The numbers of the square you're looking at, or of the move being shown, stand out.
    edges.show(v.settings.numbers);
    edges.mark(v.step ? v.step.at : v.pick);
    const can = new Set(v.moves), turns = new Set(v.pick === null ? [] : R.flips(v.s.b, v.s.turn, v.pick));
    const mark = v.step ? new Set(v.step.turned) : new Set();
    board.classList.toggle("nodots", !v.settings.dots);
    for (let at = 0; at < 64; at++) {
      const d = v.s.b[at], b = squares[at];
      b.className = "sq" + (d ? ` p${d - 1}` : at === v.pick ? ` p${v.s.turn} pick` : can.has(at) ? " can" : "") +
        (turns.has(at) ? " turns" : "") + (mark.has(at) ? " turned" : "") + (at === v.last || (v.step && at === v.step.at) ? " last" : "");
      b.dataset.hold = describe(v, at, can.has(at));
      b.setAttribute("aria-label", `${place(at)}, ${NAMES[d]}${can.has(at) ? ", you can play here" : ""}`);
    }
  }

  // The board before a move of yours, with that move and the better one marked.
  function lookedBack(space, s, at, best, settings) {
    const old = document.createElement("div");
    old.className = "board";
    for (let k = 0; k < 64; k++) {
      const e = document.createElement("div"), d = s.b[k], what = k === at ? "You played here" : k === best ? "The better move" : d === 1 ? "Your disc" : d ? "The computer's disc" : "Empty";
      e.className = "sq" + (d ? ` p${d - 1}` : k === at ? " wrong" : k === best ? " right" : "");
      e.append(document.createElement("span"));
      if (k === at || k === best) e.firstChild.remove();
      e.setAttribute("role", "img");
      e.setAttribute("aria-label", `${place(k)}, ${what}`);
      e.dataset.hold = `Row ${(k >> 3) + 1}\nColumn ${(k % 8) + 1}\n${what}`;
      old.append(e);
    }
    const nums = window.Duel.numbered(space, old, 8);
    nums.show(settings.numbers);
    nums.mark(best, at);
  }

  duel = window.__reversi = window.Duel.create({
    prefix: "reversi.v1.", title: "Reversi", help: HELP, rules: R, build, draw, place,
    defaults: { dots: true, numbers: true },
    levels: { easy: "Rose grabs whatever she can.", medium: "Rose thinks about her next move.", hard: "Rose plans well ahead." },
    choose: "Tap a dot",
    over: "The game is over.",
    first: (who, i) => (who(i) === "You" ? "Your discs are solid. Tap a dot." : `${who(0)} has the solid discs, ${who(1)} the rings. Tap a dot.`),
    // The square itself, or the only one you can play that touches it.
    nearest(s, at) {
      const list = R.moves(s);
      if (list.includes(at)) return at;
      if (s.b[at]) return null;
      const near = list.filter((m) => Math.max(Math.abs((m % 8) - (at % 8)), Math.abs((m >> 3) - (at >> 3))) === 1);
      return near.length === 1 ? near[0] : null;
    },
    no(s, at, who) {
      const d = s.b[at];
      if (d) return `That's ${who.theirs(d - 1)} disc.`;
      return "You can't play there: it wouldn't turn anything over.";
    },
    look(s, at) {
      const n = R.flips(s.b, s.turn, at).length;
      return { text: `This turns over ${discs(n)}.${corner(at) ? " It's a corner!" : ""}`, button: `Play · turns ${n}` };
    },
    done(s, at, next, who) {
      const n = R.flips(s.b, s.turn, at).length, i = s.turn;
      return `${who(i)} turned over ${discs(n)}${corner(at) ? " and took a corner" : ""}.` +
        (next.passed !== null ? ` | ${who(next.passed)} can't move, so ${who(i) === "You" ? "you go" : `${who(i)} goes`} again.` : "");
    },
    // Hint: the reason in a sentence, and the lesson behind it (coach.js) for the Why? button beside it.
    learn: (s, at, who, looked) => window.ReversiCoach.explain(s, at, { them: who(1 - s.turn), looked }),
    // While you're looking at a square of your own, Hint says whether it's a good move.
    judge: (s, at, who, best) => window.ReversiCoach.judge(s, at, { them: who(1 - s.turn), best }),
    // Where did I go wrong? The explanation there leaves out the numbers.
    review: {
      gap: (s, at) => (R.moves(s).length > 1 ? window.ReversiCoach.weigh(s, at, null, 250).gap : 0),
      judge(s, at, who, later) {
        const x = window.ReversiCoach.judge(s, at, { them: who(1 - s.turn), best: null, ms: 900 });
        x.parts = x.parts.filter((p) => p.title !== "What this move does");
        // Losing by a few more discs isn't where it went wrong.
        if (x.same && x.verdict === "weak") x.verdict = "fair";
        // These are small things. If the move cost far more than that, say so.
        if (["moves", "open"].includes(x.id) && x.gap > 100) x.parts[0].text += " But that isn't all: the computer also found trouble a few moves later.";
        // What came of it: the corner it was about, taken in the other side's next two moves.
        const theirs = later.filter((k) => k.turn !== s.turn).slice(0, 2), took = theirs.findIndex((k) => corner(k.m) && x.short.includes(place(k.m)));
        if (took >= 0 && x.id !== "miss") x.parts.splice(1, 0, { title: "What happened next", text: `${who(1 - s.turn)} took the corner at ${place(theirs[took].m)}, ${took ? "two moves later" : "right away"}.` });
        return x;
      },
      board: lookedBack,
    },
    // First the new disc, then the ones it turns.
    steps(s, at) {
      const turned = R.flips(s.b, s.turn, at), b = s.b.slice();
      b[at] = s.turn + 1;
      const next = R.play(s, at);
      return [
        { s: Object.assign({}, s, { b }), step: { at, turned: [] }, ms: 600 },
        { s: Object.assign({}, next, { turn: s.turn }), step: { at, turned }, ms: 900 },
      ];
    },
  });
  duel.render();       // again, now that the players' names are known
})();
