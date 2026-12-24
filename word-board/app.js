/* Word Board: the screen. The rules and the computer player are in engine.js. A game with
   a friend on another device runs on the server (../shared/friends.js, server/poker); G is
   then only what you may see of it (view.js), with you as player 0.

   The problem this screen solves: a 15 x 15 board is too small to read, and once it's
   zoomed in it's easy to get lost. So:
   - A play is always in one line, so you tap one square and then just tap your
     letters; each goes on the next free square and the board follows by itself.
   - Your letters, and the word you're making or looking at, are outside the zoomed
     part: always in the same place, always the same size.
   - "Word" steps through the words on the board, so finding things needs no searching.
   - The view always stops on whole squares, in a few fixed sizes. */
(function () {
  "use strict";
  const W = window.WordBoard;
  const N = W.N;
  const $ = (id) => document.getElementById(id);
  const ui = window.CardUI.create({ prefix: "board.v1.", defaults: { opponent: "computer", level: "easy" } });
  const { settings, load, save, speak, stopSpeech, openPanel, closePanels } = ui;
  const dict = W.buildDictionary(window.BOARD_WORDS);

  const COMPUTER = "Rose";
  const SIZES = [9, 7, 6, 5, 4];          // squares across the shorter side, up close
  const names = load("names", ["", ""]);
  const zooms = load("zooms", {});        // each player's favorite size

  let G = load("game", null);
  let trying = [];            // letters on the board but not played: { at, l, blank, slot }
  let cursor = null;          // the square the next letter goes on
  let across = true;
  let held = null;            // a letter tapped before any square was chosen
  let looking = null;         // the word being looked at: { word, cells, across, note }
  let message = "";           // shown when there's no word to show
  let hinted = null;          // the play the Hint has pointed at
  let ready = true;           // two people: false while the screen is being handed over
  let timer = null, sayTimer = null;
  let sending = false;        // with a friend: a move sent, waiting for the server
  let asked = false;          // with a friend: you've asked for another game
  let queue = [], queueTimer = null, nextShow = 0;    // moves still to be shown, one at a time

  const friends = window.Friends.create({
    ui, game: "wordboard", title: "Word Board",
    note: "There's no hurry: moves have no time limit, and the game is kept for two weeks. Close it whenever you like, and it's here when you come back.",
    onSwitch() { clearTimeout(timer); sending = asked = false; queue = []; takeOffBoard(); G = null; save("game-online", null); friendsMenu(); },
    onFrames, onChange() { if (G) render(); },
    onNotice(text) { if (text && G) { looking = null; tell(text); } },
    onError(text) { sending = asked = false; if (G) { looking = null; tell(text); render(); } },
  });

  const me = () => G.players[G.turn];
  // Whose letters are shown: yours, unless two people are sharing the screen.
  const seat = () => (G.players[G.turn].kind === "human" ? G.turn : 0);
  const myTurn = () => !G.over && ready && !sending && me().kind === "human";
  const twoPeople = () => G.players.every((p) => p.kind === "human");
  const points = (n) => `${n} point${Math.abs(n) === 1 ? "" : "s"}`;
  const up = (w) => w.toUpperCase();
  const lname = (l) => (l === "?" ? "blank" : up(l));
  const persist = () => save(friends.online ? "game-online" : "game", G);

  // Say something and show it. auto: skip the voice if moves are read only on request.
  function tell(text, o) {
    message = text.replace(/\s*\|\s*/g, " ");
    if (!(o && o.auto && !settings.autoSpeak)) speak((o && o.say) || text);
    renderLine();
  }
  const sayTap = (text) => { if (settings.speakCards) speak(text); };

  /* ---------- The window onto the board ----------
     view.x and view.y are the square at the top left; cell is the size of a square. */
  const view = { x: 4, y: 4, size: 7, whole: false, cell: 50, cols: 7, rows: 7 };
  const world = $("world"), viewEl = $("view"), space = $("space");
  const squares = [];
  for (let at = 0; at < N * N; at++) {
    const d = document.createElement("div");
    squares.push(d);
    world.appendChild(d);
  }
  const mark = document.createElement("div");
  mark.className = "mark";
  mark.hidden = true;
  world.appendChild(mark);

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const wholeCell = () => Math.floor(Math.min(space.clientWidth, space.clientHeight) / N);
  const cellFor = (size) => Math.floor(Math.min(space.clientWidth, space.clientHeight) / size);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  function measure() {
    const w = space.clientWidth, h = space.clientHeight;
    view.cell = Math.max(8, view.whole ? wholeCell() : cellFor(view.size));
    view.cols = Math.min(N, Math.max(1, Math.floor(w / view.cell)));
    view.rows = Math.min(N, Math.max(1, Math.floor(h / view.cell)));
  }
  const keepInside = () => {
    view.x = clamp(view.x, 0, N - view.cols);
    view.y = clamp(view.y, 0, N - view.rows);
  };
  const transform = (x, y, c, scale) => `translate(${-x * c}px, ${-y * c}px) scale(${scale})`;

  let drawn = null;           // what's on screen: { x, y, cell, w, h, near }
  let zooming = null;         // the zoom under way: { frame, end() }
  // near: 1 up close (bonus squares have words), 0 on the whole board (small shapes).
  const target = () => ({ x: view.x, y: view.y, cell: view.cell, w: view.cols * view.cell, h: view.rows * view.cell, near: view.whole ? 0 : 1 });
  function draw(s, cell) {
    world.style.setProperty("--c", cell + "px");
    world.style.setProperty("--near", s.near);
    viewEl.style.width = s.w + "px";
    viewEl.style.height = s.h + "px";
    world.style.transform = transform(s.x, s.y, s.cell, s.cell / cell);
    drawn = s;
  }
  // Grow or shrink everything together: the squares, the window and the labels. The
  // squares are laid out at the larger size and scaled down, so letters stay sharp.
  function zoomAcross(from, to) {
    const ms = from.near !== to.near ? 800 : 450, big = Math.max(from.cell, to.cell), t0 = performance.now();
    const frame = (now) => {
      const t = clamp((now - t0) / ms, 0, 1);
      if (t >= 1) { zooming.end(); return; }
      const e = t * t * (3 - 2 * t);
      const cell = from.cell * Math.pow(to.cell / from.cell, e);       // an even pace to the eye
      const k = (cell - from.cell) / (to.cell - from.cell);            // so the glide is straight
      const mix = (a, b) => a + (b - a) * k;
      draw({ cell, x: mix(from.x * from.cell, to.x * to.cell) / cell, y: mix(from.y * from.cell, to.y * to.cell) / cell,
        w: mix(from.w, to.w), h: mix(from.h, to.h), near: from.near + (to.near - from.near) * e }, big);
      zooming.frame = requestAnimationFrame(frame);
    };
    zooming = { frame: 0, end() { cancelAnimationFrame(zooming.frame); zooming = null; draw(to, to.cell); } };
    draw(from, big);
    zooming.frame = requestAnimationFrame(frame);
  }
  // Put the view on screen, gliding from where it was so you can see which way it went.
  function place(o) {
    const glide = !(o && o.jump) && drawn && !calm.matches;
    if (zooming) { cancelAnimationFrame(zooming.frame); zooming = null; }
    for (const a of world.getAnimations()) a.cancel();
    const from = drawn, to = target();
    if (glide && from.cell !== to.cell) zoomAcross(from, to);
    else {
      draw(to, to.cell);
      if (glide && (from.x !== to.x || from.y !== to.y)) {
        world.animate([{ transform: transform(from.x, from.y, from.cell, 1) }, { transform: world.style.transform }], { duration: 320, easing: "ease-in-out" });
      }
    }
    drawMap();
    for (const b of document.querySelectorAll(".edge")) {
      const [dx, dy] = b.dataset.move.split(",").map(Number);
      b.disabled = dx < 0 ? view.x <= 0 : dx > 0 ? view.x >= N - view.cols : dy < 0 ? view.y <= 0 : view.y >= N - view.rows;
    }
    $("btn-whole").textContent = view.whole ? "Close up" : "Whole board";
    $("btn-out").disabled = view.whole;
    $("btn-in").disabled = !view.whole && view.size === SIZES[SIZES.length - 1];
  }

  // Middle of the view on some squares (their start, if they don't all fit).
  function centerOn(cells, o) {
    const span = (f, n) => {
      const lo = Math.min(...cells.map(f)), hi = Math.max(...cells.map(f));
      return hi - lo + 1 > n ? lo : Math.round((lo + hi + 1 - n) / 2);
    };
    view.x = span(W.col, view.cols);
    view.y = span(W.row, view.rows);
    keepInside();
    place(o);
  }
  // Move only as far as needed to see a square and one beyond it on each side.
  function follow(at) {
    const go = (p, v, n) => {
      const room = n >= 3 ? 1 : 0;
      return p - room < v ? p - room : p + room > v + n - 1 ? p + room - n + 1 : v;
    };
    view.x = go(W.col(at), view.x, view.cols);
    view.y = go(W.row(at), view.y, view.rows);
    keepInside();
    place();
  }
  const middle = () => Math.floor(view.y + view.rows / 2) * N + Math.floor(view.x + view.cols / 2);
  // What to keep in sight when the size changes.
  const focus = () => (looking ? looking.cells : cursor !== null ? [cursor] : trying.length ? trying.map((t) => t.at) : [middle()]);

  function zoomTo(whole, size, cells) {
    const keep = cells || focus();
    view.whole = whole;
    if (size) {
      view.size = size;
      zooms[seat()] = size;
      save("zooms", zooms);
    }
    measure();
    centerOn(keep);
  }
  function zoomStep(d) {
    const i = SIZES.indexOf(view.size);
    if (d > 0) {
      if (view.whole) zoomTo(false, SIZES[0]);
      else if (i < SIZES.length - 1) zoomTo(false, SIZES[i + 1]);
    } else if (!view.whole) {
      if (i > 0) zoomTo(false, SIZES[i - 1]);
      else zoomTo(true);
    }
  }
  function slide(dx, dy) {
    view.x += dx * Math.max(2, Math.floor(view.cols / 2));
    view.y += dy * Math.max(2, Math.floor(view.rows / 2));
    keepInside();
    place();
  }

  /* Fingers on the board: one drags it (it settles on whole squares), two pinch it
     (it settles on the nearest size), and a tap chooses a square. */
  const fingers = new Map();
  let drag = null, pinch = null;
  const spot = (e) => { const r = viewEl.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
  viewEl.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    if (zooming) zooming.end();
    viewEl.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, spot(e));
    if (fingers.size === 1) drag = Object.assign(spot(e), { x: view.x, y: view.y, moved: false });
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      const mx = (a.px + b.px) / 2, my = (a.py + b.py) / 2;
      pinch = { d: Math.max(20, Math.hypot(a.px - b.px, a.py - b.py)), cell: view.cell, bx: view.x + mx / view.cell, by: view.y + my / view.cell };
      drag = null;
    }
  });
  viewEl.addEventListener("pointermove", (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, spot(e));
    if (pinch && fingers.size >= 2) {
      const [a, b] = [...fingers.values()];
      const now = clamp(pinch.cell * Math.hypot(a.px - b.px, a.py - b.py) / pinch.d, wholeCell(), cellFor(SIZES[SIZES.length - 1]));
      pinch.now = now;
      const x = pinch.bx - (a.px + b.px) / 2 / now, y = pinch.by - (a.py + b.py) / 2 / now;
      world.style.transform = transform(x, y, now, now / pinch.cell);
      drawn = Object.assign({}, drawn, { x, y, cell: now });
    } else if (drag) {
      const p = fingers.get(e.pointerId);
      if (!drag.moved && Math.hypot(p.px - drag.px, p.py - drag.py) < 14) return;
      drag.moved = true;
      view.x = drag.x - (p.px - drag.px) / view.cell;
      view.y = drag.y - (p.py - drag.py) / view.cell;
      keepInside();
      place({ jump: true });
    }
  });
  function lift(e) {
    if (!fingers.has(e.pointerId)) return;
    fingers.delete(e.pointerId);
    if (pinch) {
      if (fingers.size) return;       // wait for both fingers
      const p = pinch;
      pinch = null;
      if (!p.now) return;
      const near = SIZES.map((s) => ({ s, c: cellFor(s) })).concat({ s: 0, c: wholeCell() })
        .sort((a, b) => Math.abs(Math.log(a.c / p.now)) - Math.abs(Math.log(b.c / p.now)))[0];
      zoomTo(!near.s, near.s || undefined, [clamp(Math.floor(p.by), 0, N - 1) * N + clamp(Math.floor(p.bx), 0, N - 1)]);
      return;
    }
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.moved) {
      view.x = Math.round(view.x);
      view.y = Math.round(view.y);
      place();
    } else if (e.type === "pointerup") {
      const c = Math.floor(view.x + d.px / view.cell), r = Math.floor(view.y + d.py / view.cell);
      if (c >= 0 && c < N && r >= 0 && r < N) tapSquare(r * N + c);
    }
  }
  viewEl.addEventListener("pointerup", lift);
  viewEl.addEventListener("pointercancel", lift);

  /* ---------- Trying letters on the board ---------- */
  const step = () => (across ? 1 : N);
  const taken = (at) => G.board[at] || trying.some((t) => t.at === at);
  // The first free square from here on, in the direction you're going (null at the edge).
  function freeFrom(at) {
    for (let k = at; k !== null; k = after(k)) if (!taken(k)) return k;
    return null;
  }
  const after = (at) => ((across ? W.col(at) : W.row(at)) === N - 1 ? null : at + step());
  const nextFree = (at) => { const k = after(at); return k === null ? null : freeFrom(k); };

  const guessDirection = (at) => W.guessDirection(G.board, at, across);

  function tapSquare(at) {
    if (view.whole) {
      // Small squares are hard to hit, so the first tap only goes closer.
      looking = null;
      if (G.board[at]) lookAt(at); else sayTap("Close up.");
      zoomTo(false, null, [at]);
      render();
      return;
    }
    if (G.board[at]) { lookAt(at); render(); return; }
    if (!myTurn()) return;
    looking = null;
    message = "";
    const mine = trying.find((t) => t.at === at);
    if (mine) {
      trying = trying.filter((t) => t !== mine);
      cursor = at;
      sayTap(`Took back the ${lname(mine.blank ? "?" : mine.l)}.`);
    } else if (held !== null) {
      const slot = held;
      held = null;
      across = guessDirection(at);
      cursor = at;
      putLetter(slot);
      return;
    } else if (trying.length) {
      const first = trying[0].at;
      const row = W.row(at) === W.row(first), col = W.col(at) === W.col(first);
      if (trying.length === 1 && (row || col)) { across = row; cursor = at; }
      else if (across ? row : col) cursor = at;
      else if (relay(at, across)) sayTap("Moved your letters here.");
      else tell("Your letters don't fit there.");
    } else if (cursor === at) {
      across = !across;
      sayTap(across ? "Across." : "Down.");
    } else {
      cursor = at;
      across = guessDirection(at);
      const bonus = { T: "Triple word. | ", D: "Double word. | ", t: "Triple letter. | ", d: "Double letter. | " }[W.BONUS[at]] || "";
      sayTap(bonus + (across ? "Across." : "Down."));
    }
    if (cursor !== null) follow(cursor);
    changed();
  }

  // Lay the letters being tried again, from another square or in the other direction.
  function relay(at, way) {
    const old = trying, oldWay = across;
    trying = [];
    across = way;
    let k = freeFrom(at);
    for (const t of old) {
      if (k === null) { trying = old; across = oldWay; return false; }
      trying.push(Object.assign({}, t, { at: k }));
      k = nextFree(k);
    }
    cursor = k;
    return true;
  }

  function turnDirection() {
    if (!myTurn()) return;
    looking = null;
    message = "";
    if (trying.length > 1) {
      if (!relay(trying[0].at, !across)) { tell("Your letters don't fit that way."); return; }
    } else {
      across = !across;
      if (trying.length) cursor = nextFree(trying[0].at);
    }
    sayTap(across ? "Across." : "Down.");
    if (cursor !== null) follow(cursor);
    changed();
  }

  function tapLetter(slot) {
    if (!myTurn()) return;
    const l = me().rack[slot];
    const mine = trying.find((t) => t.slot === slot);
    if (mine) return;
    if (cursor === null) {
      if (trying.length) { tell("No room for another letter there."); return; }
      held = held === slot ? null : slot;
      looking = null;
      if (held === null) { message = ""; render(); return; }
      tell(`Now tap the square where the ${lname(l)} goes.`, settings.speakCards ? null : { say: " " });
      render();
      return;
    }
    putLetter(slot);
  }
  function putLetter(slot) {
    const l = me().rack[slot];
    if (l === "?") { chooseBlank((x) => setLetter(slot, x, true)); render(); }
    else setLetter(slot, l, false);
  }
  function setLetter(slot, l, blank) {
    looking = null;
    message = "";
    trying.push({ at: cursor, l, blank, slot });
    sayTap(up(l) + ".");
    const at = cursor;
    cursor = nextFree(at);
    follow(cursor === null ? at : cursor);
    changed();
    // Once you pause, say the word so far if it's a real one.
    sayTimer = setTimeout(() => {
      const c = W.check(G.board, trying, dict);
      if (c.ok && settings.speakCards) speak(`${c.words[0].word}. | ${points(c.score)}.`);
    }, 1300);
  }
  function chooseBlank(done) {
    $("blank-letters").replaceChildren(..."abcdefghijklmnopqrstuvwxyz".split("").map((l) => {
      const b = button(up(l), "", () => { closePanels(); done(l); });
      return b;
    }));
    openPanel("panel-blank");
    speak("Which letter should the blank be?");
  }

  function undo() {
    const t = trying.pop();
    if (!t) return;
    looking = null;
    message = "";
    cursor = t.at;
    sayTap(`Took back the ${lname(t.blank ? "?" : t.l)}.`);
    follow(cursor);
    changed();
  }
  function takeAllBack(quiet) {
    if (trying.length) cursor = trying[0].at;
    trying = [];
    looking = null;
    message = "";
    if (!quiet) sayTap("All your letters are back.");
    if (cursor !== null) follow(cursor);
    changed();
  }
  function changed() {
    clearTimeout(sayTimer);
    render();
  }

  /* ---------- Looking at words already there ---------- */
  function lookAt(at) {
    const runs = [true, false].map((way) => W.runThrough(G.board, at, way)).filter((r) => r.cells.length > 1);
    if (!runs.length) return;
    // Tapping again where two words cross shows the other one.
    let r = runs[0];
    if (looking && runs.length === 2 && looking.cells[0] === r.cells[0] && looking.across === r.across) r = runs[1];
    look(r, r.across ? "Across" : "Down");
  }
  function look(r, note, spoken) {
    held = null;
    looking = { word: r.word, cells: r.cells, across: r.across, note };
    speak(spoken || `${r.word}. | ${note}.`);
  }
  let lastLooked = null;
  function tour(d) {
    const words = W.wordsOnBoard(G.board);
    if (!words.length) { tell("There are no words on the board yet."); return; }
    const from = looking || lastLooked;
    let i = from ? words.findIndex((r) => r.start === from.cells[0] && r.across === from.across) : -1;
    i = i < 0 ? (d > 0 ? 0 : words.length - 1) : (i + d + words.length) % words.length;
    const r = words[i];
    look(r, `${r.across ? "Across" : "Down"} · ${i + 1} of ${words.length}`, `${r.word}. | ${r.across ? "Across" : "Down"}.`);
    lastLooked = looking;
    centerOn(r.cells);
    render();
  }

  /* ---------- Turns ---------- */
  function play() {
    if (!myTurn()) return;
    const c = W.check(G.board, trying, dict);
    looking = null;
    if (c.ok) { make({ type: "play", tiles: tilesTried() }); return; }
    if (c.why !== "words") { tell(c.why); return; }
    const bad = c.bad.map(up).join(" and ");
    ask(`${bad} ${c.bad.length > 1 ? "aren't" : "isn't"} in my word list.`, "Change it", "Play it anyway",
      () => make({ type: "play", tiles: tilesTried(), anyway: true }));
  }
  const tilesTried = () => trying.map((t) => ({ at: t.at, l: t.l, blank: t.blank }));

  function ask(text, no, yes, go) {
    $("ask-text").textContent = text;
    $("btn-ask-no").textContent = no;
    $("btn-ask-yes").textContent = yes;
    $("btn-ask-yes").onclick = () => { closePanels(); go(); };
    openPanel("panel-ask");
    speak(text);
  }

  // What happened, in words: { show, say }.
  function describe(e) {
    const p = G.players[e.player];
    const you = !twoPeople() && p.kind === "human";
    const who = you ? "You" : p.name;
    if (e.type === "pass") return { text: `${who} passed.` };
    if (e.type === "swap") return { text: `${who} swapped ${e.count} letter${e.count === 1 ? "" : "s"}.` };
    // With a friend, say when a word was played that isn't in the list.
    const unlisted = e.unlisted && p.kind === "friend" ? ` ${e.unlisted.map(up).join(" and ")} ${e.unlisted.length > 1 ? "aren't" : "isn't"} in my word list.` : "";
    return {
      text: `${who} played ${up(e.word)} for ${points(e.score)}.${unlisted}`,
      note: `${who} · ${points(e.score)}${unlisted ? " · not in my list" : ""}`,
      say: `${who} played ${e.word}, for ${points(e.score)}.${unlisted}${e.bingo ? " | All seven letters! That's 50 extra." : ""}`,
    };
  }

  /* The game may have gone on in another window (an old tab, say). Take up the saved one
     instead of showing, or saving over it with, an older one. True if it had. */
  function catchUp() {
    if (friends.online || load("mode", "local") === "online") return false;
    const saved = load("game", null);
    if (!saved || JSON.stringify(saved) === JSON.stringify(G)) return false;
    clearTimeout(timer);
    G = saved;
    takeOffBoard();
    message = "";
    closePanels();
    render();
    begin();
    return true;
  }
  function make(move) {
    if (catchUp()) return;
    clearTimeout(sayTimer);
    if (friends.online) {
      // Your letters stay on the board until the server says the move is made.
      sending = true;
      friends.act(move);
      render();
      return;
    }
    let e;
    try { e = W.act(G, move, dict); } catch (err) { tell(err.message); return; }
    afterMove(e);
  }
  function takeOffBoard() {
    trying = [];
    cursor = null;
    held = null;
    looking = null;
    hinted = null;
    lastLooked = null;
  }
  function afterMove(e) {
    takeOffBoard();
    persist();
    showMove(e);
    if (G.over) { timer = setTimeout(gameOver, 2600); return; }
    if (me().kind === "computer") computerSoon();
    else if (twoPeople()) handOver();
    else if (e.type === "play" && myTurn()) {
      message = "Your turn.";
      // The computer's word flashes once the board has reached it, unless you've moved on.
      const word = looking;
      setTimeout(() => { if (looking === word) flash(word.cells); }, 450);
    }
  }
  // Put the last move in the big box and bring it into view.
  function showMove(e) {
    const d = describe(e);
    if (e.type === "play") {
      looking = { word: e.word, cells: e.cells, across: e.across, note: d.note };
      centerOn(e.cells);
      if (settings.autoSpeak) speak(d.say);
    } else {
      looking = null;
      tell(d.text, { auto: true });
    }
    render();
  }
  // How long a move stays on screen before the next one is shown.
  const movePause = () => (settings.silent || !settings.autoSpeak ? 2200 : 3600);

  /* ----- With a friend: the server sends the game as you may see it after each move ----- */
  function onFrames(frames, o) {
    if (o.reset) queue = [];
    queue.push(...frames);
    showNextFrame(o.reset);
  }
  function showNextFrame(now) {
    clearTimeout(queueTimer);
    if (!queue.length) return;
    const wait = now ? 0 : nextShow - Date.now();
    if (wait > 0) { queueTimer = setTimeout(showNextFrame, wait); return; }
    showGame(queue.shift().view);
    nextShow = Date.now() + movePause();
    showNextFrame();
  }
  function showGame(v) {
    const old = G;
    sending = false;
    const sameGame = old && old.gameNo === v.gameNo;
    if (sameGame) v.players[0].rack = sameOrder(old.players[0].rack, v.players[0].rack);
    G = v;
    persist();
    // Nothing new (the connection came back): leave everything as it was.
    if (sameGame && old.log.length === v.log.length) { render(); return; }
    if (sameGame && v.log.length === old.log.length + 1) { afterMove(v.log[v.log.length - 1]); return; }
    clearTimeout(timer);
    asked = false;
    if (!sameGame && v.log.length === 0) closePanels();
    beginWithFriend();
    if (!v.log.length) {
      const name = v.players[1].name;
      if (v.turn === 0) speak(`A new game with ${name}. You go first. | ${message}`);
      else tell(`A new game with ${name}. | ${name} goes first.`);
    } else if (!v.over && v.turn === 0) speak(`${describe(v.log[v.log.length - 1]).text} | Your turn.`);
  }
  // Your letters stay where you had them; new ones go at the end.
  function sameOrder(old, now) {
    const left = now.slice(), out = [];
    for (const l of old) { const i = left.indexOf(l); if (i >= 0) { out.push(l); left.splice(i, 1); } }
    return out.concat(left);
  }
  function beginWithFriend() {
    takeOffBoard();
    ready = true;
    message = "";
    openingView();
    startTurn();
    if (G.turn !== 0) cursor = null;
    if (G.over) { message = resultText(); looking = null; }
    render();
  }
  function anotherGame() {
    asked = true;
    closePanels();
    friends.next();
    render();
  }

  function computerSoon() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!G || G.over || me().kind !== "computer") return;
      make(W.decide(G, G.turn, dict, G.level || "easy"));
    }, movePause());
  }

  // Two people: hide the letters until the next player has the screen.
  function handOver() {
    ready = false;
    const last = G.log[G.log.length - 1];
    $("handover-news").textContent = last ? describe(last).text : "";
    $("handover-text").textContent = `${me().name}, it's your turn.`;
    $("btn-handover").textContent = "Show my letters";
    openPanel("panel-handover");
    const news = last && settings.autoSpeak ? (describe(last).say || describe(last).text) + " | " : "";
    speak(`${news}${me().name}, it's your turn.`);
    render();
  }
  function takeOver() {
    ready = true;
    closePanels();
    stopSpeech();
    view.size = zooms[seat()] || view.size;
    measure();
    startTurn();
    render();
  }
  // Where the board starts out when it's your turn: on the last word played.
  function startTurn() {
    if (W.isEmpty(G.board)) {
      cursor = W.CENTER;
      across = true;
      message = "Tap your letters to make the first word.";
      centerOn([W.CENTER]);
      return;
    }
    const last = G.log.filter((e) => e.type === "play").pop();
    if (last) {
      looking = { word: last.word, cells: last.cells, across: last.across, note: describe(last).note };
      centerOn(last.cells);
    }
  }

  function hint() {
    if (!myTurn()) return;
    if (!hinted) {
      // The same judgment as the computer players: not just the highest score.
      let { list, swap } = W.advise(G, G.turn, dict, "medium");
      if (!list.length) ({ list, swap } = W.advise(G, G.turn, dict, "hard"));
      if (!list.length) { looking = null; tell(G.bag.length >= W.RACK ? "I can't find a word either. Try swapping some letters." : "I can't find a word either. You could pass."); return; }
      const c = W.check(G.board, list[0].tiles, dict);
      hinted = { tiles: list[0].tiles, main: c.words[0], score: c.score };
      trying = [];
      held = null;
      looking = null;
      if (swap) {
        cursor = null;
        changed();
        tell(`I'd swap ${swap.length === me().rack.length ? "all your letters" : swap.map(lname).join(", ")}. | Or tap Hint again for a word.`);
        return;
      }
      cursor = hinted.tiles.map((t) => t.at).sort((a, b) => a - b)[0];
      across = hinted.main.across;
      if (view.whole) zoomTo(false, null, [cursor]); else follow(cursor);
      changed();
      const old = hinted.main.cells.filter((at) => G.board[at]).map((at) => up(G.board[at].l));
      const n = hinted.main.cells.length;
      tell(`Try ${n} letters, ${across ? "across" : "down"}${old.length ? `, using the ${old.join(", ")}` : ""}. | Tap Hint again for the word.`);
      return;
    }
    // The second tap puts the word on the board; you still choose whether to play it.
    trying = [];
    held = null;
    looking = null;
    message = "";
    across = hinted.main.across;
    const used = new Set();
    for (const t of hinted.tiles.slice().sort((a, b) => a.at - b.at)) {
      const slot = me().rack.findIndex((l, i) => !used.has(i) && l === (t.blank ? "?" : t.l));
      used.add(slot);
      trying.push(Object.assign({ slot }, t));
    }
    cursor = nextFree(trying[trying.length - 1].at);
    if (view.whole) zoomTo(false, null, hinted.main.cells); else centerOn(hinted.main.cells);
    changed();
    speak(`${hinted.main.word}, for ${points(hinted.score)}. | Tap Play to use it.`);
  }

  function showSwap() {
    if (G.bag.length < W.RACK) { looking = null; tell("There aren't enough letters left to swap."); return; }
    const chosen = new Set();
    const draw = () => {
      $("swap-letters").replaceChildren(...me().rack.map((l, i) => rackTile(l, chosen.has(i) ? "held" : "", () => {
        if (chosen.has(i)) chosen.delete(i); else chosen.add(i);
        sayTap(lname(l) + ".");
        draw();
      })));
      const n = chosen.size;
      $("btn-swap-go").textContent = n ? `Swap ${n} letter${n === 1 ? "" : "s"}` : "Choose some letters";
      $("btn-swap-go").disabled = !n;
    };
    $("btn-swap-go").onclick = () => { closePanels(); make({ type: "swap", letters: [...chosen].map((i) => me().rack[i]) }); };
    draw();
    openPanel("panel-swap");
  }

  function shuffleRack() {
    if (catchUp()) return;
    held = null;
    message = "";
    W.mix(me().rack);
    persist();
    sayTap(me().rack.map(lname).join(", ") + ".");
    render();
  }

  /* ---------- Scores and new games ---------- */
  function resultText() {
    const w = W.winners(G);
    if (w.length > 1) return "It's a tie!";
    return !twoPeople() && w[0] === 0 ? "You win!" : `${G.players[w[0]].name} wins!`;
  }
  const holding = (p) => `${p.name} has ${p.rack.length} letter${p.rack.length === 1 ? "" : "s"} left.`;
  const seatName = (p) => (!twoPeople() && p.kind === "human" ? "You" : p.name);
  function showScores() {
    const has = (p) => `${seatName(p)} ${p.score}`;
    $("scores-title").textContent = G.over ? resultText() : "Scores";
    $("scores-totals").replaceChildren(...G.players.map((p) => pair(seatName(p), p.score)));
    const n = G.bag.length;
    $("scores-bag").textContent = G.over
      ? G.players.filter((p) => p.left).map((p) => `${seatName(p)} had ${points(p.left)} in letters left over, taken off.`).join(" ")
      : n ? `${n} letter${n === 1 ? "" : "s"} left to draw.` : `No letters left to draw. ${holding(G.players[1 - seat()])}`;
    $("btn-scores-new").hidden = !G.over || (friends.online && (asked || friends.asked()));
    $("scores-log").replaceChildren(...G.log.slice().reverse().map((e) => {
      const d = pair(e.type === "play" ? up(e.word) : e.type === "swap" ? "Swapped letters" : "Passed", e.type === "play" ? e.score : "–");
      const s = document.createElement("small");
      s.textContent = seatName(G.players[e.player]) + (e.bingo ? " · all seven letters, +50" : "");
      d.firstChild.appendChild(s);
      return d;
    }));
    const text = `${G.over ? resultText() + " | " : ""}${G.players.map(has).join(". | ")}. | ${$("scores-bag").textContent}`;
    $("btn-scores-hear").onclick = () => speak(text);
    openPanel("panel-scores");
    speak(text);
  }
  function pair(a, b) {
    const d = document.createElement("div");
    const x = document.createElement("span"), y = document.createElement("span");
    x.textContent = a;
    y.textContent = b;
    d.append(x, y);
    return d;
  }
  function gameOver() { looking = null; message = resultText(); render(); showScores(); }

  function showNew() {
    if (friends.online) { friends.askLeave(); return; }
    names.forEach((n, i) => { $("name-" + i).value = n; });
    newChoices();
    openPanel("panel-new");
  }
  function newChoices() {
    $("new-level").hidden = settings.opponent !== "computer";
    $("new-names").hidden = settings.opponent !== "person";
    const friend = settings.opponent === "friend";
    $("btn-start").textContent = friend ? "Next" : "Start";
    $("new-warning").hidden = friend || !G || G.over || !G.log.length;
  }
  function startGame() {
    if (settings.opponent === "friend") { friends.open(); return; }
    clearTimeout(timer);
    const two = settings.opponent === "person";
    if (two) {
      for (const i of [0, 1]) names[i] = $("name-" + i).value.trim();
      save("names", names);
    }
    const a = names[0] || "Player 1", b = names[1] || "Player 2", firstEver = !G;
    // Take turns going first against the computer.
    const first = two ? 0 : load("first", 0);
    if (!two) save("first", 1 - first);
    G = W.newGame(two ? [{ name: a, kind: "human" }, { name: b, kind: "human" }]
      : [{ name: "You", kind: "human" }, { name: COMPUTER, kind: "computer" }], { first });
    G.level = settings.level;
    trying = []; cursor = null; held = null; looking = null; hinted = null; lastLooked = null; message = "";
    persist();
    closePanels();
    if (firstEver) render();       // so there's a rack to measure
    begin();
  }
  // Before the very first game: how well should the computer play?
  function askLevel() {
    openPanel("panel-level");
    speak("How well should the computer play? | Easy, medium, or very hard?");
  }
  // Start, or come back to, a game.
  function begin() {
    ready = true;
    openingView();
    startTurn();
    if (G.over) { message = resultText(); looking = null; }
    else if (me().kind === "computer") {
      cursor = null;
      if (W.isEmpty(G.board)) message = `${COMPUTER} goes first.`;
      computerSoon();
    } else if (twoPeople()) handOver();
    render();
  }
  function openingView() {
    view.whole = false;
    view.size = zooms[seat()] || (Math.min(window.innerWidth, window.innerHeight) < 600 ? 6 : 7);
    fitRack();
    measure();
    centerOn([W.CENTER], { jump: true });
  }

  /* ---------- Drawing ---------- */
  function button(text, cls, go) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = text;
    b.addEventListener("click", go);
    return b;
  }
  const el = (cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text; return s; };

  function renderBoard() {
    const last = G.log[G.log.length - 1];
    const fresh = new Set((last && last.fresh) || []);
    const mine = new Map(trying.map((t) => [t.at, t]));
    for (let at = 0; at < N * N; at++) {
      const d = squares[at], t = G.board[at] || mine.get(at), b = W.BONUS[at];
      if (t) {
        d.className = "sq tile" + (t.blank ? " blank" : "") + (mine.has(at) ? " trying" : "") + (fresh.has(at) ? " last" : "");
        d.replaceChildren(el("ltr", up(t.l)));
      } else if (at === cursor) {
        d.className = "sq cursor";
        d.replaceChildren(el("arrow", across ? "→" : "↓"));
      } else if (at === W.CENTER) {
        d.className = "sq D star";
        d.replaceChildren(el("times", "★"));
      } else if (b !== ".") {
        d.className = "sq " + b;
        d.replaceChildren(el("times", b === "T" || b === "t" ? "3×" : "2×"), el("what", b === "T" || b === "D" ? "word" : "letter"));
      } else {
        d.className = "sq";
        d.replaceChildren();
      }
    }
    mark.hidden = !looking;
    if (looking) {
      const a = looking.cells[0], n = looking.cells.length;
      mark.style.left = `calc(var(--c) * ${W.col(a)})`;
      mark.style.top = `calc(var(--c) * ${W.row(a)})`;
      mark.style.width = `calc(var(--c) * ${looking.across ? n : 1})`;
      mark.style.height = `calc(var(--c) * ${looking.across ? 1 : n})`;
    }
  }

  // The big box: the word you're looking at, or making, or else a message.
  function renderLine() {
    let word = "", note = message;
    if (looking) { word = looking.word; note = looking.note; }
    else if (trying.length) {
      const c = W.check(G.board, trying, dict);
      word = c.words.length ? c.words[0].word : trying.map((t) => t.l).join("");
      if (!message) {
        const extra = c.words.slice(1).map((r) => up(r.word));
        note = c.ok ? `✓ ${points(c.score)}${extra.length ? ` · also ${extra.join(", ")}` : ""}`
          : c.why === "words" ? `${c.bad.map(up).join(", ")}: not in my list` : trying.length > 1 ? c.why : "";
      }
    } else if (!note && myTurn()) {
      note = cursor !== null ? `Tap your letters. They go ${across ? "across →" : "down ↓"}` : "Your turn. Tap a square to start your word.";
    }
    const w = $("line-word");
    w.textContent = up(word);
    const small = $("line-note"), box = $("line");
    small.textContent = note;
    small.style.fontSize = "";
    // A long message shrinks to fit; a word is as big as fits.
    const room = box.clientHeight * (word ? 0.55 : 0.96);
    for (let f = parseFloat(getComputedStyle(small).fontSize); f > 15 && small.offsetHeight > room; f--) small.style.fontSize = f - 1 + "px";
    if (word) {
      const high = Math.max(28, Math.min(box.clientHeight - $("line-note").offsetHeight - 12, 130));
      w.style.fontSize = high + "px";
      const wide = box.clientWidth - 24;
      if (w.offsetWidth > wide) w.style.fontSize = Math.max(22, Math.floor(high * wide / w.offsetWidth)) + "px";
    }
    const dir = $("btn-dir");
    const show = myTurn() && !looking && (cursor !== null || trying.length > 0);
    dir.hidden = !show;
    dir.replaceChildren(Object.assign(document.createElement("b"), { textContent: across ? "→" : "↓" }), across ? "Across" : "Down");
    dir.setAttribute("aria-label", across ? "Going across. Tap to go down." : "Going down. Tap to go across.");
  }

  function rackTile(l, cls, go) {
    const b = button("", "rt" + (cls ? " " + cls : "") + (l === "?" ? " isblank" : ""), go);
    b.append(el("ltr", l === "?" ? "blank" : up(l)));
    if (l !== "?") b.append(el("pts", W.VALUES[l]));
    b.setAttribute("aria-label", l === "?" ? "Blank" : `${up(l)}, ${points(W.VALUES[l])}`);
    return b;
  }
  function renderRack() {
    const rack = G.players[seat()].rack;
    const used = new Set(trying.map((t) => t.slot));
    $("rack").replaceChildren(...rack.map((l, i) => {
      if (!ready) return rackTile("?", "used", () => {});
      const b = rackTile(l, used.has(i) ? "used" : held === i ? "held" : "", () => tapLetter(i));
      b.disabled = used.has(i);
      return b;
    }));
  }
  // Letters as big as their boxes allow (the boxes' width depends on the screen).
  function fitRack() {
    const r = $("rack");
    r.style.removeProperty("--rt-f");
    const f = parseFloat(getComputedStyle(r).getPropertyValue("--rt-h")) || 0;
    const t = r.querySelector(".rt");
    if (t && t.clientWidth) r.style.setProperty("--rt-f", Math.floor(Math.min(t.clientHeight * 0.92, t.clientWidth * 0.95, f ? f * 0.92 : 999)) + "px");
  }

  function renderActions() {
    const a = [];
    const act = (text, cls, go) => { const b = button(text, "act " + cls, go); a.push(b); return b; };
    if (G.over) {
      if (!friends.online) act("New game", "primary", showNew);
      else if (asked || friends.asked()) act(friends.waiting(), "info", () => {});
      else act("New game", "primary", anotherGame);
      act("Scores", "", showScores);
    } else if (friends.online && friends.offline()) {
      act("📶 Reconnecting…", "info", () => {});
    } else if (!myTurn()) {
      act(sending ? "Sending…" : friends.online ? friends.waiting() : ready ? `${COMPUTER} is thinking…` : "…", "info", () => {});
    } else if (trying.length) {
      const c = W.check(G.board, trying, dict);
      act(c.ok ? `Play · ${c.score}` : "Play", c.ok ? "go main" : "main", play);
      act("Undo", "", undo);
      act("Clear", "", () => takeAllBack());
    } else {
      act("Shuffle", "", shuffleRack);
      act("Swap", "", showSwap);
      act("Pass", "", () => ask("Pass, and miss this turn?", "No, keep playing", "Yes, pass", () => make({ type: "pass" })));
    }
    $("actions").replaceChildren(...a);
  }

  // The whole board in miniature, with a frame around the part you can see.
  function drawMap() {
    const cv = $("map");
    const px = cv.clientHeight;
    if (!px || !G) return;
    const dpr = window.devicePixelRatio || 1;
    const s = Math.round(px * dpr);
    if (cv.width !== s) { cv.width = s; cv.height = s; }
    const css = getComputedStyle(document.documentElement);
    const color = (n) => css.getPropertyValue(n).trim();
    const g = cv.getContext("2d"), c = s / N;
    g.fillStyle = color("--key-bg");
    g.fillRect(0, 0, s, s);
    const box = (at, fill) => { g.fillStyle = fill; g.fillRect(W.col(at) * c, W.row(at) * c, c + 0.5, c + 0.5); };
    G.board.forEach((t, at) => { if (t) box(at, color("--fg")); });
    trying.forEach((t) => box(t.at, color("--good")));
    if (cursor !== null) box(cursor, color("--good"));
    if (!view.whole) {
      const lw = Math.max(2, 4 * dpr);
      g.lineWidth = lw;
      g.strokeStyle = color("--good");
      g.strokeRect(view.x * c + lw / 2, view.y * c + lw / 2, view.cols * c - lw, view.rows * c - lw);
    }
  }

  function render() {
    if (!G) return;
    renderBoard();
    renderRack();
    renderActions();
    renderLine();
    drawMap();
    const turn = (i) => (!G.over && G.turn === i ? "▸ " : "");
    const n = G.bag.length;
    const left = el("bag", "");
    // Until the letters run out everyone holds seven; after that, how many the other
    // player still has is what matters (and at a real table you could see it).
    const other = G.players[1 - seat()];
    if (n) left.append(el("bag-n", n), "left");
    else left.append(el("bag-n", other.rack.length), el("bag-who", `${other.name} has`));
    const scores = el("scores", "");
    G.players.forEach((p, i) => scores.append(el("who", turn(i) + seatName(p)), el("pts-n", p.score)));
    $("btn-score").replaceChildren(scores, left);
    $("btn-score").setAttribute("aria-label", `Scores: ${G.players.map((p) => `${seatName(p)} ${p.score}`).join(", ")}. ${n ? `${n} letter${n === 1 ? "" : "s"} left to draw.` : holding(other)}`);
    $("btn-hint").disabled = !myTurn();
  }

  /* ---------- Buttons ---------- */
  const HELP = "Make words on the board, crossword style, with the seven letters at the bottom of the screen. " +
    "Tap a square, then tap your letters one after another. Each one goes on the next free square, skipping letters already there, and the board follows along. " +
    "The green arrow shows where the next letter goes, and which way. Tap that square again, or the arrow button, to switch between across and down. " +
    "The word you're making is always shown big in the box above your letters, with what it's worth. Then tap Play. " +
    "Tapped the wrong square? Tap the right one, and the whole word moves there. " +
    "To see more of the board, drag it with a finger, or tap Whole board. On the whole board, tap any spot to see it close up. " +
    "Plus and minus make the squares bigger and smaller. You can pinch, too. " +
    "Tap the big box to go to its word on the board; the word flashes. " +
    "The number beside the scores is how many letters are left to draw. Once there are none, it shows how many letters the other player still has. " +
    "The two Word buttons go from one word on the board to the next, and read each one. " +
    "The small map shows where you are; tap it to go somewhere else. " +
    "Hint shows you a good place to play. Tap it again to see the word. It looks for a wise play, not always the highest score: it saves useful letters and avoids leaving big bonus squares open. " +
    "The first word covers the star in the middle. After that, every word must touch one already there, and all the words you make must be real words. " +
    "Colored squares are worth extra. Light blue is 2 times the letter, bright blue 3 times the letter, pink 2 times the whole word, and bright red 3 times the whole word. Using all seven letters at once is 50 extra. " +
    "A blank can be any letter, but is worth nothing. " +
    "The game ends when the letters run out and someone uses their last one, or after six turns in a row with no points. The highest score wins. " +
    "To play with a friend on their own phone, tablet or computer, tap Menu, then Play with a friend.";
  function friendsMenu() {
    $("btn-new").textContent = friends.online ? "Leave the game with your friend" : "Start a new game";
    $("btn-friends").textContent = friends.online ? "👥 Your table with your friend" : "👥 Play with a friend";
  }

  $("btn-score").addEventListener("click", showScores);
  $("btn-hint").addEventListener("click", hint);
  $("btn-menu").addEventListener("click", () => openPanel("panel-menu"));
  $("btn-whole").addEventListener("click", () => { zoomTo(!view.whole); });
  $("btn-out").addEventListener("click", () => zoomStep(-1));
  $("btn-in").addEventListener("click", () => zoomStep(1));
  $("btn-prev").addEventListener("click", () => tour(-1));
  $("btn-next").addEventListener("click", () => tour(1));
  $("btn-dir").addEventListener("click", turnDirection);
  // Swap a word's colors for a moment.
  function flash(cells) {
    for (const d of world.querySelectorAll(".flash")) d.classList.remove("flash");
    void world.offsetWidth;            // so flashing the same word again starts over
    for (const at of cells) squares[at].classList.add("flash");
  }
  // Tapping the big box goes to its word on the board, flashes it, and reads the box.
  function findWord() {
    if (looking) {
      centerOn(looking.cells);
      flash(looking.cells);
    } else if (trying.length) centerOn(trying.map((t) => t.at));
  }
  $("line").addEventListener("click", () => { findWord(); speak(`${$("line-word").textContent.toLowerCase()}. | ${$("line-note").textContent.replace(/[✓→↓·]/g, " ")}`); });
  $("map").addEventListener("click", (e) => {
    const r = $("map").getBoundingClientRect();
    const at = (v, size) => clamp(Math.floor(v / size * N), 0, N - 1);
    const sq = at(e.clientY - r.top, r.height) * N + at(e.clientX - r.left, r.width);
    if (view.whole) zoomTo(false, null, [sq]); else centerOn([sq]);
  });
  for (const b of document.querySelectorAll(".edge")) {
    b.addEventListener("click", () => slide(...b.dataset.move.split(",").map(Number)));
  }
  $("btn-handover").addEventListener("click", takeOver);
  $("btn-ask-no").addEventListener("click", () => { closePanels(); stopSpeech(); });
  $("btn-new").addEventListener("click", showNew);
  $("btn-scores-new").addEventListener("click", () => (friends.online ? anotherGame() : showNew()));
  $("btn-friends").addEventListener("click", () => friends.open());
  $("btn-start").addEventListener("click", startGame);
  for (const b of document.querySelectorAll("[data-level]")) {
    b.addEventListener("click", () => {
      settings.opponent = "computer";
      settings.level = b.dataset.level;
      save("settings", settings);
      ui.applySettings();
      stopSpeech();
      startGame();
    });
  }
  $("btn-help").addEventListener("click", () => ui.showHelp(HELP));
  for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", () => { stopSpeech(); closePanels(); if (G && !ready) handOver(); if (!G && !friends.online) askLevel(); });
  ui.wireChoices((key) => {
    if (key === "opponent") newChoices();
    render();
  });
  ui.initVoices($("voice-select"), $("btn-test-voice"), "You played garden, for 18 points.");

  // A keyboard works too: letters, arrows, Backspace, Enter.
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !G || !myTurn()) return;
    if (document.querySelector(".panel:not([hidden])") || /^(INPUT|SELECT)$/.test(e.target.tagName)) return;
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (move) {
      e.preventDefault();
      if (trying.length) return;
      let at = cursor === null ? middle() : cursor;
      do {
        const c = W.col(at) + move[0], r = W.row(at) + move[1];
        if (c < 0 || c >= N || r < 0 || r >= N) return;
        at = r * N + c;
      } while (G.board[at]);
      looking = null; message = ""; held = null;
      across = move[0] !== 0;
      cursor = at;
      follow(at);
      changed();
    } else if (/^[a-z]$/i.test(e.key)) {
      const l = e.key.toLowerCase(), used = new Set(trying.map((t) => t.slot));
      const find = (x) => me().rack.findIndex((y, i) => y === x && !used.has(i));
      const slot = find(l), blank = find("?");
      if (slot >= 0) tapLetter(slot);
      else if (blank >= 0 && cursor !== null) setLetter(blank, l, true);
    } else if (e.key === "Backspace") { e.preventDefault(); undo(); }
    else if (e.key === "Enter" && trying.length) { e.preventDefault(); play(); }
  });

  // Coming back to this window.
  document.addEventListener("visibilitychange", () => { if (!document.hidden) catchUp(); });
  for (const e of ["focus", "pageshow"]) window.addEventListener(e, catchUp);

  // Turning the device, or anything else that changes the board's space.
  let sized = "";
  new ResizeObserver(() => {
    const now = space.clientWidth + "x" + space.clientHeight;
    if (!G || now === sized) return;
    sized = now;
    const keep = focus();
    fitRack();
    measure();
    centerOn(keep, { jump: !zooming });      // a zoom under way carries on to the new size
    renderLine();
  }).observe(space);

  ui.applySettings();
  ui.registerServiceWorker();
  const withFriend = friends.start();
  friendsMenu();
  if (withFriend) G = load("game-online", null);
  if (withFriend && !G) friends.connecting();
  else if (G) {
    render();
    fitRack();
    if (withFriend) beginWithFriend(); else begin();
  }
  friends.invited();
  // The very first time, unless you came to join a friend: ask for a level, then start.
  if (!withFriend && !G && $("panel-friends").hidden) askLevel();
})();
