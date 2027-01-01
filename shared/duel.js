/* A board game for two: against the computer (Rose), two people sharing the screen, or
   with a friend on another device (friends.js, server/poker).
   This has everything around the board: turns, the computer's moves, choosing a move and
   then playing it, hints, taking a move back, the message, speech, the panels and saving.
   Needs cards.js, ui.js, table-remote.js, online-config.js, friends.js, duel.css and friends.css.

   Duel.create({
     prefix, title, help, levels: { easy, medium, hard }     what each level is like
     rules: { start(first, settings), moves(s), play(s, m), score(s), choose(s, level) }
     build(space, tap)        make the board in space; call tap(place) for a tap on it
     draw({ s, pick, moves, last, step, settings })   show a state; pick: the move being looked at
     nearest(s, place)        the move meant by a tap (null: none); no(s, place, who): why not
     choose, over, first(who, i)   words for the button, the end and the start
     look(s, m, who)          about a move, before it's made: { text, button }
     done(s, m, next, who)    about a move, once it's made: text
     learn(s, m, who, looked) why it's a good move, for Hint: { short, parts: [{ title, text }] }.
                              Hint says short, with a Why? button beside it that shows the parts.
                              looked: the move you were looking at before the hint, or null
     judge(s, m, who, best)   whether a move you're looking at is good: like learn, and best, the
                              best move. best: the hint already given this turn,
                              or null. The Hint button is Good? while there's such a move
     place(m)                 its name, for speech
     steps(s, m)              the states to show on the way, at most: [{ s, step, ms }]
     options(settings), about(options)   what a table for friends starts with (see friends.js)
     result(s, who)           more about the end: text
     review: { gap(s, m, ms), judge(s, m, who, later), board(space, s, m, best, settings) }
                              for "Where did I go wrong?" after a game against the computer: a quick
                              look at how much worse a move was than the best; a longer one, like
                              judge above (later: the moves made after it, [{ s, m }]); and a
                              board in space with both moves marked
     bare                     what's different with no help (Menu): { note: what goes, settings: those
                              it overrides, moves: true if the Move buttons stay, and its own choose,
                              cleared, first and look }. draw gets settings.real
     Only where a game needs them: rules.winner(s) (0, 1 or null) if the higher score doesn't
     always win; points(s, i) and scoreText(s, who), the score in the top bar and in words;
     sides(s, who), who has what, said at the start; list(s), what the Move buttons go
     through; choose can also be a function of s, and then cleared(s) says what to do
     when a move you were looking at has been tapped again, which clears it
     who(i): "You", "Rose" or a name; who.verb(i, "play", "plays") */
