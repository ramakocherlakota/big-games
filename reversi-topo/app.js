/* Reversi on joined boards (an experiment): the board, which can be pushed around, and the words.
   Everything around it is ../shared/duel.js; the rules are in engine.js. */
(function () {
  "use strict";
  const T = window.ReversiTopo, C = window.ReversiTopoCoach;
  const discs = (n) => `${n} disc${n === 1 ? "" : "s"}`;
  const NAMES = ["empty", "solid disc", "ring"];
  let duel = null;
  let kind = null;           // the board being shown: { topology, size, loops }
  // How far the view has been moved across the unrolled board: the square at its top left.
  let left = 0, top = 0, wasFresh = false;
  let view = [], squares = [];        // what each place on the screen shows; and its button
  const row = (at) => Math.floor(at / kind.size) + 1, col = (at) => (at % kind.size) + 1;
  const place = (at) => `row ${row(at)}, column ${col(at)}`;

  const HELP = "This is Reversi on a board whose sides are joined. " +
    "Put a disc so that a line of the other player's discs is trapped between it and another of yours. Every disc you trap turns over and becomes yours. " +
    "A line can go across, down or diagonally, and it carries on over a joined side. " +
    "On a cylinder, the left and right sides are joined. On a torus, the top and bottom are joined as well. " +
    "On a Klein bottle they are all joined too, but the top and bottom are joined with a twist, so left and right change places. " +
    "The arrows beside the board push everything one square over. What goes off one side comes back on the other. Nothing in the game changes: it's only how you look at it. " +
    "The orange lines show where the board's sides meet. The row and column numbers stay with their squares. " +
    "On a Klein bottle, the column numbers along the top are for the rows above the orange line, and those along the bottom for the rows below it. " +
    "When you start a game, you choose what happens when a line goes all the way round. If it counts, filling the last square of a loop turns over all the other discs in it, if they are all the other player's. If it doesn't, you need another disc of yours in the line. " +
    "On a Klein bottle, going round from top to bottom takes two trips, through two columns. " +
    "If you can't make a move, you miss that turn. When neither player can move, whoever has more discs wins. " +
    "Tap a square marked with a dot to see what it would turn over, then tap the green button to play there. " +
    "A tip: on a torus or a Klein bottle no disc is safe until the board is full, so getting the last move of the game is worth a lot.";

  let space, frame, board, nums, arrows;
  function build(where, tap) {
    space = where;
    frame = document.createElement("div");
    frame.className = "wrapped";
    nums = Object.fromEntries(["rows", "cols", "below"].map((name) => {
      const strip = document.createElement("div");
      strip.className = name === "below" ? "nums cols below" : `nums ${name}`;
      strip.setAttribute("aria-hidden", "true");
      frame.append(strip);
      return [name, strip];
    }));
    board = document.createElement("div");
    board.className = "board";
    board.addEventListener("click", (e) => {
      const i = squares.indexOf(e.target.closest(".sq"));
      if (i >= 0) tap(view[i].at);
    });
    arrows = [["left", "◀", 1, 0], ["right", "▶", -1, 0], ["up", "▲", 0, 1], ["down", "▼", 0, -1]].map(([name, sign, dx, dy]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `push ${name}`;
      b.textContent = sign;
      b.setAttribute("aria-label", `Push the board ${name}`);
      b.dataset.hold = `Push the board ${name}`;
      b.addEventListener("click", () => { left += dx; top += dy; duel.render(); });
      return b;
    });
    frame.append(board, ...arrows);
    space.append(frame);
    new ResizeObserver(fit).observe(space);
  }
  // As big as there's room for, beside the arrows and the numbers.
  function fit() {
    if (!kind) return;
    const { tall, twist } = T.SHAPES[kind.topology], shown = duel ? duel.ui.settings.numbers : true;
    const w = space.clientWidth - 4, h = space.clientHeight - 4, side = Math.min(w, h);
    const arrow = Math.round(Math.min(64, Math.max(36, side * 0.07))), g = shown ? Math.round(Math.max(20, side * 0.05)) : 0;
    const b = Math.floor(Math.min(w - 2 * arrow - g, h - (tall ? 2 * arrow : 0) - g * (twist ? 2 : 1)));
    for (const [k, v] of [["--b", b], ["--g", g], ["--aw", arrow], ["--ah", tall ? arrow : 0], ["--b8", b * 8 / kind.size]]) frame.style.setProperty(k, v + "px");
    frame.style.setProperty("--n", kind.size);
  }
  function setBoard(s) {
    const fresh = s.b.filter((d) => d).length === 4;
    const other = !kind || ["topology", "size", "loops"].some((k) => kind[k] !== s[k]);
    if (other || (fresh && !wasFresh)) left = top = 0;       // a new game
    wasFresh = fresh;
    if (!other) return;
    kind = { topology: s.topology, size: s.size, loops: s.loops };
    squares = Array.from({ length: s.size * s.size }, () => {
      const b = document.createElement("button");
      b.type = "button";
      b.append(document.createElement("span"));
      return b;
    });
    board.replaceChildren(...squares);
    for (const strip of Object.values(nums)) strip.replaceChildren(...Array.from({ length: s.size }, () => document.createElement("span")));
    nums.below.hidden = !T.SHAPES[s.topology].twist;
    for (const b of arrows.slice(2)) b.hidden = !T.SHAPES[s.topology].tall;
  }
  // What holding a square shows and says.
  function describe(v, at, can) {
    const d = v.s.b[at], p = duel && duel.game && duel.game.players;
    const lines = [`Row ${row(at)}`, `Column ${col(at)}`];
    if (d) lines.push(!p ? NAMES[d] : p[1].kind !== "human" && d === 1 ? "Your disc" : `${p[d - 1].name}'s disc`);
    else if (can) lines.push("You can play here", `Turns over ${discs(T.flips(v.s, at).length)}`);
    else lines.push(v.moves.length ? "Empty. You can't play here" : "Empty");
    if (d && at === v.last) lines.push("The last move");
    return lines.join("\n");
  }
  function draw(v) {
    setBoard(v.s);
    fit();
    const n = kind.size, can = new Set(v.moves), turns = new Set(v.pick === null ? [] : T.flips(v.s, v.pick));
    const mark = new Set(v.step ? v.step.turned : []), seen = v.step ? v.step.at : v.pick;
    board.classList.toggle("nodots", !v.settings.dots);
    view = squares.map((_, i) => T.unrolled(kind, left + (i % n), top + Math.floor(i / n)));
    squares.forEach((b, i) => {
      const { at } = view[i], d = v.s.b[at], x = i % n, y = Math.floor(i / n);
      b.className = "sq" + (d ? ` p${d - 1}` : at === v.pick ? ` p${v.s.turn} pick` : can.has(at) ? " can" : "") +
        (turns.has(at) ? " turns" : "") + (mark.has(at) ? " turned" : "") + (at === v.last || (v.step && at === v.step.at) ? " last" : "") +
        (x && (left + x) % n === 0 ? " seam-x" : "") + (y && (top + y) % n === 0 ? " seam-y" : "");
      b.dataset.hold = describe(v, at, can.has(at));
      b.setAttribute("aria-label", `${place(at)}, ${NAMES[d]}${can.has(at) ? ", you can play here" : ""}`);
    });
    // The numbers go with the squares, and those of the square you're looking at stand out.
    const here = seen === null || seen === undefined ? null : view.findIndex((p) => p.at === seen);
    const label = (strip, first, by, of, on) => [...strip.children].forEach((e, k) => {
      e.textContent = of(view[first + k * by].at);
      e.classList.toggle("here", on(k) && of(seen) === of(view[first + k * by].at));
    });
    const last = (n - 1) * n, across = (k) => here !== null && k === here % n;
    label(nums.rows, 0, n, row, (k) => here !== null && k === Math.floor(here / n));
    label(nums.cols, 0, 1, col, across);
    label(nums.below, last, 1, col, across);
    for (const strip of Object.values(nums)) strip.style.display = v.settings.numbers ? "" : "none";
  }

  const loopWords = (k) => (k === 1 ? "a loop" : `${k} loops`);
  duel = window.__reversiTopo = window.Duel.create({
    prefix: "reversitopo.v1.", title: "Reversi on Joined Boards", help: HELP, rules: T, build, draw, place,
    defaults: { dots: true, numbers: true, topology: "torus", size: 8, loops: true },
    levels: { easy: "Rose grabs whatever she can.", medium: "Rose thinks about her next move.", hard: "Rose plans well ahead." },
    choose: "Tap a dot",
    over: "The game is over.",
    first: (who, i) => (who(i) === "You" ? "Your discs are solid. Tap a dot." : `${who(0)} has the solid discs, ${who(1)} the rings. Tap a dot.`),
    // The square itself, or the only one you can play that touches it on the screen.
    nearest(s, at) {
      const list = T.moves(s), n = kind.size;
      if (list.includes(at)) return at;
      if (s.b[at]) return null;
      const i = view.findIndex((p) => p.at === at);
      const near = view.filter((p, k) => list.includes(p.at) && Math.max(Math.abs((k % n) - (i % n)), Math.abs(Math.floor(k / n) - Math.floor(i / n))) === 1);
      return near.length === 1 ? near[0].at : null;
    },
    no: (s, at, who) => (s.b[at] ? `That's ${who.theirs(s.b[at] - 1)} disc.` : "You can't play there: it wouldn't turn anything over."),
    look(s, at) {
      const n = T.flips(s, at).length, k = T.loops(s, at);
      return { text: `This turns over ${discs(n)}${k ? `, and closes ${loopWords(k)}` : ""}.`, button: `Play · turns ${n}` };
    },
    done(s, at, next, who) {
      const i = s.turn, k = T.loops(s, at);
      return `${who(i)} turned over ${discs(T.flips(s, at).length)}${k ? ` and closed ${loopWords(k)}` : ""}.` +
        (next.passed !== null ? ` | ${who(next.passed)} can't move, so ${who(i) === "You" ? "you go" : `${who(i)} goes`} again.` : "");
    },
    learn: (s, at, who, looked) => C.explain(s, at, { them: who(1 - s.turn), looked }),
    judge: (s, at, who, best) => C.judge(s, at, { them: who(1 - s.turn), best }),
    // First the new disc, then the ones it turns.
    steps(s, at) {
      const b = s.b.slice();
      b[at] = s.turn + 1;
      return [
        { s: Object.assign({}, s, { b }), step: { at, turned: [] }, ms: 600 },
        { s: Object.assign({}, T.play(s, at), { turn: s.turn }), step: { at, turned: T.flips(s, at) }, ms: 900 },
      ];
    },
  });
  duel.render();       // again, now that the players' names are known
})();
