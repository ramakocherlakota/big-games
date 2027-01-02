/* Crack the Code: the screen. On your own, against the computer (Rose), or with a friend on
   another device (../shared/friends.js, server/poker). The rules, and what each player may
   see, are in engine.js: the screen only ever draws a view of the table (V). */
(function () {
  "use strict";
  const C = window.CodeGame;
  const COMPUTER = "Rose";
  const $ = (id) => document.getElementById(id);

  const NAMES = ["circle", "square", "triangle", "heart", "star", "club", "cross", "moon"];
  const PATHS = [
    '<circle cx="50" cy="50" r="42"/>',
    '<rect x="10" y="10" width="80" height="80"/>',
    '<path d="M50 6L96 90H4Z"/>',
    '<path d="M50 92C18 66 5 50 5 31C5 17 16 8 28 8C38 8 46 14 50 23C54 14 62 8 72 8C84 8 95 17 95 31C95 50 82 66 50 92Z"/>',
    '<path d="M50 3L62 37L98 38L69 60L79 95L50 74L21 95L31 60L2 38L38 37Z"/>',
    '<path d="M50 4A22 22 0 0 1 69 38A22 22 0 1 1 56 68Q57 84 68 95H32Q43 84 44 68A22 22 0 1 1 31 38A22 22 0 0 1 50 4Z"/>',
    '<path d="M35 5H65V35H95V65H65V95H35V65H5V35H35Z"/>',
    '<path d="M62 4A46 46 0 1 0 94 72A38 38 0 0 1 62 4Z"/>',
  ];
  const shape = (k) => `<svg class="sh sh${k}" viewBox="0 0 100 100" aria-hidden="true">${PATHS[k]}</svg>`;
  const codeHtml = (code) => `<span class="code">${code.map((k) => `<i>${shape(k)}</i>`).join("")}</span>`;
  const say = (code) => code.map((k) => NAMES[k]).join(", ");
  const count = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  // An answer in words, for the message box and for speech.
  function answer(c, spaces) {
    if (c[0] === spaces) return "That's the code!";
    if (!c[0] && !c[1]) return "None of those shapes are in the code.";
    if (!c[0]) return `${c[1]} right ${c[1] === 1 ? "shape" : "shapes"}, but in the wrong place.`;
    return `${c[0]} in the right place${c[1] ? `, and ${c[1]} in the wrong place` : ""}.`;
  }

  const HELP = "Work out a secret code: a row of shapes, in the right order. " +
    "To make a guess, tap the shapes one after another. They go into the places from left to right. To change one, tap its place, then another shape. When every place is full, tap the green button. " +
    "Each guess gets an answer. The green box with a check mark says how many shapes are exactly right: the right shape in the right place. " +
    "The dashed box with arrows says how many more are in the code, but in another place. It doesn't say which ones. " +
    "For example, if the code is circle, star, heart, moon, and you guess circle, heart, square, square, one is in the right place, the circle, and one is in the wrong place, the heart. " +
    "A shape can come more than once, unless you choose otherwise. If you guess two circles and the code has only one, only one of them counts. " +
    "On your own, you work out the computer's code. " +
    "Against the computer or a friend, you each choose a secret code, then take turns guessing the other one's. Whoever cracks the code first wins. If the player who went first cracks it, the other gets one last guess, and if that's right too, it's a tie. " +
    "Tap a guess to hear it again. " +
    "Tap Hint for a guess that fits all the answers so far, and to hear how many codes are still possible. To play without hints, tap Menu, then No hints. " +
    "To choose how many places and shapes there are, tap Menu, then Start a new game. " +
    "To play with a friend on their own phone, tablet or computer, tap Menu, then Play with a friend. " +
    "A tip: write nothing down. Every guess and its answer stay on the screen.";

  const ui = window.CardUI.create({ prefix: "code.v1.", defaults: { mode: "solo", level: "easy", spaces: 4, shapes: 6, repeats: true, tries: 10, check: false } });
  const { settings, load, save, speak, stopSpeech, openPanel, closePanels } = ui;
  const friendsChoices = $("new-choices").cloneNode(true);
  friendsChoices.id = "friends-choices";
  const friends = window.Friends.create({
    ui, game: "code", title: "Crack the Code",
    note: "There's no hurry: guesses have no time limit, and the game is kept for two weeks. Close it whenever you like, and it's here when you come back.",
    choices: friendsChoices,
    options: () => ({ spaces: settings.spaces, shapes: settings.shapes, repeats: settings.repeats }),
    about: (o) => `The codes have ${o.spaces} places and ${o.shapes} shapes. ${o.repeats ? "A shape can come more than once." : "The shapes are all different."}`,
    onSwitch() { clearTimeout(timer); V = T = null; draft = []; sending = asked = false; friendsMenu(); },
    onFrames(frames) { sending = false; show(frames[frames.length - 1].view); },
    onChange() { render(); },
    onNotice(text) { if (text) tell(text); },
    onError(text) { sending = asked = false; tell(text); render(); },
  });

  let T = null;               // the table, when it's on this device; T.level is the computer's
  let V = null;               // what you may see of it
  let draft = [], at = 0;     // the code being made (null: an empty place), and the place chosen
  let tab = 0;                // whose guesses are listed
  let message = "", spoken = "";
  let timer = null, sending = false, asked = false;

  const mine = () => !!V && !sending && !friends.offline() && (V.phase === "set" ? !V.set[0] : V.phase === "play" && V.turn === 0);
  const making = () => !!V && (V.phase === "set" ? !V.set[0] : V.phase === "play");
  const full = () => draft.every((x) => x !== null);
  const other = () => V.names[1];
  const persist = () => { if (T) save("game", T); };

  /* ---------- Words ---------- */
  function tell(text, x) {
    message = text;
    spoken = (x && x.say) || text;
    if (!(x && x.quiet)) speak(spoken);
    renderMessage();
  }
  function renderMessage() {
    $("message").textContent = message.replace(/\s*\|\s*/g, " ");
    fit($("message"));
  }
  // Smaller words, if there are too many for the box.
  function fit(box) {
    box.style.fontSize = "";
    let size = parseFloat(getComputedStyle(box).fontSize);
    while (box.scrollHeight > box.clientHeight && size > 15) box.style.fontSize = --size + "px";
  }
  function turnText() {
    if (V.phase === "set") return V.set[0] ? `Waiting for ${other()} to choose a secret code.` : `Choose a secret code for ${other()} to work out.`;
    if (V.solo) {
      const left = V.o.tries - V.guesses[0].length;
      return !V.o.tries ? "Make a guess." : left === 1 ? "This is your last guess." : `You have ${left} guesses${V.guesses[0].length ? " left" : ""}.`;
    }
    const last = V.turn !== V.first && done(V.first);
    if (V.turn === 0) return last ? `${other()} has cracked your code. This is your last guess!` : "Your turn to guess.";
    return last ? `${other()} gets one last guess.` : `${other()}'s turn.`;
  }
  const done = (i) => { const g = V.guesses[i]; return g.length > 0 && g[g.length - 1].c[0] === V.o.spaces; };

  /* ---------- Something has happened: V is the table before it, v after ---------- */
  function show(v) {
    const was = V && V.gameNo === v.gameNo && V.solo === v.solo ? V : null;
    V = v;
    if (!was || draft.length !== v.o.spaces || (was.phase === "set" && !was.set[0] && v.set[0]) || v.guesses[0].length > was.guesses[0].length) clear();
    if (!was) {
      asked = false;
      tab = 0;
      if (friends.online && v.phase === "set") closePanels();
      const fresh = !v.guesses[0].length && !v.guesses[1].length;
      if (v.phase === "over") tell(`${title()} ${summary()}`, { quiet: true });
      else tell(`${fresh && v.solo ? `Work out the code: ${v.o.spaces} places, ${v.o.shapes} shapes. | ` : ""}${turnText()}`, { quiet: !fresh });
    } else {
      const parts = [], yours = v.guesses[0].length > was.guesses[0].length, theirs = v.guesses[1].length > was.guesses[1].length;
      if (yours) { const g = v.guesses[0][v.guesses[0].length - 1]; parts.push(answer(g.c, v.o.spaces)); tab = 0; }
      if (theirs) {
        const g = v.guesses[1][v.guesses[1].length - 1];
        parts.push(g.c[0] === v.o.spaces ? `${other()} cracked your code!` : `${other()} guessed: ${answer(g.c, v.o.spaces).replace(/^None of those shapes are in the/, "no shapes from your")}`);
      }
      if (was.phase === "set" && v.phase === "play") parts.push("Both codes are ready.");
      if (!parts.length && JSON.stringify(was) === JSON.stringify(v)) { render(); return; }     // only the connection came back
      if (v.phase !== "over") parts.push(turnText());
      tell(parts.join(" | "), { quiet: !settings.autoSpeak });
    }
    render(true);
    clearTimeout(timer);
    if (v.phase === "over") {
      if (was) { if (!friends.online) tally(); timer = setTimeout(() => showResult(true), pause()); }
    } else computerSoon();
  }
  // Time to hear, or read, what just happened.
  const pause = () => (settings.silent || !settings.autoSpeak ? 2200 : 4200);

  function act(a) {
    if (friends.online) { sending = true; friends.act(a); render(); return; }
    C.act(T, 0, a);
    persist();
    show(C.view(T, 0));
  }
  function computerSoon() {
    if (friends.online || V.solo || V.phase !== "play" || V.turn !== 1) return;
    timer = setTimeout(() => {
      if (catchUp()) return;
      C.act(T, 1, { type: "guess", code: C.choose(T.o, T.guesses[1], T.level) });
      persist();
      show(C.view(T, 0));
    }, V.guesses[0].length ? pause() : 1800);
  }

  /* ---------- Drawing ---------- */
  function render(scroll) {
    if (!V) return;
    const n = V.guesses, set = V.phase === "set";
    $("btn-score").innerHTML = "";
    if (V.solo) {
      const k = n[0].length;
      $("btn-score").textContent = V.phase === "over" || !V.o.tries ? count(k, "guess", "guesses") : `Guess ${k + 1} of ${V.o.tries}`;
    } else {
      const s = document.createElement("span");
      s.className = "scores";
      [0, 1].forEach((i) => {
        const w = document.createElement("span"), x = document.createElement("span");
        w.className = "who"; x.className = "n";
        w.textContent = (V.phase === "play" && V.turn === i ? "▸ " : "") + (i ? other() : "You");
        x.textContent = n[i].length;
        s.append(w, x);
      });
      $("btn-score").append(s);
      $("btn-score").setAttribute("aria-label", scoreText());
    }
    if (V.solo) $("btn-score").removeAttribute("aria-label");
    // Picking a secret code for you isn't a hint, so that stays with No hints.
    $("btn-hint").classList.toggle("hint-part", !set);
    $("hint-word").textContent = set ? "Pick" : "Hint";
    $("btn-hint").setAttribute("aria-label", set ? "Pick a code for me" : "Hint");
    $("tabs").hidden = V.solo || set;
    [0, 1].forEach((i) => {
      $("tab-" + i).textContent = i ? `${other()}'s guesses` : "Your guesses";
      $("tab-" + i).setAttribute("aria-pressed", String(tab === i));
    });
    renderList(scroll);
    renderMaker();
    renderMessage();
  }
  function secretRow(label, code) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "guess secret";
    b.innerHTML = `<span class="no"></span>${codeHtml(code)}`;
    b.firstChild.textContent = label;
    b.setAttribute("aria-label", `${label}: ${say(code)}`);
    b.dataset.hold = `${label}\n${say(code)}`;
    b.addEventListener("click", () => tell(`${label}: ${say(code)}.`));
    return b;
  }
  function renderList(scroll) {
    const list = $("list"), rows = [];
    const theirs = tab === 1, all = V.guesses[tab];
    if (V.phase === "set" ? V.set[0] : theirs) rows.push(secretRow("Your secret", V.codes[0]));
    all.forEach((x, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "guess" + (V.o.spaces > 4 ? " long" : "") + (i === all.length - 1 ? " new" : "");
      const box = (cls, mark, k) => `<span class="ans ${cls}${k ? "" : " zero"}">${mark}${k}</span>`;
      b.innerHTML = `<span class="no">${i + 1}</span>${codeHtml(x.g)}${box("right", "✓", x.c[0])}${box("near", "↔", x.c[1])}`;
      const words = `Guess ${i + 1}: ${say(x.g)}. | ${answer(x.c, V.o.spaces)}`;
      b.setAttribute("aria-label", words.replace("| ", ""));
      b.dataset.hold = `${i + 1}. ${say(x.g)}\n✓ ${x.c[0]} right place\n↔ ${x.c[1]} wrong place`;
      b.addEventListener("click", () => tell(words));
      rows.push(b);
    });
    if (!theirs && V.phase === "over" && !done(0)) rows.push(secretRow("The code was", V.codes[1]));
    if (!rows.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = V.phase === "set" ? `Make a code that ${other()} will have to work out. Tap the shapes below.`
        : theirs ? `${other()} hasn't guessed yet.` : `Tap ${V.o.spaces} shapes below to make a guess.${V.o.repeats ? " A shape can come more than once." : " They're all different."}`;
      rows.push(p);
    }
    list.replaceChildren(...rows);
    if (scroll || theirs) list.scrollTop = list.scrollHeight;
  }
  function renderMaker() {
    const on = making();
    document.querySelector(".maker").hidden = !on;
    if (on) {
      $("slots").replaceChildren(...draft.map((k, i) => {
        const b = document.createElement("button");
        b.type = "button";
        if (i === at) b.className = "on";
        if (k === null) b.textContent = i + 1; else b.innerHTML = shape(k);
        b.setAttribute("aria-label", `Place ${i + 1}, ${k === null ? "empty" : NAMES[k]}${i === at ? ", chosen" : ""}`);
        b.dataset.hold = `Place ${i + 1}\n${k === null ? "empty" : NAMES[k]}`;
        b.addEventListener("click", () => { at = i; heard(`Place ${i + 1}${k === null ? "" : `, ${NAMES[k]}`}.`); renderMaker(); });
        return b;
      }));
      $("palette").dataset.n = V.o.shapes;
      $("palette").replaceChildren(...Array.from({ length: V.o.shapes }, (_, k) => {
        const b = document.createElement("button");
        b.type = "button";
        b.innerHTML = shape(k);
        if (!V.o.repeats && draft.includes(k)) b.className = "used";
        b.setAttribute("aria-label", NAMES[k]);
        b.addEventListener("click", () => put(k));
        return b;
      }));
    }
    const go = $("btn-go"), ready = mine() && full(), waiting = asked || friends.asked();
    $("btn-erase").hidden = !on;
    go.className = "act" + (ready || (V.phase === "over" && !waiting) ? " go" : " info");
    go.setAttribute("aria-disabled", String(!ready && !(V.phase === "over" && !waiting)));
    go.textContent = V.phase === "over" ? (waiting ? friends.waiting() : "New game")
      : friends.offline() ? "Reconnecting…" : sending ? "Sending…"
      : V.phase === "set" ? (V.set[0] ? friends.waiting() : full() ? "Use this code" : "Fill every place")
      : V.turn === 1 ? (friends.online ? friends.waiting() : `${COMPUTER} is thinking…`) : full() ? "Guess" : "Fill every place";
    fit(go);
  }

  /* ---------- Making a code ---------- */
  function clear() { draft = new Array(V.o.spaces).fill(null); at = 0; }
  const heard = (text) => { if (settings.speakCards) speak(text); };
  function put(k) {
    if (!V.o.repeats) { const i = draft.indexOf(k); if (i >= 0) draft[i] = null; }     // it moves here
    draft[at] = k;
    const placed = at;
    const next = [...draft.keys()].map((i) => (at + 1 + i) % draft.length).find((i) => draft[i] === null);
    if (next !== undefined) at = next;
    let text = `${NAMES[k]}${next === undefined ? ". | " + say(draft) : `, place ${placed + 1}`}.`;
    text = text[0].toUpperCase() + text.slice(1);
    const bad = full() && V.phase === "play" && settings.check ? C.clash(V.guesses[0], draft) : -1;
    if (bad >= 0) tell(`That can't be the code. It doesn't fit the answer to guess ${bad + 1}.`, { quiet: !settings.speakCards });
    else heard(text);
    renderMaker();
  }
  function erase() {
    if (!making()) return;
    // The place chosen, or else the last one filled in.
    let i = draft[at] !== null ? at : at - 1;
    while (i >= 0 && draft[i] === null) i--;
    if (i < 0) i = draft.reduce((x, d, j) => (d === null ? x : j), -1);
    if (i < 0) { heard("There's nothing to erase."); return; }
    heard(`Erased the ${NAMES[draft[i]]}.`);
    draft[i] = null;
    at = i;
    renderMaker();
  }
  function go() {
    if (!V || catchUp()) return;
    if (V.phase === "over") { if (!(asked || friends.asked())) again(); return; }
    if (!mine()) return;
    if (!full()) { tell(`Fill every place first. ${count(draft.filter((x) => x === null).length, "place is", "places are")} still empty.`); return; }
    act({ type: V.phase === "set" ? "set" : "guess", code: draft.slice() });
  }
  function hint() {
    if (!V || catchUp()) return;
    if (V.phase === "over") { tell("The game is over."); return; }
    if (!making()) { tell(turnText()); return; }
    if (V.phase === "set") {
      draft = C.randomCode(V.o);
      tell(`How about ${say(draft)}?`);
    } else {
      const h = C.hint(V.o, V.guesses[0]);
      draft = h.code.slice();
      const all = h.count.toLocaleString("en-US");
      tell(!V.guesses[0].length ? `There are ${all} codes it could be. This is a good first guess: ${say(draft)}.`
        : h.count === 1 ? `Only one code fits all the answers: ${say(draft)}!`
        : `${all} codes fit all the answers so far. This is one of them: ${say(draft)}.`);
    }
    at = draft.length - 1;
    renderMaker();
  }

  /* ---------- The end ---------- */
  function title() {
    if (V.solo) return V.winner === 0 ? "You cracked it!" : "Out of guesses!";
    return V.winner === null ? "It's a tie!" : V.winner === 0 ? "You win!" : `${other()} wins!`;
  }
  function summary() {
    const n = V.guesses.map((g) => count(g.length, "guess", "guesses"));
    if (V.solo) return V.winner === 0 ? `It took you ${n[0]}.` : `The code was ${say(V.codes[1])}.`;
    return V.winner === null ? `You both cracked the code in ${n[0]}.`
      : V.winner === 0 ? `You cracked ${other()}'s code in ${n[0]}.` : `${other()} cracked your code in ${n[1]}. ${other()}'s code was ${say(V.codes[1])}.`;
  }
  const scoreText = () => `You've made ${count(V.guesses[0].length, "guess", "guesses")}, and ${other()} has made ${V.guesses[1].length}.`;
  function tally() {
    const st = load("stats", { solo: 0, cracked: 0, took: 0, games: 0, won: 0 });
    if (V.solo) { st.solo++; if (V.winner === 0) { st.cracked++; st.took += V.guesses[0].length; } } else { st.games++; if (V.winner === 0) st.won++; }
    save("stats", st);
  }
  function showResult(aloud) {
    if (V.phase !== "over" || document.querySelector(".panel:not([hidden])")) return;
    $("result-title").textContent = title();
    $("result-summary").textContent = summary();
    const box = document.createElement("div");
    box.className = "shown-code";
    box.innerHTML = `<span></span>${codeHtml(V.codes[1])}`;
    box.firstChild.textContent = V.solo ? "The code" : `${other()}'s code`;
    $("result-codes").replaceChildren(box);
    $("btn-again").hidden = asked || friends.asked();
    openPanel("panel-result");
    if (aloud) speak(`${title()} | ${summary()}`);
  }

  /* ---------- New games ---------- */
  // "New game" at the end of one: another just like it. (The Menu's has all the choices.)
  function again() {
    stopSpeech();
    if (friends.online) {
      asked = true;
      closePanels();
      friends.next();
      render();
    } else deal(T.solo, T.o, T.level);
  }
  function showNew() {
    openPanel("panel-new");
    $("new-warning").hidden = !T || T.phase === "over" || !(T.guesses[0].length || T.codes[0]);
    newParts();
  }
  function newParts() {
    const m = settings.mode;
    $("mode-note").textContent = m === "solo" ? "You work out the computer's secret code." : "You each have a secret code, and take turns guessing.";
    $("new-level").hidden = m !== "computer";
    $("new-tries").hidden = m !== "solo";
    $("new-choices").hidden = m === "friend";         // chosen when starting the table
    for (const p of document.querySelectorAll(".must-repeat")) p.hidden = settings.spaces <= settings.shapes || settings.repeats;
    $("btn-start").textContent = m === "friend" ? "Next" : "Start";
  }
  function startGame() {
    if (settings.mode === "friend") { friends.open(); return; }
    deal(settings.mode === "solo", settings, settings.level);
  }
  function deal(solo, setup, level) {
    clearTimeout(timer);
    const first = load("first", 0);
    T = C.newTable(["You", COMPUTER], setup, solo);
    T.level = level;
    if (!solo) { T.first = 1 - first; save("first", 1 - first); }      // take turns going first
    C.startGame(T);
    T.gameNo = Date.now();
    if (!solo) C.act(T, 1, { type: "set", code: C.randomCode(T.o) });
    persist();
    closePanels();
    V = null;
    show(C.view(T, 0));
  }
  // The very first time: choose how to play.
  const first = ui.firstTime({
    choices: () => [...["mode", "level", "tries"].map((k) => document.querySelector(`#panel-new [data-setting="${k}"]`).closest(".setting")), $("new-choices"), ...ui.looks()],
    button: $("btn-start"),
    help: () => ui.showHelp(HELP),
  });
  function askFirst() {
    newParts();
    first.show();
  }
  // The game may have gone on in another window: take up the saved one. True if it had.
  function catchUp() {
    if (friends.online || load("mode", "local") === "online") return false;
    const saved = load("game", null);
    if (!saved || JSON.stringify(saved) === JSON.stringify(T)) return false;
    clearTimeout(timer);
    T = saved;
    V = null;
    closePanels();
    show(C.view(T, 0));
    return true;
  }
  function friendsMenu() {
    $("btn-new").textContent = friends.online ? "Leave the game with your friend" : "Start a new game";
    $("btn-friends").textContent = friends.online ? "👥 Your table with your friend" : "👥 Play with a friend";
  }

  /* ---------- Wiring ---------- */
  $("message").addEventListener("click", () => speak(spoken));
  $("btn-score").addEventListener("click", () => { if (!V) return; if (V.phase === "over") showResult(true); else tell(`${V.solo ? "" : scoreText() + " | "}${turnText()}`); });
  $("btn-hint").addEventListener("click", hint);
  $("btn-erase").addEventListener("click", erase);
  $("btn-go").addEventListener("click", go);
  [0, 1].forEach((i) => $("tab-" + i).addEventListener("click", () => { tab = i; render(true); }));
  $("btn-menu").addEventListener("click", () => {
    const st = load("stats", {}), out = [];
    if (st.solo) out.push(`On your own: ${st.cracked} of ${count(st.solo, "code")} cracked${st.cracked ? `, in ${(st.took / st.cracked).toFixed(1)} guesses on average` : ""}.`);
    if (st.games) out.push(`Against the computer: ${count(st.games, "game")}, ${st.won} won.`);
    $("menu-stats").textContent = out.join(" ");
    openPanel("panel-menu");
  });
  $("btn-new").addEventListener("click", () => { if (friends.online) friends.askLeave(); else showNew(); });
  $("btn-friends").addEventListener("click", () => friends.open());
  $("btn-again").addEventListener("click", again);
  $("btn-start").addEventListener("click", startGame);
  $("btn-help").addEventListener("click", () => ui.showHelp(HELP));
  for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", () => { stopSpeech(); closePanels(); if (!V && !friends.online) askFirst(); });
  ui.wireChoices(() => { newParts(); render(); });
  ui.initVoices($("voice-select"), $("btn-test-voice"), "It's your turn.");
  document.addEventListener("visibilitychange", () => { if (!document.hidden) catchUp(); });
  for (const e of ["focus", "pageshow"]) window.addEventListener(e, catchUp);
  window.addEventListener("resize", () => { if (V) renderMessage(); });

  ui.applySettings();
  ui.registerServiceWorker();
  const withFriend = friends.start();
  friendsMenu();
  newParts();
  if (withFriend) friends.connecting();
  else {
    T = load("game", null);
    if (T) show(C.view(T, 0));
  }
  friends.invited();
  if (!withFriend && !V && $("panel-friends").hidden) askFirst();
  window.__code = { get table() { return T; }, get view() { return V; } };
})();