(function (root) {
  "use strict";
  const PANELS = `
  <div id="panel-new" class="panel" hidden>
    <div class="panel-body">
      <div class="panel-head"><h2>New game</h2><button class="big-btn close" data-close type="button">Close</button></div>
      <p id="new-warning" class="note">This ends the game you're playing now.</p>
      <div class="setting">
        <h3>Who's playing?</h3>
        <div class="choices" data-setting="opponent">
          <button type="button" data-value="computer">Me and the computer</button>
          <button type="button" data-value="person">Two people, sharing this screen</button>
          <button type="button" data-value="friend">Me and a friend, on their own device</button>
        </div>
      </div>
      <div id="new-level" class="setting">
        <h3>How well should the computer play?</h3>
        <div class="choices" data-setting="level">
          <button type="button" data-value="easy">Easy</button>
          <button type="button" data-value="medium">Medium</button>
          <button type="button" data-value="hard">Very hard</button>
        </div>
        <p id="level-note" class="note"></p>
      </div>
      <div id="new-names" class="setting">
        <h3>Names</h3>
        <div class="names">
          <input id="name-0" maxlength="12" placeholder="Player 1" aria-label="First player's name" autocomplete="off" autocapitalize="words">
          <input id="name-1" maxlength="12" placeholder="Player 2" aria-label="Second player's name" autocomplete="off" autocapitalize="words">
        </div>
      </div>
      <button id="btn-start" class="big-btn primary wide" type="button">Start</button>
    </div>
  </div>
  <div id="panel-result" class="panel" hidden>
    <div class="panel-body center">
      <p id="result-title" class="big-title"></p>
      <p id="result-summary" class="summary"></p>
      <button id="btn-again" class="big-btn primary" type="button">New game</button>
      <button id="btn-review" class="big-btn" type="button">Where did I go wrong?</button>
      <button class="big-btn" data-close type="button">See the board</button>
    </div>
  </div>
  <div id="panel-review" class="panel" hidden>
    <div class="panel-body">
      <div class="panel-head"><h2>Where did I go wrong?</h2><button id="btn-review-close" class="big-btn close" type="button">Close</button></div>
      <p id="review-intro" class="summary"></p>
      <div id="review-move" class="review">
        <div class="review-left">
          <p id="review-count" class="key"></p>
          <div id="review-board" class="review-board"></div>
        </div>
        <div class="review-right">
          <p id="review-yours" class="key"></p>
          <p id="review-better" class="key"></p>
          <button id="btn-review-say" class="big-btn wide speech-only" type="button">🔊 Read it to me</button>
          <div id="review-parts" class="why-parts"></div>
        </div>
      </div>
      <div id="review-steps" class="review-steps">
        <button id="btn-review-prev" class="big-btn" type="button">◀ Back</button>
        <button id="btn-review-next" class="big-btn" type="button">Next ▶</button>
      </div>
    </div>
  </div>
  <div id="panel-why" class="panel" hidden>
    <div class="panel-body">
      <div class="panel-head"><h2 id="why-title"></h2><button class="big-btn close" data-close type="button">Close</button></div>
      <button id="btn-why-again" class="big-btn wide speech-only" type="button">🔊 Read it to me</button>
      <p id="why-move" class="summary"></p>
      <div id="why-parts" class="why-parts"></div>
    </div>
  </div>
  <div id="panel-menu" class="panel" hidden>
    <div class="panel-body">
      <div class="panel-head"><h2>Menu</h2><button class="big-btn close" data-close type="button">Close</button></div>
      <button id="btn-new" class="big-btn primary wide" type="button">Start a new game</button>
      <button id="btn-friends" class="big-btn wide" type="button"></button>
      <button id="btn-back" class="big-btn wide" type="button">↩ Take back my last move</button>
      <button id="btn-help" class="big-btn wide" type="button">🔊 How to play</button>
      <div class="setting">
        <h3>Help while you play</h3>
        <div class="choices" data-setting="real">
          <button type="button" data-value="false">Show me help</button>
          <button type="button" data-value="true">No help, like a real board</button>
        </div>
        <p id="real-note" class="note"></p>
      </div>
      <div id="menu-more"></div>
      <div class="setting">
        <h3>Colors</h3>
        <div class="choices" data-setting="theme">
          <button type="button" data-value="yellow">Yellow on black</button>
          <button type="button" data-value="white">White on black</button>
          <button type="button" data-value="light">Black on white</button>
        </div>
      </div>
      <div class="setting">
        <h3>Speech</h3>
        <div class="choices" data-setting="silent">
          <button type="button" data-value="false">🔊 Speech on</button>
          <button type="button" data-value="true">🔇 Play silently</button>
        </div>
        <div class="choices speech-only" data-setting="speakCards">
          <button type="button" data-value="true">Say what I tap</button>
          <button type="button" data-value="false">Stay quiet when I tap</button>
        </div>
        <div class="choices speech-only" data-setting="autoSpeak">
          <button type="button" data-value="true">Read every move aloud</button>
          <button type="button" data-value="false">Only when asked</button>
        </div>
      </div>
      <div class="setting speech-only">
        <h3>Speaking speed</h3>
        <div class="choices" data-setting="rate">
          <button type="button" data-value="0.7">Slow</button>
          <button type="button" data-value="0.85">Medium</button>
          <button type="button" data-value="1">Normal</button>
        </div>
      </div>
      <div class="setting speech-only">
        <h3>Voice</h3>
        <select id="voice-select" class="voice-select" aria-label="Voice"></select>
        <button id="btn-test-voice" class="big-btn" type="button">🔊 Test voice</button>
      </div>
      <p id="menu-stats" class="note"></p>
    </div>
  </div>`;
  const COMPUTER = "Rose";

  function create(o) {
    const R = o.rules;
    const $ = (id) => document.getElementById(id);
    const holder = document.createElement("div");
    holder.innerHTML = PANELS;
    document.body.append(...holder.children);
    // The game's own settings (in the Menu and for a new game) and its version, from its page.
    const more = $("menu-extra").content;
    $("menu-stats").after(...more.querySelectorAll(".version"));
    $("menu-more").replaceWith(...more.children);
    let choices = null;
    if ($("new-extra")) {
      choices = $("new-extra").content.firstElementChild;
      $("btn-start").before(choices);
      choices.id = "new-choices";
    }

    const ui = root.CardUI.create({ prefix: o.prefix, defaults: Object.assign({ opponent: "computer", level: "easy", real: false }, o.defaults) });
    const { settings, load, save, speak, stopSpeech, openPanel, closePanels } = ui;
    const friends = root.Friends.create({
      ui, game: o.prefix.split(".")[0], title: o.title,
      note: "There's no hurry: moves have no time limit, and the game is kept for two weeks. Close it whenever you like, and it's here when you come back.",
      choices: choices && Object.assign(choices.cloneNode(true), { id: "friends-choices" }),
      options: () => (o.options ? o.options(settings) : undefined), about: o.about,
      onSwitch() { stop(); queue = []; sending = asked = false; pick = null; G = null; save("game-online", null); friendsMenu(); },
      onFrames, onChange() { render(); },
      onNotice(text) { if (text && G) { tell(text); } },
      onError(text) { sending = asked = false; if (G) { tell(text); render(); } },
    });
    const names = load("names", ["", ""]);
    // With no help, some of the game's words and settings are different.
    const inUse = () => (settings.real ? Object.assign({}, settings, o.bare.settings) : settings);
    const words = (k, ...x) => { const w = settings.real && o.bare[k] !== undefined ? o.bare[k] : o[k]; return typeof w === "function" ? w(...x) : w; };
    $("real-note").textContent = o.bare.note;

    // The game: { s, players: [{ name, kind }], level, last: move, past: [{ s, last }] }
    // With a friend (kind "friend"), also gameNo and n, the number of moves made.
    let G = null;
    let pick = null;           // the move being looked at
    let lesson = null;         // the last hint, or the last move judged: { s, m, judged, text, short, parts }
    let advice = null;         // the best move this turn, once it has been worked out: { s, m }
    let shown = null;          // while a move is being shown: { s, step }
    let message = "", say = "";
    let timer = null, finish = null;
    let sending = false;       // with a friend: a move sent, waiting for the server
    let asked = false;         // with a friend: you've asked for another game
    let queue = [], queueTimer = null, nextShow = 0;    // moves still to be shown, one at a time

    const persist = () => save(friends.online ? "game-online" : "game", G);
    const stop = () => { clearTimeout(timer); clearTimeout(queueTimer); finish = shown = null; };
    const kind = (i) => G.players[i].kind;
    const myTurn = () => !!G && !G.s.over && !shown && !sending && !friends.offline() && kind(G.s.turn) === "human";
    const two = () => kind(1) === "human";       // sharing the screen
    const who = (i) => (!two() && i === 0 ? "You" : G.players[i].name);
    who.verb = (i, you, they) => (!two() && i === 0 ? you : they);
    who.theirs = (i) => (!two() && i === 0 ? "your" : `${G.players[i].name}'s`);
    const el = (cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text; return s; };

    // Put words in the message box, and say them (spoken: said instead, with "|" for a pause).
    function tell(text, x) {
      message = text;
      say = (x && x.say) || text;
      if (!(x && x.quiet)) speak(say);
      renderMessage();
    }
    function renderMessage() {
      const box = $("message");
      box.textContent = message.replace(/\s*\|\s*/g, " ");
      const why = lessonNow() && message === lesson.text;
      $("btn-why").hidden = !why;
      // A hint gets only a little smaller, and then scrolls.
      const words = box.parentElement;
      fit(box, words, why ? 0.85 : 0);
      words.scrollTop = 0;
      moreWords();
    }
    // Is there more to scroll to?
    function moreWords() {
      const words = $("message").parentElement;
      words.parentElement.classList.toggle("more", words.scrollHeight - words.clientHeight - words.scrollTop > 4);
    }
    // Smaller words, if there are too many for the box; not below 16, or this part of their own size.
    function fit(el, box, least) {
      box = box || el;
      el.style.fontSize = "";
      let size = parseFloat(getComputedStyle(el).fontSize);
      const min = Math.max(16, size * (least || 0));
      while (box.scrollHeight > box.clientHeight && size - 1 >= min) el.style.fontSize = --size + "px";
    }

    /* ---------- Drawing ---------- */
    function render() {
      if (!G) return;
      const s = shown ? shown.s : G.s, n = R.score(s);
      const mine = myTurn();
      const list = mine ? (o.list ? o.list(G.s) : R.moves(G.s)) : [];
      o.draw({ s, pick: mine || sending ? pick : null, moves: mine ? R.moves(s) : [], last: shown ? null : G.last, step: shown ? shown.step : null, settings: inUse() });
      const scores = el("scores", "");
      [0, 1].forEach((i) => scores.append(el("who", (!G.s.over && G.s.turn === i ? "▸ " : "") + who(i)), el("n", o.points ? o.points(s, i) : n[i])));
      $("btn-score").replaceChildren(scores);
      $("btn-score").setAttribute("aria-label", scoreText(s));
      renderMessage();
      const ask = toJudge(), hintButton = $("btn-hint");
      hintButton.hidden = settings.real;
      for (const e of document.querySelectorAll("[data-help]")) e.hidden = settings.real;
      hintButton.lastElementChild.textContent = ask ? "Good?" : "Hint";
      if (ask) { hintButton.dataset.hold = "Is this a good move?"; hintButton.setAttribute("aria-label", "Is this a good move?"); }
      else { delete hintButton.dataset.hold; hintButton.removeAttribute("aria-label"); }
      $("btn-prev").disabled = $("btn-next").disabled = !list.length;
      const go = $("btn-go"), waiting = asked || friends.asked();
      go.className = "act" + (mine && pick === null ? "" : mine || (G.s.over && !waiting) ? " go" : " info");
      // Not really disabled: its words can still be held to see them big.
      go.setAttribute("aria-disabled", String(mine && pick === null));
      go.textContent = shown ? "Skip" : G.s.over ? (waiting ? friends.waiting() : "New game") : !mine ? (friends.offline() ? "Reconnecting…" : sending ? "Sending…" : friends.online ? friends.waiting() : `${who(G.s.turn)} is thinking…`) : pick === null ? words("choose", G.s) : words("look", G.s, pick, who).button;
      fit(go);
      $("btn-prev").hidden = $("btn-next").hidden = (G.s.over && !shown) || (settings.real && !o.bare.moves);
    }
    const scoreText = (s) => { const n = R.score(s); return o.scoreText ? o.scoreText(s, who) : `${who(0)} ${n[0]}, ${who(1)} ${n[1]}.`; };
    const winner = (s) => { const n = R.score(s); return R.winner ? R.winner(s) : n[0] === n[1] ? null : n[0] > n[1] ? 0 : 1; };
    const turnText = () => (!two() && G.s.turn === 0 ? "Your turn." : `${who(G.s.turn)}'s turn.`);

    /* ---------- Choosing and playing ---------- */
    function look(m) {
      pick = m;
      const about = words("look", G.s, m, who);
      tell(about.text, { quiet: !settings.speakCards, say: `${o.place(m)}. | ${about.text}` });
      render();
    }
    function tap(place) {
      if (shown) { hurry(); return; }
      if (catchUp()) return;
      if (!G || G.s.over) return;
      if (!myTurn()) return;
      const m = o.nearest(G.s, place);
      if (m === null || m === undefined) {
        pick = null;
        tell(o.no(G.s, place, who), { quiet: !settings.speakCards });
        render();
      } else if (m === pick) {
        // Tapped again: stop looking at it. Only the green button plays.
        pick = null;
        tell(`Cleared. ${words("cleared", G.s) || `${words("choose", G.s)}.`}`, { quiet: !settings.speakCards });
        render();
      } else look(m);
    }
    function step(d) {
      if (!myTurn() || catchUp()) return;
      const list = o.list ? o.list(G.s) : R.moves(G.s), i = list.indexOf(pick);
      pick = i < 0 ? null : pick;
      const m = list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length];
      if (m === pick) { tell("That's your only move."); return; }
      look(m);
    }
    function play(m) {
      if (catchUp()) return;
      const before = G.s;
      if (R.moves(before).indexOf(m) < 0) return;
      if (friends.online) {
        sending = true;
        friends.act({ type: "play", at: m });
        render();
        return;
      }
      const next = R.play(before, m);
      G.past.push({ s: before, last: G.last });
      G.s = next;
      G.last = m;
      pick = null;
      if (next.over && !two()) count();
      persist();
      show(before, m, next);
    }
    // Show a move that has been made, and say what it did.
    function show(before, m, next) {
      const turn = before.turn;
      const text = o.done(before, m, next, who);
      // Show it a step at a time. It's saved already, so closing the page loses nothing.
      const steps = o.steps(before, m, settings);
      message = say = `${who(turn)} ${who.verb(turn, "play", "plays")} ${o.place(m)}.`;
      const end = () => {
        clearTimeout(timer);
        finish = null;
        shown = null;
        nextShow = Date.now() + pause();
        after(text);
        showNext();
      };
      finish = end;
      const run = (i) => {
        if (i >= steps.length) { end(); return; }
        shown = steps[i];
        render();
        timer = setTimeout(() => run(i + 1), steps[i].ms);
      };
      run(0);
    }
    const hurry = () => { if (finish) finish(); };
    function after(text) {
      if (G.s.over) {
        tell(`${text} | ${o.over}`, { quiet: true });
        render();
        timer = setTimeout(() => showResult(true), 1600);
        lookBack();
        return;
      }
      tell(`${text} | ${turnText()}`, { quiet: !settings.autoSpeak });
      render();
      computerSoon();
    }
    // Time to hear, or read, what just happened.
    const pause = () => (settings.silent || !settings.autoSpeak ? 1600 : 2600);

    /* ---------- With a friend: the server sends the game after each move ---------- */
    function onFrames(frames, x) {
      if (x.reset) queue = [];
      queue.push(...frames.map((f) => f.view));
      showNext();
    }
    function showNext() {
      clearTimeout(queueTimer);
      if (shown || !queue.length) return;
      // Your own move is shown at once; your friend's, when the one before it has been read.
      const wait = queue[0].prev && queue[0].prev.turn === 1 ? nextShow - Date.now() : 0;
      if (wait > 0) { queueTimer = setTimeout(showNext, wait); return; }
      take(queue.shift());
      showNext();
    }
    function take(v) {
      const same = G && G.gameNo === v.gameNo;
      sending = false;
      if (same && v.n < G.n) return;
      // Nothing new (the connection came back): leave everything as it was.
      if (same && v.n === G.n) { render(); return; }
      clearTimeout(timer);
      G = { gameNo: v.gameNo, n: v.n, s: v.s, last: v.last, past: [], players: [{ name: v.names[0], kind: "human" }, { name: v.names[1], kind: "friend" }] };
      asked = false;
      pick = null;
      persist();
      if (same) { show(v.prev, v.last, v.s); return; }
      if (!v.n) closePanels();
      begin();
    }
    function anotherGame() {
      asked = true;
      stopSpeech();
      closePanels();
      friends.next();
      render();
    }
    function friendsMenu() {
      $("btn-new").textContent = friends.online ? "Leave the game with your friend" : "Start a new game";
      $("btn-friends").textContent = friends.online ? "👥 Your table with your friend" : "👥 Play with a friend";
    }

    function computerSoon() {
      clearTimeout(timer);
      if (G.s.over || kind(G.s.turn) !== "computer") return;
      timer = setTimeout(() => {
        if (catchUp()) return;
        play(R.choose(G.s, G.level));
      }, G.past.length ? pause() : 1600);
    }
    // Are you looking at a move of your own that hasn't been judged?
    const toJudge = () => pick !== null && myTurn() && !lessonNow();
    // The lesson is for the hint's move (or the one judged), while you're looking at it.
    const lessonNow = () => !!lesson && lesson.s === G.s && lesson.m === pick && myTurn() && !settings.real;
    function hint() {
      if (!G || shown || settings.real) return;
      if (catchUp()) return;
      if (!myTurn()) { tell(friends.offline() ? "Reconnecting. One moment." : G.s.over ? "The game is over." : `It's ${who(G.s.turn)}'s turn.`); return; }
      // The same turn gets the same hint.
      const known = advice && advice.s === G.s ? advice.m : null;
      if (toJudge()) {
        const x = o.judge(G.s, pick, who, known);
        lesson = Object.assign({ s: G.s, m: pick, judged: true }, x, { text: x.short });
        if (known === null) advice = { s: G.s, m: x.best };
        tell(x.short, { say: `${o.place(pick)}. | ${x.short} | Tap Why? to learn more.` });
        render();
        return;
      }
      const m = known === null ? R.choose(G.s, "hard") : known, looked = pick;
      const again = lesson && lesson.s === G.s && lesson.m === m && !lesson.judged;
      advice = { s: G.s, m };
      pick = m;
      if (!again || (looked !== null && looked !== m)) lesson = Object.assign({ s: G.s, m }, o.learn(G.s, m, who, looked === m ? null : looked));
      const text = lesson.text = `${looked === m && !again ? "Yes, play" : "Try"} ${o.place(m)}. ${lesson.short}`;
      tell(text, { say: `${text} | Tap Why? to learn more.` });
      render();
    }
    function showWhy() {
      const place = o.place(lesson.m);
      $("why-move").textContent = place[0].toUpperCase() + place.slice(1);
      $("why-title").textContent = lesson.judged ? "Is it a good move?" : "Why this move?";
      $("why-parts").replaceChildren(...written(lesson.parts));
      openPanel("panel-why");
      sayWhy();
    }
    const written = (parts) => parts.flatMap((p) => {
      const h = document.createElement("h3"), t = document.createElement("p");
      h.textContent = p.title;
      t.textContent = p.text;
      return [h, t];
    });
    const spoken = (parts) => parts.map((p) => `${p.title}. | ${p.text}`).join(" | ");
    const sayWhy = () => speak(`${o.place(lesson.m)}. | ${spoken(lesson.parts)}`);
    // Back to before your last move (and the computer's answer to it).
    function takeBack() {
      closePanels();
      if (catchUp()) return;
      hurry();
      clearTimeout(timer);
      let to = null;
      while (G.past.length) { to = G.past.pop(); if (kind(to.s.turn) === "human") break; to = null; }
      if (!to) { tell("There's no move to take back."); render(); computerSoon(); return; }
      if (G.s.over && !two()) count(-1);
      G.s = to.s;
      G.last = to.last;
      pick = null;
      persist();
      tell(`Taken back. ${turnText()}`);
      render();
    }
    const canTakeBack = () => !!G && G.past.some((p) => kind(p.s.turn) === "human");

    /* ---------- The end, and new games ---------- */
    function count(d) {
      const st = load("stats", { games: 0, won: 0 });
      st.games += d || 1;
      if (winner(G.s) === 0) st.won += d || 1;
      save("stats", st);
    }
    function resultTitle() {
      const w = winner(G.s);
      if (w === null) return "It's a tie!";
      return `${who(w)} ${who.verb(w, "win", "wins")}!`;
    }
    function showResult(aloud) {
      if (!G.s.over || document.querySelector(".panel:not([hidden])")) return;
      const text = `${scoreText(G.s)} ${o.result ? o.result(G.s, who) : ""}`.trim();
      $("result-title").textContent = resultTitle();
      $("result-summary").textContent = text;
      $("btn-again").hidden = asked || friends.asked();
      $("btn-review").hidden = !canReview();
      lookBack();
      openPanel("panel-result");
      if (aloud) speak(`${resultTitle()} | ${text}`);
    }

    /* ---------- Where did I go wrong? ---------- */
    let review = null;         // of the game that ended at state s: { s, mine: your moves, done, big, list, at }
    const canReview = () => !!o.review && G.s.over && kind(1) === "computer";
    // Look back over the game, a move at a time, so that taps still work meanwhile.
    function lookBack() {
      if (!canReview() || (review && review.s === G.s)) return;
      const past = G.past.concat({ last: G.last }), x = review = { s: G.s, done: false, at: 0 };
      x.mine = G.past.map((p, i) => ({ s: p.s, m: past[i + 1].last, i })).filter((p) => kind(p.s.turn) === "human");
      x.mine.forEach((p, i) => { p.n = i + 1; });
      const later = (p) => G.past.slice(p.i + 1, p.i + 5).map((k, j) => ({ s: k.s, m: past[p.i + j + 2].last }));
      // First a quick look at each, then a longer one at those that seem to have cost the most.
      const ms = Math.min(250, 9000 / x.mine.length), jobs = x.mine.map((p) => () => { p.gap = o.review.gap(p.s, p.m, ms); });
      let second = false;
      const next = () => {
        if (!G || review !== x || G.s !== x.s) { if (review === x) review = null; return; }
        if (!jobs.length && !second) {
          second = true;
          x.judged = [];
          for (const p of x.mine.filter((k) => k.gap > 0).sort((a, b) => b.gap - a.gap).slice(0, 6)) jobs.push(() => x.judged.push(Object.assign({ p }, o.review.judge(p.s, p.m, who, later(p)))));
        }
        if (!jobs.length) {
          Object.assign(x, root.Judge.worst(x.judged), { done: true });
          // Shown in the order they were played, with the costliest marked.
          x.costliest = x.big && x.list.length > 1 ? x.list.reduce((a, b) => (b.gap > a.gap ? b : a)) : null;
          x.list.sort((a, b) => a.p.n - b.p.n);
          if (!$("panel-review").hidden) drawReview(true);
          return;
        }
        jobs.shift()();
        setTimeout(next, 30);
      };
      setTimeout(next, 30);
    }
    function showReview() {
      if (!canReview()) return;
      lookBack();
      openPanel("panel-review");
      drawReview(true);
    }
    function reviewIntro() {
      const n = review.list.length;
      const well = winner(G.s) === 0 ? "You played well: no big mistakes." : "No big mistakes stood out.";
      if (!n) return `${well} The computer looked at every move you made, and found nothing it would clearly have done better.`;
      if (!review.big) return `${well} ${n === 1 ? "This move" : "These two moves"} could have been a bit better.`;
      return n === 1 ? "One move cost you the most." : `These ${n === 2 ? "two" : "three"} moves cost you the most, in the order you played them.`;
    }
    function drawReview(aloud) {
      const x = review.done ? review.list[review.at] : null, n = x ? review.list.length : 0;
      $("review-intro").textContent = review.done ? reviewIntro() : "Looking back over your game. This takes a few seconds.";
      // The words "Mistake 1 of 3" say enough, and leave more room for the board.
      $("review-intro").hidden = !!x && (review.big || review.at > 0);
      $("review-move").hidden = !x;
      $("review-steps").hidden = n < 2;
      if (x) {
        $("review-count").textContent = `${review.big ? "Mistake" : "Move"} ${review.at + 1} of ${n}: your move ${x.p.n}${x === review.costliest ? ", the costliest" : ""}`;
        $("review-board").replaceChildren();
        o.review.board($("review-board"), x.p.s, x.p.m, x.best, settings);
        $("review-yours").textContent = `✗ You played ${o.place(x.p.m)}`;
        $("review-better").textContent = `✓ Better: ${o.place(x.best)}`;
        $("review-parts").replaceChildren(...written(x.parts));
        $("btn-review-prev").disabled = !review.at;
        $("btn-review-next").disabled = review.at === n - 1;
      }
      $("panel-review").scrollTop = 0;
      if (aloud) sayReview();
    }
    function sayReview() {
      const x = review.done ? review.list[review.at] : null, intro = review.done ? reviewIntro() : $("review-intro").textContent;
      speak([review.at ? "" : intro, x ? `${$("review-count").textContent}. | You played ${o.place(x.p.m)}. | ${spoken(x.parts)}` : ""].filter(Boolean).join(" | "));
    }
    function stepReview(d) {
      if (!review || !review.done || !review.list[review.at + d]) return;
      review.at += d;
      drawReview(true);
    }

    function showNew() {
      openPanel("panel-new");
      fillNames();
      $("new-warning").hidden = settings.opponent === "friend" || !G || G.s.over || !G.past.length;
      showNewParts();
    }
    const fillNames = () => [0, 1].forEach((i) => { $("name-" + i).value = names[i]; });
    function showNewParts() {
      $("new-level").hidden = settings.opponent !== "computer";
      $("level-note").textContent = o.levels[settings.level];
      $("new-names").hidden = settings.opponent !== "person";
      if (choices) choices.hidden = settings.opponent === "friend";     // chosen when starting the table
      $("btn-start").textContent = settings.opponent === "friend" ? "Next" : "Start";
    }
    function startGame() {
      if (settings.opponent === "friend") { friends.open(); return; }
      const people = settings.opponent === "person", setup = {};
      if (people) { [0, 1].forEach((i) => { names[i] = $("name-" + i).value.trim(); }); save("names", names); }
      // The game's own choices (stones, sides...), kept so that the next game can be the same.
      for (const g of choices ? choices.parentElement.querySelectorAll("#new-choices [data-setting]") : []) setup[g.dataset.setting] = settings[g.dataset.setting];
      deal(people ? [{ name: names[0] || "Player 1", kind: "human" }, { name: names[1] || "Player 2", kind: "human" }]
        : [{ name: "You", kind: "human" }, { name: COMPUTER, kind: "computer" }], settings.level, setup);
    }
    // "New game" at the end of one: another just like it. (The Menu's has all the choices.)
    function again() {
      stopSpeech();
      if (friends.online) anotherGame();
      else deal(G.players, G.level, G.setup);
    }
    function deal(players, level, setup) {
      clearTimeout(timer);
      finish = shown = null;
      // Take turns going first.
      const first = load("first", 0);
      save("first", 1 - first);
      G = {
        s: R.start(first, Object.assign({}, settings, setup)), level, setup, last: null, past: [], players,
      };
      persist();
      closePanels();
      begin();
    }
    // Start, or come back to, a game.
    function begin() {
      pick = null;
      const fresh = friends.online ? !G.n : !G.past.length;
      if (G.s.over) tell(`${resultTitle()} ${scoreText(G.s)}`, { quiet: true });
      else if (fresh) tell(`${friends.online ? `A new game with ${who(1)}. | ` : ""}${o.sides ? `${o.sides(G.s, who)} | ` : ""}${who(G.s.turn)} ${who.verb(G.s.turn, "go", "goes")} first.${kind(G.s.turn) === "human" ? ` ${words("first", who, G.s.turn)}` : ""}`);
      else tell(turnText(), { quiet: true });
      render();
      computerSoon();
    }
    // The very first time: choose how to play.
    const first = ui.firstTime({
      choices: () => [...["opponent", "level"].map((k) => document.querySelector(`#panel-new [data-setting="${k}"]`).closest(".setting")),
        $("new-names"), ...(choices ? [choices] : []), ...ui.looks()],
      button: $("btn-start"),
      help: () => ui.showHelp(o.help),
    });
    function askFirst() {
      fillNames();
      showNewParts();
      first.show();
    }
    // The game may have gone on in another window: take up the saved one. True if it had.
    function catchUp() {
      if (friends.online || load("mode", "local") === "online") return false;
      const saved = load("game", null);
      if (!saved || JSON.stringify(saved) === JSON.stringify(G)) return false;
      clearTimeout(timer);
      finish = shown = null;
      G = saved;
      closePanels();
      begin();
      return true;
    }

    /* ---------- Wiring ---------- */
    o.build($("space"), tap);
    $("message").addEventListener("click", () => { if (shown) hurry(); else speak(say); });
    $("btn-score").addEventListener("click", () => { if (G && !shown) { if (G.s.over) showResult(true); else { tell(`${scoreText(G.s)} | ${turnText()}`); } } });
    $("btn-hint").addEventListener("click", hint);
    $("btn-prev").addEventListener("click", () => step(-1));
    $("btn-next").addEventListener("click", () => step(1));
    $("btn-go").addEventListener("click", () => {
      if (shown) hurry();
      else if (G && G.s.over) { if (!(asked || friends.asked())) again(); }
      else if (myTurn() && pick !== null) play(pick);
    });
    $("btn-menu").addEventListener("click", () => {
      const st = load("stats", { games: 0, won: 0 });
      $("menu-stats").textContent = st.games ? `Against the computer: ${st.games} game${st.games === 1 ? "" : "s"}, ${st.won} won.` : "";
      $("btn-back").disabled = !canTakeBack();
      $("btn-back").hidden = !canTakeBack();
      openPanel("panel-menu");
    });
    $("btn-new").addEventListener("click", () => { if (friends.online) friends.askLeave(); else showNew(); });
    $("btn-friends").addEventListener("click", () => friends.open());
    $("btn-why").addEventListener("click", () => { if (lessonNow()) showWhy(); });
    $("message").parentElement.addEventListener("scroll", moreWords);
    $("btn-why-again").addEventListener("click", sayWhy);
    $("btn-review").addEventListener("click", showReview);
    $("btn-review-say").addEventListener("click", sayReview);
    $("btn-review-prev").addEventListener("click", () => stepReview(-1));
    $("btn-review-next").addEventListener("click", () => stepReview(1));
    $("btn-review-close").addEventListener("click", () => { stopSpeech(); closePanels(); showResult(false); });
    $("btn-again").addEventListener("click", again);
    $("btn-start").addEventListener("click", startGame);
    $("btn-back").addEventListener("click", takeBack);
    $("btn-help").addEventListener("click", () => ui.showHelp(o.help));
    for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", () => { stopSpeech(); closePanels(); if (!G && !friends.online) askFirst(); });
    ui.wireChoices((key) => {
      showNewParts();
      // A hint, or what a move does, may be on the screen.
      if (key === "real" && myTurn()) { pick = lesson = null; tell(turnText(), { quiet: true }); }
      render();
    });
    ui.initVoices($("voice-select"), $("btn-test-voice"), "It's your turn.");
    document.addEventListener("visibilitychange", () => { if (!document.hidden) catchUp(); });
    for (const e of ["focus", "pageshow"]) root.addEventListener(e, catchUp);

    root.addEventListener("resize", () => { if (G) renderMessage(); });

    ui.applySettings();
    ui.registerServiceWorker();
    const withFriend = friends.start();
    friendsMenu();
    G = load(withFriend ? "game-online" : "game", null);
    if (G) begin();
    else if (withFriend) friends.connecting();
    friends.invited();
    // The very first time, unless you came to join a friend: choose how to play, then start.
    if (!withFriend && !G && $("panel-friends").hidden) askFirst();
    return { ui, render, get game() { return G; } };
  }
  /* A square board with its rows and columns numbered along the edges, as big as fits in space.
     Gives { show(on): show or hide the numbers; mark(at, from): light up the numbers of a square,
     and outline those of the one a piece comes from (null: none) }. size: squares a side. */
  function numbered(space, board, size) {
    const frame = document.createElement("div"), numbers = [];
    frame.className = "frame";
    for (const name of ["rows", "cols"]) {
      const strip = document.createElement("div");
      strip.className = `nums ${name}`;
      strip.setAttribute("aria-hidden", "true");       // each square says its own place
      numbers.push(Array.from({ length: size }, (_, k) => { const n = document.createElement("span"); n.textContent = k + 1; return n; }));
      strip.append(...numbers[numbers.length - 1]);
      frame.append(strip);
    }
    frame.append(board);
    space.append(frame);
    const fit = () => {
      const side = Math.min(space.clientWidth, space.clientHeight) - 6;
      const strip = frame.classList.contains("nonums") ? 0 : Math.round(Math.max(24, side * 0.055));
      frame.style.setProperty("--g", strip + "px");
      frame.style.setProperty("--b", Math.floor(side - strip) + "px");
    };
    new ResizeObserver(fit).observe(space);
    fit();
    const line = (at, i) => (at === null || at === undefined ? -1 : i ? at % size : Math.floor(at / size));
    return {
      show(on) { if (frame.classList.contains("nonums") === on) { frame.classList.toggle("nonums"); fit(); } },
      mark(at, from) {
        numbers.forEach((list, i) => list.forEach((n, k) => {
          n.classList.toggle("here", k === line(at, i));
          n.classList.toggle("from", k === line(from, i) && k !== line(at, i));
        }));
      },
    };
  }

  root.Duel = { create, numbered };
})(this);
