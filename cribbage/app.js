/* Cribbage against the computer or with a friend, built for low vision.
   Rules and computer strategy are in engine.js; shared pieces (speech, cards,
   panels, settings) are in ../shared. This file is the table, turn flow, the
   counting screen and the pegboard. Progress is kept in localStorage.

   A game with a friend runs on the server (../shared/friends.js, server/poker), which
   sends the table as you may see it after each move (view.js). There, as here, you are
   player 0. The words differ: the computer calls itself "I", a friend goes by name. */
(function () {
  "use strict";
  const K = window.Cribbage;
  const Cards = window.Cards;
  const ui = window.CardUI.create({ prefix: "cribbage.v1.", defaults: { level: "medium" } });
  const { settings, load, save, speak, stopSpeech, cardEl, showZoom, openPanel, closePanels } = ui;

  const YOU = 0, CPU = 1;          // CPU: the other player, whoever that is
  const stats = Object.assign({ games: 0, won: 0 }, load("stats", {}));
  let game = load("game", null);   // { st: engine state, msg, log: this game's messages, showing: step on screen }
  let selected = [];               // cards chosen (two for the crib, or one to play)
  let cpuTimer = null;
  let cpuDelay = 1300;             // pause before the computer moves, so you can follow along

  // With a friend:
  let sending = false;             // a move sent, waiting for the server
  let asked = false;               // you've asked for the next deal
  let queue = [], queueTimer = null, nextShow = 0;    // moves still to be shown, one at a time
  const friends = window.Friends.create({
    ui, game: "cribbage", title: "Cribbage",
    note: "Each move has two minutes. If time runs out, the computer plays that move for you.",
    onSwitch() { clearTimeout(cpuTimer); game = null; queue = []; selected = []; sending = asked = false; save("game-online", null); applySettings(); },
    onFrames, onChange() { if (game) renderActions(); },
    onNotice(text) { if (text && game) { setMessage(text); speakIf(text); } },
    onError(text) { sending = asked = false; if (game) { setMessage(text); speak(text); render(); } },
  });

  const $ = (id) => document.getElementById(id);
  const st = () => game.st;
  const name = Cards.cardName;
  const short = Cards.shortName;
  const list = Cards.list;
  const plural = Cards.plural;
  const persist = () => save(friends.online ? "game-online" : "game", game);
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  // The other player: "I", or a friend's name.
  const them = () => st().names[CPU];
  const They = () => (friends.online ? them() : "I");
  const Me = () => (friends.online ? them() : "Me");
  const their = () => (friends.online ? `${them()}'s` : "my");
  const have = () => (friends.online ? "has" : "have");
  const cribOwner = () => (st().dealer === YOU ? "your" : their());
  /* The scores to show. With a friend the hands are already counted when you start going
     through them, so the score goes up hand by hand as you do. */
  const counted = () => {
    const s = st();
    if (!friends.online || !s.show) return null;
    return game.step < 0 ? beforeCount() : s.show.steps[game.step];
  };
  // The scores when the last card was played, before any hand was counted (step -1).
  function beforeCount() {
    const first = st().show.steps[0], pts = K.playSummary(st()).players;
    const now = first.scores.map((x, p) => (p === first.player && first.result.total ? first.prev[p] : x));
    return { scores: now, prev: now.map((x, p) => x - pts[p].last) };
  }
  const scores = () => (counted() || st()).scores;
  const prev = () => (counted() || st()).prev;
  const scoreLine = () => `You have ${scores()[YOU]}, ${They()} ${have()} ${scores()[CPU]}.`;
  const countOver = () => (friends.online ? !st().show || game.step >= st().show.steps.length - 1 : true);
  const isAsked = () => friends.online && (asked || friends.asked());

  function speakIf(text) { if (settings.autoSpeak) speak(text); }
  // Things she asked for: spoken normally, shown in the message box when silent.
  function tell(text) {
    if (settings.silent) setMessage(text.replace(/\s*\|\s*/g, " "));
    else speak(text);
  }

  // ---------- Game flow ----------
  function newGame() {
    clearTimeout(cpuTimer);
    clearTimeout(playTimer);
    // The computer deals first, so you have the first count and the first look at the cards.
    game = { st: K.newGame(2, CPU), msg: "", log: [], showing: null };
    closePanels();
    startDeal();
  }

  function startDeal() {
    const s = st();
    // The computer puts its cards in the crib straight away.
    K.discard(s, CPU, K.chooseDiscard(s.hands[CPU], s.dealer === CPU, settings.level, []));
    s.events = [];
    selected = [];
    game.showing = null;
    announceDeal();
  }
  function announceDeal() {
    const dealt = st().dealer === CPU ? `${They()} dealt` : "You dealt";
    setMessage(`New deal. ${dealt}. Choose 2 cards for ${cribOwner()} crib.`);
    persist();
    render();
    speakIf(`New deal. ${dealt}. Choose 2 cards to put in ${cribOwner()} crib.`);
  }

  function putInCrib() {
    if (st().phase !== "discard" || selected.length !== 2) return;
    if (st().discarded[YOU]) return;
    if (friends.online) { send({ type: "discard", cards: selected.slice() }); return; }
    K.discard(st(), YOU, selected.slice());
    selected = [];
    afterAction();
  }

  function playSelected() {
    const s = st();
    if (s.phase !== "peg" || s.peg.turn !== YOU || selected.length !== 1) return;
    if (!K.legalPlays(s, YOU).includes(selected[0])) return;
    if (friends.online) { send({ type: "play", card: selected[0] }); return; }
    K.play(s, YOU, selected[0]);
    selected = [];
    afterAction();
  }

  function sayGo() {
    if (!K.mustGo(st(), YOU)) return;
    if (friends.online) { send({ type: "go" }); return; }
    K.go(st(), YOU);
    afterAction();
  }

  /* ----- With a friend ----- */
  function send(move) {
    if (sending) return;
    sending = true;
    friends.act(move);
    renderActions();
  }
  function onFrames(frames, o) {
    if (o.reset) {
      queue = [];
      const v = frames[frames.length - 1].view, s = game && st();
      const same = s && s.gameNo === v.gameNo && s.handNo === v.handNo;
      const msg = same && JSON.stringify(s) === JSON.stringify(v) ? game.msg : "";     // nothing new
      sending = false;
      asked = friends.asked();
      game = { online: true, st: v, msg, log: s && s.gameNo === v.gameNo ? game.log : [], showing: null, step: same && s.show ? game.step : -1 };
      if (!same) closePanels();
      begin();
      return;
    }
    queue.push(...frames);
    showNextFrame();
  }
  function showNextFrame() {
    clearTimeout(queueTimer);
    if (!queue.length) return;
    // A new deal waits until you've gone through the count of the last one.
    if (queue[0].events[0].type === "deal" && game && ["show", "over"].includes(st().phase) && !isAsked()) return;
    const wait = nextShow - Date.now();
    if (wait > 0) { queueTimer = setTimeout(showNextFrame, wait); return; }
    const f = queue.shift();
    const before = game && st().phase;
    sending = false;
    if (!game || f.view.gameNo !== st().gameNo) game = { online: true, log: [], msg: "" };
    Object.assign(game, { st: f.view });
    // Keep the cards you've chosen while your friend makes a choice.
    selected = before === f.view.phase ? selected.filter((c) => handCards().includes(c)) : [];
    if (f.events[0].type === "deal") newDealFromServer();
    else afterAction(f.events);
    nextShow = Date.now() + (settings.silent || !settings.autoSpeak ? cpuDelay : cpuDelay * 2);
    showNextFrame();
  }
  function newDealFromServer() {
    asked = false;
    selected = [];
    game.showing = null;
    game.step = 0;
    closePanels();
    announceDeal();
  }
  // The next deal, or another game.
  function askNext() {
    asked = true;
    closePanels();
    stopSpeech();
    if (queue.length) showNextFrame();
    else friends.next();
    if (isAsked()) render();
  }

  function cpuAct() {
    if (friends.online) return;
    const s = st();
    // Wait while the earlier messages are being read, so the screen doesn't change.
    if (!$("panel-log").hidden) { scheduleCpu(); return; }
    if (s.phase !== "peg" || s.peg.turn !== CPU) return;
    if (K.mustGo(s, CPU)) K.go(s, CPU);
    else K.play(s, CPU, K.choosePlay(s, CPU, settings.level));
    afterAction();
  }

  function scheduleCpu() {
    clearTimeout(cpuTimer);
    cpuTimer = setTimeout(cpuAct, cpuDelay);
  }

  // After any move: describe what happened, then carry on (computer's turn,
  // counting the hands, or the end of the game).
  function afterAction(events) {
    const s = st();
    const told = narrate(events || s.events.splice(0));
    const { prompt, promptSay } = whatNow();
    if (friends.online && s.show) { game.step = -1; game.showing = null; }
    setMessage((told.show + prompt).trim());
    persist();
    render();
    if (playJustEnded()) { speakIf(told.say); playEndSoon(); return; }
    speakIf((told.say + promptSay).trim());
    if (s.phase === "peg" && s.peg.turn === CPU) scheduleCpu();
  }

  // ---------- The end of the play ----------
  /* The last card has been played, and you haven't gone on from there yet: to the
     hands, or to the result if the play ended the game. */
  function playJustEnded() {
    const s = st();
    if (s.show) return friends.online ? game.step < 0 : s.show.next === 0;
    return s.phase === "over" && !game.counted;
  }
  let playTimer = null;
  const LOOK_MS = 2500, LOOK_MAX_MS = 10000;
  // First a look at the table, until what's being said has been said.
  function playEndSoon() {
    clearTimeout(playTimer);
    const from = Date.now(), synth = window.speechSynthesis;
    let quiet = from;
    const check = () => {
      if (!game || !playJustEnded()) return;
      const now = Date.now();
      if (synth && (synth.speaking || synth.pending)) quiet = now;
      const open = document.querySelector(".panel:not([hidden])");
      if (!open && now - from >= Math.min(LOOK_MS, cpuDelay * 2) && (now - quiet >= 700 || now - from > LOOK_MAX_MS)) afterPlay(true);
      else playTimer = setTimeout(check, 200);
    };
    playTimer = setTimeout(check, 200);
  }
  function afterPlay(announce) {
    clearTimeout(playTimer);
    if (st().show) showPlay(announce);
    else finishGame("");
  }

  // What each player scored in the play, and where that leaves the game.
  function playParts() {
    const lines = K.playSummary(st()).players.map((x, p) => {
      const times = new Map();
      for (const w of x.why) times.set(w, (times.get(w) || 0) + 1);
      const why = [...times].map(([w, n]) => (n === 1 ? w : `${w}, ${n === 2 ? "twice" : `${n} times`}`));
      return { head: `${p === YOU ? "You" : They()} scored ${x.points || "nothing"}`, why };
    });
    const [you, me] = scores();
    const ahead = you === me ? (friends.online ? "It's a tie." : "We're tied.")
      : you > me ? `You're ahead by ${you - me}.` : `${friends.online ? `${them()} is` : "I'm"} ahead by ${me - you}.`;
    return { lines, ahead };
  }
  function playSpeech() {
    const { lines, ahead } = playParts();
    return `The play is over. | ${lines.map((x) => x.head + (x.why.length ? `: ${x.why.join(". | ")}` : "") + ".").join(" | ")} | ${scoreLine()} | ${ahead}`;
  }
  function showPlay(announce) {
    const { lines, ahead } = playParts();
    $("play-lines").replaceChildren(...lines.map((x) => {
      const p = document.createElement("p");
      p.textContent = x.head + (x.why.length ? ":" : "");
      if (x.why.length) {
        const why = document.createElement("span");
        why.className = "why";
        why.textContent = cap(x.why.join("; ")) + ".";
        p.append("\n", why);
      }
      return p;
    }));
    $("play-total").textContent = `Score: you ${scores()[YOU]}, ${Me().replace(/^Me$/, "me")} ${scores()[CPU]}.\n${ahead}`;
    logMessage(`In the play: ${lines.map((x) => `${x.head}.`).join(" ")} ${scoreLine()}`);
    persist();
    openPanel("panel-play");
    if (announce) speakIf(playSpeech());
  }
  function countFirst() {
    stopSpeech();
    if (friends.online) showCounted(0, "");
    else countNextHand("");
  }

  // What you're to do now, if anything.
  function whatNow() {
    const s = st();
    if (s.phase === "peg" && s.peg.turn === YOU) {
      if (K.mustGo(s, YOU)) return { prompt: " You can't play: tap Go.", promptSay: " You can't play anything without going over 31. Tap Go." };
      return { prompt: " Your turn.", promptSay: " Your turn." };
    }
    if (friends.online && s.phase === "discard" && !s.discarded[YOU]) {
      const t = ` Choose 2 cards for ${cribOwner()} crib.`;
      return { prompt: t, promptSay: t };
    }
    return { prompt: "", promptSay: "" };
  }

  // Turn engine events into words for the screen and for speech.
  function narrate(events) {
    const show = [], say = [];
    for (const e of events) {
      if (e.type === "crib") {
        const t = e.player === YOU ? `Your 2 cards are in the crib.` : `${They()} put 2 cards in the crib.`;
        show.push(t); say.push(t);
      } else if (e.type === "cut") {
        show.push(`The starter is the ${short(e.card)}.`);
        say.push(`The starter card is the ${name(e.card)}.`);
      } else if (e.type === "play") {
        const pts = K.describePeg(e.items);
        const scored = pts.length ? ` ${cap(pts.join(" and "))}.` : "";
        show.push(`${e.player === YOU ? "You" : They()} played the ${short(e.card)}. Count ${e.count}.${scored}`);
        say.push(`${e.player === YOU ? "You played" : friends.online ? `${them()} played` : "I play"} the ${name(e.card)}. | ${e.count}.${scored}`);
      } else if (e.type === "score" && e.why !== "play") {
        const why = { "his heels": "his heels (the jack turned up)", go: "the go", "last card": "the last card" }[e.why];
        if (!why) continue;
        const t = `${e.player === YOU ? "You get" : friends.online ? `${them()} gets` : "I get"} ${e.points} for ${why}.`;
        show.push(t); say.push(t);
      } else if (e.type === "go") {
        const t = e.player === YOU ? "You said go." : friends.online ? `${them()} can't play, and says go.` : "Go: I can't play.";
        show.push(t); say.push(t);
      } else if (e.type === "reset") {
        show.push("The count goes back to 0.");
        say.push("The count goes back to 0.");
      } else if (e.type === "show") {
        show.push("All the cards are played.");
        say.push("All the cards are played.");
      }
    }
    return { show: show.join(" "), say: say.join(" | ") };
  }

  // ---------- Counting the hands ----------
  function showTitle(step) {
    return `${step.player === YOU ? "Your" : cap(their())} ${step.kind}`;
  }

  function countNextHand(lead) {
    const s = st();
    const step = K.countNext(s);
    if (!step) return;
    s.events = [];
    game.showing = step;
    logMessage(`${showTitle(step)}: ${plural(step.result.total, "point")}. ${scoreLine()}`);
    persist();
    render();
    showStep(step, true, lead);
  }

  // With a friend: go to one of the hands already counted.
  function showCounted(i, lead) {
    const step = st().show.steps[i];
    game.step = i;
    game.showing = step;
    logMessage(`${showTitle(step)}: ${plural(step.result.total, "point")}. ${scoreLine()}`);
    persist();
    render();
    showStep(step, true, lead);
  }

  function stepSpeech(step) {
    const parts = K.countAloud(step.result);
    const title = showTitle(step);
    if (!parts.length) return `${title}: no points.`;
    return `${title}. | ${parts.join(". | ")}. | That's ${plural(step.result.total, "point")}.`;
  }

  function showStep(step, announce, lead) {
    const s = st();
    $("show-title").textContent = `${showTitle(step)}: ${plural(step.result.total, "point")}`;
    const cards = $("show-cards");
    const els = step.cards.slice().sort(Cards.byRank).map((c) => {
      const el = cardEl(c);
      el.addEventListener("pointerdown", () => showZoom(c, el));
      el.addEventListener("click", () => { if (settings.speakCards) speak(name(c)); });
      return el;
    });
    const wrap = document.createElement("div");
    wrap.className = "starter-wrap";
    const st1 = cardEl(s.starter, "starter");
    st1.addEventListener("pointerdown", () => showZoom(s.starter, st1));
    st1.addEventListener("click", () => { if (settings.speakCards) speak(`The starter, the ${name(s.starter)}.`); });
    const lab = document.createElement("span");
    lab.textContent = "Starter";
    wrap.append(st1, lab);
    cards.replaceChildren(...els, wrap);

    const items = $("show-items");
    let running = 0;
    const lis = step.result.items.map((it) => {
      running += it.points;
      const li = document.createElement("li");
      // Show the actual cards, so a double run's two runs are visibly different.
      const shown = it.cards.slice().sort(Cards.byRank).map(short);
      let what;
      if (it.kind === "fifteen") what = `Fifteen ${running}: ${shown.join(" + ")}`;
      else if (it.kind === "run") what = `A run of ${it.cards.length}: ${shown.join(" ")}`;
      else if (it.kind === "pair") what = `${cap(K.describeItem(it))}: ${shown.join(" ")}`;
      else what = cap(K.describeItem(it));
      li.textContent = what + " ";
      if (it.kind !== "fifteen") {
        const pts = document.createElement("span");
        pts.className = "pts";
        pts.textContent = `(${it.points}, total ${running})`;
        li.appendChild(pts);
      }
      return li;
    });
    if (!lis.length) {
      const li = document.createElement("li");
      li.className = "none";
      li.textContent = "Nothing to count. (Cribbage players call that a nineteen.)";
      lis.push(li);
    }
    items.replaceChildren(...lis);
    $("show-total").textContent = `Score: you ${scores()[YOU]}, ${Me().replace(/^Me$/, "me")} ${scores()[CPU]}.`;

    const last = countOver();
    const next = $("btn-show-next");
    if (s.phase === "over" && last) next.textContent = "See the result";
    else if (K.showDone(s) && last) next.textContent = "Next deal";
    else {
      const upcoming = s.show.steps[friends.online ? game.step + 1 : s.show.next];
      next.textContent = `Next: ${showTitle(upcoming).replace(/^Your/, "your").replace(/^My/, "my")}`;
    }
    openPanel("panel-show");
    if (announce) {
      const pre = lead ? lead + " | " : "";
      const over = s.phase === "over" && last ? "" : ` | ${scoreLine()}`;
      speakIf(pre + stepSpeech(step) + over);
    }
  }

  function showNext() {
    const s = st();
    stopSpeech();
    if (!countOver()) { showCounted(game.step + 1, ""); return; }
    if (s.phase === "over") { finishGame(""); return; }
    if (friends.online) { askNext(); return; }
    if (K.showDone(s)) {
      K.nextDeal(s);
      closePanels();
      startDeal();
      return;
    }
    countNextHand("");
  }

  // ---------- End of the game ----------
  function finishGame(lead) {
    clearTimeout(cpuTimer);
    const s = st();
    const won = s.winner === YOU;
    const loser = s.scores[won ? CPU : YOU];
    if (!game.counted) {
      game.counted = true;
      if (!friends.online) {
        stats.games++;
        if (won) stats.won++;
        save("stats", stats);
      }
      logMessage(`${won ? "You" : They()} won the game. ${scoreLine()}`);
      persist();
    }
    let skunk = "";
    if (loser < 61) skunk = ` That's a double skunk: ${won ? They() : "you"} didn't even reach 61!`;
    else if (loser < 91) skunk = ` That's a skunk: ${won ? They() : "you"} didn't reach 91.`;
    $("result-title").textContent = won ? "You won the game!" : `${They()} won the game`;
    const summary = `Final score: you ${s.scores[YOU]}, ${Me().replace(/^Me$/, "me")} ${s.scores[CPU]}.${skunk}`;
    $("result-summary").textContent = summary;
    render();
    openPanel("panel-result");
    speak((lead ? lead + " | " : "") + (won ? "You won the game! | " : `${They()} won the game. | `) + summary);
  }

  // ---------- Hints ----------
  let hinted = null;               // the hint in the message box, when playing silently
  function hint() {
    const s = st();
    if (s.phase === "discard" && s.discarded[YOU]) { tell(friends.waiting()); return; }
    if (s.phase === "discard") {
      const out = K.chooseDiscard(s.hands[YOU], s.dealer === YOU, "medium", []);
      selected = out.slice();
      render();
      const keep = s.hands[YOU].filter((c) => !out.includes(c));
      const known = new Set(s.hands[YOU]);
      let total = 0, count = 0;
      for (let c = 0; c < 52; c++) if (!known.has(c)) { total += K.scoreHand(keep, c, false).total; count++; }
      tell(`Put the ${name(out[0])} and the ${name(out[1])} in ${cribOwner()} crib. | ` +
        `Keeping the ${list(keep.slice().sort(Cards.byRank).map(name))} scores about ${Math.round(total / count)} points on average, ` +
        `once the starter is turned. | I've chosen them for you. Tap Put in crib if you agree.`);
      return;
    }
    if (s.phase === "peg" && s.peg.turn === YOU) {
      if (K.mustGo(s, YOU)) { tell("You can't play anything without going over 31. Tap Go."); return; }
      const c = K.choosePlay(s, YOU, "medium");
      selected = [c];
      render();
      const pts = K.pegPoints(s.peg.seq.concat([c]));
      const why = pts.points ? `: ${K.describePeg(pts.items).join(" and ")}` : "";
      tell(`Play the ${name(c)}${why}. | The count would be ${pts.count}. | I've chosen it for you. Tap Play if you agree.`);
      return;
    }
    if (s.phase === "peg") { tell(friends.online ? `It's ${them()}'s turn.` : "It's my turn. One moment."); return; }
    if (playJustEnded()) { tell("All the cards are played. Next, how the play went, and then we count the hands."); return; }
    if (s.phase === "show") { tell("Tap Next to keep counting the hands."); return; }
    tell("The game is over. Tap New game to play again.");
  }

  // ---------- Tapping cards ----------
  function tapCard(c) {
    const s = st();
    if (s.phase === "discard" && !s.discarded[YOU] && !sending) {
      const i = selected.indexOf(c);
      if (i >= 0) selected.splice(i, 1);
      else { selected.push(c); if (selected.length > 2) selected.shift(); }
      render();
      if (settings.speakCards) {
        speak(i >= 0 ? `${name(c)}, put back.` : selected.length === 2
          ? `${name(c)}. | That's 2 cards chosen. Tap Put in crib.`
          : `${name(c)}, chosen for ${cribOwner()} crib. Choose one more.`);
      }
      return;
    }
    if (s.phase === "peg" && s.peg.turn === YOU && !sending) {
      if (!K.legalPlays(s, YOU).includes(c)) {
        if (settings.speakCards) speak(`${name(c)}. | That would take the count over 31.`);
        return;
      }
      selected = [c];
      render();
      if (settings.speakCards) {
        const pts = K.pegPoints(s.peg.seq.concat([c]));
        const why = pts.points ? ` | It scores ${K.describePeg(pts.items).join(" and ")}.` : "";
        speak(`${name(c)}. | The count would be ${pts.count}.${why} | Tap Play.`);
      }
      return;
    }
    if (settings.speakCards) speak(name(c));
  }

  // ---------- Rendering ----------
  const narrow = () => window.innerWidth < 600;

  function setMessage(text) {
    if (!game) return;           // still choosing how to play
    game.msg = text;
    $("message").textContent = text;
    logMessage(text);
    persist();
  }
  // Keep this game's messages, so they can be read again.
  function logMessage(text) {
    const last = game.log[game.log.length - 1];
    if (!text || (last && last.text === text)) return;
    game.log.push({ deal: st().handNo, text });
  }

  // Newest first, so the latest message and the Close button are both at the top.
  function showLog() {
    const out = [];
    let deal = null;
    for (const m of game.log.slice().reverse()) {
      if (m.deal !== deal) {
        deal = m.deal;
        const h = document.createElement("h3");
        h.textContent = `Deal ${deal}`;
        out.push(h);
      }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "log-item";
      b.textContent = m.text;
      b.addEventListener("click", () => speak(Cards.speakable(m.text)));
      out.push(b);
    }
    $("log-list").replaceChildren(...out);
    openPanel("panel-log");
  }
  function sayMessage() { speak(Cards.speakable(game.msg)); }

  function render() {
    renderTop();
    renderPiles();
    renderPeg();
    renderHand();
    renderActions();
    $("message").textContent = game.msg;
  }

  function renderTop() {
    $("score-text").textContent = narrow()
      ? `You ${scores()[YOU]}\n${Me()} ${scores()[CPU]}`
      : `You ${scores()[YOU]} · ${Me()} ${scores()[CPU]}`;
  }

  function backStack(n) {
    const stack = document.createElement("span");
    stack.className = "stack";
    const back = document.createElement("span");
    back.className = "card back";
    stack.appendChild(back);
    if (n !== null) {
      const b = document.createElement("span");
      b.className = "badge";
      b.textContent = String(n);
      stack.appendChild(b);
    }
    return stack;
  }
  function label(text) {
    const l = document.createElement("span");
    l.className = "pile-label";
    l.textContent = text;
    return l;
  }

  function cpuCardCount() {
    const s = st();
    if (s.phase === "discard") return s.hands[CPU].length;
    if (s.phase === "peg") return s.peg.left[CPU].length;
    return 0;
  }

  function renderPiles() {
    const s = st();
    const starter = $("pile-starter");
    if (s.starter !== null) {
      const face = cardEl(s.starter, "starter");
      face.tabIndex = -1;
      const span = document.createElement("span");
      span.className = face.className;
      span.append(...face.childNodes);
      starter.replaceChildren(span, label("Starter"));
      starter.setAttribute("aria-label", `Starter: ${name(s.starter)}`);
    } else {
      starter.replaceChildren(backStack(null), label("Deck"));
      starter.setAttribute("aria-label", "Deck: the starter is turned after the crib is made");
    }
    $("pile-crib").replaceChildren(backStack(s.crib.length), label(`${cap(cribOwner())} crib`));
    $("pile-cpu").replaceChildren(backStack(cpuCardCount()), label(`${cap(their())} cards`));
    $("pile-cpu").setAttribute("aria-label", `${cap(their())} cards`);
  }

  function renderPeg() {
    const s = st();
    const area = $("peg-area");
    // The last cards stay in view until you go on to the hands.
    const ended = !!s.peg && playJustEnded();
    area.hidden = s.phase !== "peg" && !ended;
    if (area.hidden) return;
    const inPlay = ended ? K.playSummary(s).seq : s.peg.seq;
    const count = K.sum(inPlay);
    $("count").innerHTML = "";
    const small = document.createElement("small");
    small.textContent = "Count";
    $("count").append(small, document.createTextNode(String(count)));
    const seq = $("peg-seq");
    // Cards in the current count, oldest first, each marked with who played it.
    const inCount = s.peg.played.slice(s.peg.played.length - inPlay.length);
    if (!inCount.length) {
      const e = document.createElement("span");
      e.className = "peg-empty";
      e.textContent = s.peg.played.length ? "New count: lead any card" : "No cards played yet";
      seq.replaceChildren(e);
      return;
    }
    seq.replaceChildren(...inCount.map((pl) => {
      const wrap = document.createElement("div");
      wrap.className = "peg-card" + (pl.player === CPU ? " mine" : "");
      const el = cardEl(pl.card);
      el.addEventListener("pointerdown", () => showZoom(pl.card, el));
      el.addEventListener("click", () => {
        if (settings.speakCards) speak(`${pl.player === YOU ? "You" : They()} played the ${name(pl.card)}.`);
      });
      const w = document.createElement("span");
      w.className = "who";
      w.textContent = pl.player === YOU ? "You" : Me();
      wrap.append(el, w);
      return wrap;
    }));
  }

  function handCards() {
    const s = st();
    if (s.phase === "discard") return s.hands[YOU];
    if (s.phase === "peg" || (s.peg && playJustEnded())) return s.peg.left[YOU];
    return s.kept ? s.kept[YOU] : s.hands[YOU];
  }

  function renderHand() {
    const s = st();
    const cards = handCards().slice().sort(Cards.byRank);
    const legal = s.phase === "peg" && s.peg.turn === YOU ? K.legalPlays(s, YOU) : null;
    $("hand").replaceChildren(...cards.map((c) => {
      let cls = selected.includes(c) ? "selected" : "";
      if (legal && !legal.includes(c)) cls += " dim";
      const el = cardEl(c, cls);
      el.addEventListener("pointerdown", () => showZoom(c, el));
      el.addEventListener("click", () => tapCard(c));
      return el;
    }));
  }

  function actButton(text, cls, onTap, aria) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "act" + (cls ? " " + cls : "");
    b.textContent = text;
    if (aria) b.setAttribute("aria-label", aria);
    if (onTap) b.addEventListener("click", onTap);
    return b;
  }

  function renderActions() {
    const s = st();
    const a = [];
    if (friends.away()) {
      a.push(actButton("I'm back", "primary", () => { friends.resume(); speak("Welcome back."); }));
      a.push(actButton("You're sitting out: the computer plays for you until you come back", "info", null));
    } else if (friends.offline()) {
      a.push(actButton("📶 Reconnecting…", "info", null));
    } else if (sending) {
      a.push(actButton("Sending…", "info", null));
    } else if (s.phase === "discard" && s.discarded[YOU]) {
      a.push(actButton(friends.waiting(), "info", null));
    } else if (s.phase === "discard") {
      if (selected.length === 2) {
        a.push(actButton(`Put ${short(selected[0])} ${short(selected[1])} in ${cribOwner()} crib`, "primary", putInCrib,
          `Put the ${name(selected[0])} and the ${name(selected[1])} in ${cribOwner()} crib`));
      } else {
        a.push(actButton(`Choose ${2 - selected.length} more for ${cribOwner()} crib`, "info", null));
      }
    } else if (s.phase === "peg" && s.peg.turn === YOU) {
      if (K.mustGo(s, YOU)) a.push(actButton("Go", "primary", sayGo, "Say go: you can't play"));
      else if (selected.length === 1) {
        const count = s.peg.count + K.value(selected[0]);
        a.push(actButton(`Play ${short(selected[0])} (count ${count})`, "primary", playSelected, `Play the ${name(selected[0])}`));
      } else a.push(actButton("Tap a card to play", "info", null));
    } else if (s.phase === "peg") {
      a.push(actButton(friends.online ? friends.waiting() : "My turn…", "info", null));
    } else if (isAsked()) {
      a.push(actButton(friends.waiting(), "info", null));
    } else if (playJustEnded()) {
      a.push(actButton(s.show ? "How the play went" : "See the result", "primary", () => { stopSpeech(); afterPlay(true); }));
    } else if (s.phase === "show" || !countOver()) {
      a.push(actButton("Count the hands", "primary", () => game.showing ? showStep(game.showing, true) : countNextHand("")));
    } else if (s.phase === "over") {
      a.push(actButton("See the result", "primary", () => finishGame("")));
    }
    $("actions").replaceChildren(...a);
    renderClock();
  }
  // With a friend, the last minute of a move's time is shown.
  function renderClock() {
    const left = game && ["discard", "peg"].includes(st().phase) && !friends.away() ? friends.clock() : null;
    let c = $("clock");
    if (left === null) { if (c) c.remove(); return; }
    if (!c) {
      c = actButton("", "info clock", null);
      c.id = "clock";
      $("actions").append(c);
    }
    c.textContent = `⏱ ${left}`;
    c.classList.toggle("low", left <= 15);
  }

  // ---------- The pegboard ----------
  /* A traditional 121-hole board: three streets of 40 holes (grouped in fives)
     for each player, going out, back and out again, then the game hole. Each
     player has two pegs: the front one is the score, the back one the score
     before the last points. */
  function boardSvg() {
    const W = 1100, X0 = 90, STEP = 21, GAP = 12;
    const hx = (i) => X0 + i * STEP + Math.floor(i / 5) * GAP;
    const streetY = (k) => 70 + k * 150;
    const laneY = (k, p) => streetY(k) + (p === YOU ? 0 : 46);
    function pos(score, p) {
      if (score <= 0) return { x: 40, y: laneY(0, p) };
      if (score >= 121) return { x: hx(39) + 60, y: streetY(2) + 23 };
      const k = Math.floor((score - 1) / 40), i = (score - 1) % 40;
      return { x: hx(k % 2 === 0 ? i : 39 - i), y: laneY(k, p) };
    }
    const out = [`<svg viewBox="0 0 ${W} 470" role="img" aria-label="Cribbage pegboard">`];
    out.push(`<rect class="bd-board" x="6" y="6" width="${W - 12}" height="458" rx="28"/>`);
    for (let k = 0; k < 3; k++) {
      for (const p of [YOU, CPU]) {
        for (let i = 0; i < 40; i++) out.push(`<circle class="bd-hole" cx="${hx(i)}" cy="${laneY(k, p)}" r="6"/>`);
      }
      // hole numbers every 10, along each street
      for (let i = 9; i < 40; i += 10) {
        const n = k * 40 + i + 1;
        const x = hx(k % 2 === 0 ? i : 39 - i);
        out.push(`<text class="bd-num" x="${x}" y="${streetY(k) - 22}" text-anchor="middle">${n}</text>`);
      }
    }
    out.push(`<circle class="bd-hole" cx="${hx(39) + 60}" cy="${streetY(2) + 23}" r="9"/>`);
    out.push(`<text class="bd-num" x="${hx(39) + 60}" y="${streetY(2) - 14}" text-anchor="middle">121</text>`);
    out.push(`<text class="bd-lane you" x="22" y="${laneY(0, YOU) - 18}">You</text>`);
    out.push(`<text class="bd-lane me" x="22" y="${laneY(0, CPU) + 40}">${friends.online ? "" : "Me"}</text>`);
    for (const p of [YOU, CPU]) {
      const cls = p === YOU ? "you" : "me";
      const back = pos(prev()[p], p), front = pos(scores()[p], p);
      out.push(`<circle class="bd-peg back ${cls}" cx="${back.x}" cy="${back.y}" r="12"/>`);
      out.push(`<circle class="bd-peg ${cls}" cx="${front.x}" cy="${front.y}" r="16"/>`);
    }
    out.push("</svg>");
    return out.join("");
  }

  function showBoard() {
    const [you, me] = scores();
    $("board-scores").replaceChildren(...[["you", `● You: ${you}`], ["me", `● ${Me()}: ${me}`]].map(([cls, text]) => {
      const x = document.createElement("span");
      x.className = cls;
      x.textContent = text;
      return x;
    }));
    $("board").innerHTML = boardSvg();
    openPanel("panel-board");
    tell(`${scoreLine()} | First to 121 wins. | ${you === me ? (friends.online ? "It's a tie." : "We're tied.")
      : you > me ? `You're ahead by ${you - me}.` : `${friends.online ? `${them()} is` : "I'm"} ahead by ${me - you}.`}`);
  }

  // ---------- Help and settings ----------
  const HELP = "Cribbage. Each deal, both players get six cards and put two of them in the crib, " +
    "an extra hand that belongs to the dealer. Then a starter card is turned up; if it's a jack, " +
    "the dealer scores 2 for his heels. Next comes the pegging: players take turns playing a card, " +
    "and the count goes up by each card's value. Picture cards count 10 and aces 1. You score 2 for " +
    "making the count 15 or 31, 2 for a pair, 6 for three of a kind, 12 for four, and a point per card " +
    "for a run of three or more. The count can't go over 31: if you can't play, you say go, and the " +
    "other player keeps playing; the last player to play scores 1. After all the cards are played, the " +
    "hands are counted, starting with the player who didn't deal, then the dealer's hand, then the crib. " +
    "A hand scores, together with the starter, 2 for each combination adding up to 15, 2 for each pair, " +
    "1 per card in each run, 4 for a flush in the hand or 5 if the starter matches, and 1 for his nobs: " +
    "the jack of the starter's suit. The crib only scores a flush if all five cards match. The deal " +
    "alternates, and the first player to 121 wins. If the loser hasn't reached 91, that's a skunk. " +
    "Tap a card to choose it, then tap the button below. Hold a card to see it big. Tap the score to see " +
    "the pegboard, and tap Hint for a suggestion. To play without hints, tap Menu, then No hints. To play with a friend on their own phone, tablet or computer, tap Menu, then " +
    "Play with a friend.";

  function applySettings() {
    ui.applySettings();
    $("btn-new").textContent = friends.online ? "Leave the game with your friend" : "Start a new game";
    $("btn-friends").textContent = friends.online ? "👥 Your table with your friend" : "👥 Play with a friend";
    $("menu-level").hidden = friends.online;
    $("menu-stats").textContent = stats.games ? `Games played against the computer: ${stats.games}. You've won ${stats.won}.` : "";
  }

  function onSettingChange(key, value) {
    if (game) render();
    if (key === "hints" && !value && game && /Hints will appear here/.test(game.msg)) setMessage("Playing silently.");
    if (key === "silent" && value) setMessage(`Playing silently.${settings.hints ? " Hints will appear here." : ""}`);
    if (key === "hints" && !value && game && hinted !== null && game.msg === hinted) setMessage("Hints are off.");
    if (key === "level") { speak(`I'll play at ${value} level.`); return false; }
    return undefined;
  }

  // ---------- Wiring ----------
  // The count or the result, if that's where the game is.
  function showWhereWeAre() {
    const s = st();
    if (playJustEnded()) afterPlay(false);
    else if (friends.online && s.show && !countOver()) showStep(game.showing, false);
    else if (s.phase === "over") finishGame("");
    else if (s.phase === "show" && game.showing) showStep(game.showing, false);
  }
  // Come back to a game with a friend, as it is now.
  function begin() {
    const s = st();
    if (s.show) game.showing = s.show.steps[game.step] || null;
    const now = whatNow().promptSay.trim();
    if (!game.msg) setMessage(now || (s.show || s.phase === "over" ? "All the cards are played." : friends.waiting()));
    render();
    if (!isAsked()) showWhereWeAre();
  }

  // The very first time: choose how to play.
  const first = ui.firstTime({
    choices: () => [$("menu-level"), ...ui.looks()],
    start: () => newGame(),
    help: () => ui.showHelp(HELP),
    friends: () => friends.open(),
  });

  function init() {
    const withFriend = friends.start();
    applySettings();
    if (withFriend) game = load("game-online", null);
    if (withFriend && !game) friends.connecting();
    else if (!game || !game.st || !game.st.phase) {
      game = null;           // the first time: see the end of this function
    } else {
      if (!game.log) { game.log = []; logMessage(game.msg); }   // a game saved before messages were kept
      if (withFriend) begin();
      else {
        render();
        showWhereWeAre();
        if (st().phase === "peg" && st().peg.turn === CPU) scheduleCpu();
      }
    }

    $("btn-score").addEventListener("click", showBoard);
    $("btn-hint").addEventListener("click", () => { hint(); hinted = settings.silent ? game.msg : null; });
    $("btn-menu").addEventListener("click", () => { applySettings(); openPanel("panel-menu"); });
    $("btn-help").addEventListener("click", () => ui.showHelp(HELP));
    $("btn-friends").addEventListener("click", () => friends.open());
    setInterval(() => { if (friends.online) renderClock(); }, 1000);
    $("btn-new").addEventListener("click", () => {
      if (friends.online) { friends.askLeave(); return; }
      const s = st();
      if (s.phase === "over" || (s.handNo <= 1 && s.phase === "discard")) newGame();
      else openPanel("panel-confirm");
    });
    $("btn-confirm-yes").addEventListener("click", newGame);
    $("btn-play-next").addEventListener("click", countFirst);
    $("btn-play-hear").addEventListener("click", () => speak(playSpeech()));
    $("btn-show-next").addEventListener("click", showNext);
    $("btn-show-hear").addEventListener("click", () => { if (game.showing) speak(stepSpeech(game.showing)); });
    $("btn-result-new").addEventListener("click", () => (friends.online ? askNext() : newGame()));
    $("btn-result-board").addEventListener("click", showBoard);
    $("message").addEventListener("click", sayMessage);
    $("btn-log").addEventListener("click", showLog);
    $("count").addEventListener("click", () => {
      const s = st();
      if (s.phase !== "peg") return;
      const cards = s.peg.seq.map(name);
      tell(`The count is ${s.peg.count}.` + (cards.length ? ` | Cards in this count: ${list(cards)}.` : ""));
    });
    $("pile-starter").addEventListener("pointerdown", () => {
      const face = document.querySelector("#pile-starter .card");
      if (st().starter !== null && face) showZoom(st().starter, face);
    });
    $("pile-starter").addEventListener("click", () => tell(st().starter !== null
      ? `The starter card is the ${name(st().starter)}. It counts with every hand and the crib.`
      : "The starter card is turned up once both players have put cards in the crib."));
    $("pile-crib").addEventListener("click", () => tell(
      `The crib is ${cribOwner()}. It has ${plural(st().crib.length, "card")}. It's counted after the hands.`));
    $("pile-cpu").addEventListener("click", () => tell(`${They()} ${have()} ${plural(cpuCardCount(), "card")} left to play.`));
    let wasNarrow = narrow();
    window.addEventListener("resize", () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); if (game) render(); } });
    for (const b of document.querySelectorAll("[data-close]")) {
      b.addEventListener("click", () => {
        stopSpeech();
        closePanels();
        if (game && !isAsked()) showWhereWeAre();
        else if (!game && !friends.online) first.show();
      });
    }
    ui.wireChoices(onSettingChange);
    ui.initVoices($("voice-select"), $("btn-test-voice"), "I play the 5 of hearts. Fifteen for 2.");
    ui.registerServiceWorker();
    friends.invited();
    if (!withFriend && !game && $("panel-friends").hidden) first.show();
  }

  // Exposed for automated tests only.
  window.__crib = {
    get game() { return game; },
    get selected() { return selected; },
    setCpuDelay(ms) { cpuDelay = ms; },
    render() { render(); },
  };

  init();
})();
