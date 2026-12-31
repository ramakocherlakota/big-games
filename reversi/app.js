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
    "Tap a square marked with a dot to see what it would turn over. Tap it again, or tap the green button, to play there. " +
    "You don't have to hit the square exactly: a tap beside it works too, when only one is close. " +
    "Or tap the Move buttons to go through every place you can play. " +
    "Tap Hint for a good move and the reason for it. Then tap Why? to learn more: the idea behind it, and how it compares with another move. " +
    "If you look at a move of your own before you tap Hint, it's compared with that one. Tap the words above the board to hear them again. " +
    "To take a move back, tap Menu. " +
    "To play with a friend on their own phone, tablet or computer, tap Menu, then Play with a friend. " +
    "A tip: corners are the best squares, because a disc there can never be turned over. Be careful with the squares next to an empty corner.";

  let board;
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
    space.append(board);
    const fit = () => board.style.setProperty("--b", Math.floor(Math.min(space.clientWidth, space.clientHeight) - 6) + "px");
    new ResizeObserver(fit).observe(space);
    fit();
  }
  function draw(v) {
    const can = new Set(v.moves), turns = new Set(v.pick === null ? [] : R.flips(v.s.b, v.s.turn, v.pick));
    const mark = v.step ? new Set(v.step.turned) : new Set();
    board.classList.toggle("nodots", !v.settings.dots);
    for (let at = 0; at < 64; at++) {
      const d = v.s.b[at], b = squares[at];
      b.className = "sq" + (d ? ` p${d - 1}` : at === v.pick ? ` p${v.s.turn} pick` : can.has(at) ? " can" : "") +
        (turns.has(at) ? " turns" : "") + (mark.has(at) ? " turned" : "") + (at === v.last || (v.step && at === v.step.at) ? " last" : "");
      b.setAttribute("aria-label", `${place(at)}, ${NAMES[d]}${can.has(at) ? ", you can play here" : ""}`);
    }
  }

  window.__reversi = window.Duel.create({
    prefix: "reversi.v1.", title: "Reversi", help: HELP, rules: R, build, draw, place,
    defaults: { dots: true },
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
    // Hint: the reason in a sentence, and the lesson behind it (coach.js) for the Why? button.
    learn: (s, at, who, looked) => window.ReversiCoach.explain(s, at, { them: who(1 - s.turn), looked }),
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
})();
