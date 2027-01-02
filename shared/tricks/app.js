/* Hearts and Spades, built for low vision: the screen. The page says which game
   (<html data-game="hearts|spades">). Made like the poker game: the screen never
   touches the real game. A table runs it and sends frames, { view, events }, where
   the view is only what your seat may see (view.js): the offline table
   (table-local.js) against three computer players, or the table with friends on the
   server (../table-remote.js, server/poker). Frames are played back one move at a
   time. Rules in engine.js, computer players and hints in ai.js, shared pieces
   (speech, cards, panels, settings) in ../ui.js and ../cards.js. */
(function () {
  "use strict";
  const T = window.Tricks;
  const AI = window.TricksAI;
  const Cards = window.Cards;
  const GAME = document.documentElement.dataset.game === "spades" ? "spades" : "hearts";
  const HEARTS = GAME === "hearts";
  const TITLE = HEARTS ? "Hearts" : "Spades";
  const ui = window.CardUI.create({ prefix: GAME + ".v1.", defaults: { pace: "normal", target: T.TARGETS[GAME][0], blindNil: true } });
  const { settings, load, save, speak, stopSpeech, cardEl, showZoom, openPanel, closePanels } = ui;

  let ME = 0;
  let mode = load("mode", "local");
  const SERVER = new URLSearchParams(location.search).get("server") || window.GAME_SERVER || "";
  let lobby = null;
  let waitingNext = false;
  const OPPONENTS = [{ name: "Rose" }, { name: "Hank" }, { name: "Mae" }];
  const PACE = { slow: 2300, normal: 1400, fast: 700 };
  const stats = Object.assign({ games: 0, won: 0, hands: 0 }, load("stats", {}));
  /* What the screen keeps: shown (the view on screen), queue (frames still to play),
     msg, sel (cards you've chosen), hold (a finished trick left showing for a moment). */
  let game = null;
  let table = null;
  let playTimer = null;
  let holdTimer = null;
  let speechUntil = 0;
  let sending = false;             // online: a move sent, waiting for the server

  const $ = (id) => document.getElementById(id);
  const t = () => game.shown;
  const name = Cards.cardName;
  const lname = (c) => name(c).replace(/^./, (x) => x.toLowerCase());
  const short = Cards.shortName;
  const list = Cards.list;
  const plural = Cards.plural;
  const suitWord = (s) => Cards.SUITS[s].replace(/s$/, "");
  const fmt = (n) => n.toLocaleString("en-US");
  const screenKey = () => (mode === "online" ? "screen-online" : "screen");
  const persist = () => save(screenKey(), Object.assign({}, game, { sel: [] }));
  const freshScreen = () => ({ shown: null, queue: [], msg: "", sel: [], hold: false });
  const who = (i) => (i === ME ? "You" : t().players[i].name);
  const whoLower = (i) => (i === ME ? "you" : t().players[i].name);
  const narrow = () => window.innerWidth < 600;
  const infoShown = () => (settings.showInfo === null ? !narrow() : settings.showInfo);
  const rel = (i) => (i - ME + 4) % 4;                  // 1 left, 2 across, 3 right
  const WHERE = ["", "On your left", "Across from you", "On your right"];
  const partnerOf = (i) => (i + 2) % 4;
  const isPartner = (i) => !HEARTS && i === partnerOf(ME);
  const over = () => T.isOver(t());
  // Choosing cards to pass (Hearts) or swap (after a blind nil): done once you've picked.
  const choosing = (tb) => tb.phase === "pass" || tb.phase === "swap";
  const myTurn = () => !game.queue.length && T.pending(t()).includes(ME) && !(choosing(t()) && t().players[ME].picked);
  const passCount = () => (t().phase === "swap" ? 2 : 3);
  const bidWord = (p) => (p.blind ? "blind nil" : p.bid === 0 ? "nil" : String(p.bid));
  const dirTo = (dir) => (dir === "left" ? 1 : dir === "right" ? 3 : 2);

  function say(text) {
    if (!settings.autoSpeak || settings.silent || !text) return;
    speak(text);
    const rate = Number(settings.rate) || 0.85;
    const pieces = text.split(/[|.!?]/).filter((x) => x.trim()).length;
    speechUntil = Date.now() + (text.length * 62 + pieces * 330) / rate;
  }
  function tell(text) {
    if (settings.silent) setMessage(text.replace(/\s*\|\s*/g, " "));
    else speak(text);
  }
  // A short note on screen, read aloud too. " | " separates paragraphs. Cards, if given, are shown big.
  // marks: elements (a player's circled numbers) to put on the card, shown extra big.
  function note(text, title, cards, marks) {
    const paras = text.split(/\s*\|\s*/).filter(Boolean);
    $("note-body").replaceChildren(...paras.map((x, k) => {
      const p = document.createElement("p");
      if (title && k === 0) p.className = "lead";
      p.textContent = x;
      return p;
    }));
    $("note-title").textContent = title || "";
    $("note-title").hidden = !title;
    $("note-cards").replaceChildren(...(cards || []).map((c) => cardWithZoom(c)));
    $("note-cards").hidden = !(cards && cards.length);
    $("note-cards").classList.toggle("one", !!marks);
    if (marks && cards && cards.length) $("note-cards").firstChild.append(...marks);
    $("note-pop").hidden = false;
    if (!settings.silent) speak(text);
  }
  // A note stays until OK is tapped. Against the computer the game waits behind it;
  // online it can't, with other people playing and the clock running.
  const notePauses = () => mode !== "online" && (!$("note-pop").hidden || bidsShown());
  function hideNote() {
    if ($("note-pop").hidden) return;
    $("note-pop").hidden = true;
    if (game && game.queue.length && !playTimer) playNext();
  }
  /* Spades: once everyone has bid, all the bids in a big box. Like a note, it stays
     until OK is tapped, and the game waits behind it (except online). */
  const bidsShown = () => !HEARTS && !!$("bids-box") && !$("bids-box").hidden;
  function showBids() {
    if (!$("bids-box")) return;
    const tb = t();
    const left = (ME + 1) % 4, right = (ME + 3) % 4;
    const row = (cls, ...cells) => { const x = el("tr", cls); x.append(...cells); return x; };
    const bid = (i, cls) => {
      const c = el("td", cls);
      c.append(el("small", "", who(i)), el("span", "", tb.players[i].blind ? "Blind nil" : tb.players[i].bid === 0 ? "Nil" : String(tb.players[i].bid)));
      return c;
    };
    const total = (i, cls) => { const c = el("td", cls); c.append(el("small", "", "Together"), el("span", "", String(teamBid(i)))); return c; };
    $("bids-table").replaceChildren(
      row("", el("th", "you", "Your team"), el("th", "", "The others")),
      row("", bid(ME, "you"), bid(left, "")),
      row("", bid(partnerOf(ME), "you"), bid(right, "")),
      row("total", total(ME, "you"), total(left, "")));
    $("bids-sub").textContent = tb.phase === "swap" ? `Next, ${list(tb.swappers.map(whoLower))} swap 2 cards.`
      : tb.leader === ME ? "You lead." : `${who(tb.leader)} leads.`;
    $("bids-box").hidden = false;
  }
  function hideBids(goOn) {
    if (!bidsShown()) return;
    $("bids-box").hidden = true;
    if (!goOn) return;
    stopSpeech();
    speechUntil = 0;
    if (game.queue.length) { clearTimeout(playTimer); playNext(); }
  }
  function bidsWords() {
    const tb = t();
    return `The bids. | ${[0, 1, 2, 3].map((k) => (ME + k) % 4).map((i) => `${who(i)}: ${bidWord(tb.players[i])}`).join(". | ")}. | Your team bid ${teamBid(ME)}, the others ${teamBid((ME + 1) % 4)}. | ${$("bids-sub").textContent}`;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // ---------- The flow of the game ----------
  const newGameOptions = () => ({ target: Number(settings.target), blindNil: settings.blindNil !== false });
  function newGame() {
    stopPlayback();
    hideOutcome();
    hideBids();
    game.queue = [];
    game.sel = [];
    hideNote();
    closePanels();
    table.newGame(newGameOptions());
  }
  function nextHand() {
    if (game.queue.length || !over()) return;
    hideBids();
    hideNote();
    hideOutcome();
    closePanels();
    if (mode === "online") { waitingNext = true; render(); }
    table.nextHand(newGameOptions());
  }
  function send(action) {
    if (!myTurn()) return;
    if (mode === "online" && sending) return;
    if (mode === "online") sending = true;
    game.sel = [];
    hideNote();
    hideBids();
    table.act(action);
  }

  // ---------- Playing frames back ----------
  let playDelay = null;            // tests can make the others play instantly
  // How long to leave the table alone when there's something to see on it.
  const lookTime = () => Math.max(2000, (PACE[settings.pace] || 1400) * 1.8);
  function onFrames(frames, o) {
    if (!frames.length) return;
    sending = false;
    if (o && o.reset) {
      stopPlayback();
      hideBids();
      game.queue = [];
      const first = !game.shown;
      game.shown = frames[frames.length - 1].view;
      ME = game.shown.me;
      game.hold = false;
      if (first || !over()) hideOutcome();
      closeLobbyIfPlaying();
      render();
      outcomeSoon();
      persist();
      return;
    }
    closeLobbyIfPlaying();
    game.queue.push(...frames);
    persist();
    if (!playTimer) playNext();
  }
  function playNext() {
    playTimer = null;
    if (notePauses()) return;      // hideNote carries on
    const f = game.queue.shift();
    if (!f) return;
    const trickDone = showFrame(f);
    if (game.queue.length) {
      const base = PACE[settings.pace] || 1400;
      const wait = Math.max(trickDone ? base * 1.6 : base, speechUntil - Date.now() + 250);
      playTimer = setTimeout(playNext, playDelay === null ? wait : playDelay);
    }
  }
  function stopPlayback() {
    clearTimeout(playTimer);
    playTimer = null;
  }

  // Put one frame on screen. Returns true if it finished a trick.
  function showFrame(f) {
    const before = game.shown;
    game.shown = f.view;
    ME = f.view.me;
    let trickDone = false;
    for (const e of f.events) {
      if (e.type === "hand") { waitingNext = false; game.sel = []; game.outcomeFor = null; hideOutcome(); }
      if (e.type === "trick") trickDone = true;
    }
    // A finished trick stays on the table for a moment, so everyone can see who took it.
    clearTimeout(holdTimer);
    game.hold = trickDone && !over();
    if (game.hold) {
      const base = PACE[settings.pace] || 1400;
      holdTimer = setTimeout(() => { game.hold = false; if (game.shown) { renderMiddle(); fitHand(); } }, playDelay === null ? base * 1.6 : 0);
    }
    if (before && before.phase !== f.view.phase) game.sel = [];
    afterMove(f.events);
    if (f.events.some((e) => e.type === "bid") && (f.view.phase === "play" || f.view.phase === "swap")) showBids();
    return trickDone;
  }

  function afterMove(events) {
    const told = narrate(events);
    const p = prompt();
    setMessage((told.show + " " + p.show).trim());
    if (over()) handOver();
    render();
    const tb = t();
    outcomeSoon();
    persist();
    say([told.say, p.say].filter(Boolean).join(" | "));
  }

  // What to tell you when it's your turn.
  function prompt() {
    const tb = t();
    if (!myTurn() || over()) return { show: "", say: "" };
    if (tb.phase === "pass") {
      const to = tb.players[(ME + dirTo(tb.passDir)) % 4].name;
      return { show: `Choose 3 cards to pass to ${to}.`, say: `Choose 3 cards to pass to ${to}, | then tap Pass.` };
    }
    if (tb.phase === "blind") {
      const k = ME % 2;
      const behind = tb.teams[1 - k].score - tb.teams[k].score;
      return { show: `Your team is ${behind} behind, so you may bid blind nil before looking at your cards.`,
        say: `Your team is ${behind} points behind, so you may bid blind nil, before looking at your cards. | It scores 200 if you take no tricks, and loses 200 if you take any. | Tap Bid blind nil, or Look at my cards.` };
    }
    if (tb.phase === "swap") {
      const pn = tb.players[partnerOf(ME)].name;
      const w = tb.players[ME].blind ? `Give ${pn} 2 cards you don't want: your highest.` : `${pn} bid blind nil. Give them 2 low cards.`;
      return { show: w + " Then tap Give.", say: w + " | Then tap Give." };
    }
    if (tb.phase === "bid") {
      const pp = tb.players[partnerOf(ME)];
      const pw = pp.bid === null ? "" : ` ${pp.name} bid ${bidWord(pp)}.`;
      return { show: `Your bid: how many tricks will you take?${pw}`, say: `Your turn to bid.${pw} | How many tricks do you think you'll take?` };
    }
    if (!tb.trick.length) {
      const first = HEARTS && tb.tricks.length === 0;
      const w = first ? "Your turn: lead the 2 of clubs." : "Your turn to lead.";
      return { show: w, say: w };
    }
    const led = Cards.suit(tb.trick[0].card);
    const has = tb.players[ME].hand.some((c) => Cards.suit(c) === led);
    const w = has ? `Your turn: play a ${suitWord(led)}.` : `Your turn. You have no ${Cards.SUITS[led]}, so play any card.`;
    return { show: w, say: w };
  }

  // ---------- Words for what happened ----------
  const PASS_WORDS = { left: "to the left", right: "to the right", across: "across the table", none: "" };
  function narrate(events) {
    const tb = t();
    const show = [], sayIt = [];
    const both = (s, sp) => { show.push(s); sayIt.push(sp || Cards.speakable(s)); };
    for (const e of events) {
      if (e.type === "newGame") both("A new game. Everyone starts at 0.");
      else if (e.type === "hand") {
        if (HEARTS) both(e.passDir === "none" ? `Hand ${e.handNo}. No passing this hand.` : `Hand ${e.handNo}. Pass 3 cards ${PASS_WORDS[e.passDir]}.`);
        else both(`Hand ${e.handNo}. ${e.dealer === ME ? "You deal" : who(e.dealer) + " deals"}; ${whoLower((e.dealer + 1) % 4)} ${(e.dealer + 1) % 4 === ME ? "bid" : "bids"} first.`);
      } else if (e.type === "passed") {
        const got = tb.players[ME].received;
        const from = tb.players[(ME + 4 - dirTo(e.dir)) % 4].name;
        both(`The cards were passed. ${from} gave you ${got.map(short).join(" ")}.`, `The cards were passed. | ${from} gave you the ${list(got.map(lname))}.`);
      } else if (e.type === "lead") {
        if (HEARTS && tb.tricks.length === 0) both(`${who(e.player)} ${e.player === ME ? "have" : "has"} the 2 of clubs and ${e.player === ME ? "lead" : "leads"}.`);
        else if (!HEARTS) both(`Bidding is done. ${e.player === ME ? "You lead" : who(e.player) + " leads"}.`, `Bidding is done: | your team bid ${teamBid(ME)}, the others ${teamBid((ME + 1) % 4)}. | ${e.player === ME ? "You lead" : who(e.player) + " leads"}.`);
      } else if (e.type === "bid") {
        const b = e.bid === 0 ? "nil" : String(e.bid);
        both(`${who(e.player)} ${e.player === ME ? "bid" : "bids"} ${b}.`);
      } else if (e.type === "blind") {
        if (e.blind) both(`${who(e.player)} ${e.player === ME ? "bid" : "bids"} blind nil!`);
        else if (e.player === ME) both("You look at your cards.");
      } else if (e.type === "swap") {
        const b = e.players.filter((i) => tb.players[i].blind);
        both(b.map((i) => `${who(i)} bid blind nil, so ${whoLower(i)} and ${whoLower(partnerOf(i))} swap 2 cards.`).join(" "));
      } else if (e.type === "swapped") {
        if (e.players.includes(ME)) {
          const got = tb.players[ME].received;
          const pn = who(partnerOf(ME));
          both(`${pn} gave you ${got.map(short).join(" ")}.`, `${pn} gave you the ${list(got.map(lname))}.`);
        } else both("The cards were swapped.");
      } else if (e.type === "play") {
        both(`${who(e.player)} ${e.player === ME ? "play" : "plays"} ${short(e.card)}.`, `${who(e.player)}: | ${lname(e.card)}.`);
        if (e.broke) both(HEARTS ? "Hearts are broken." : "Spades are broken.");
      } else if (e.type === "trick") {
        const pts = HEARTS && e.points ? ` (${plural(e.points, "point")})` : "";
        both(`${e.winner === ME ? "You take" : who(e.winner) + " takes"} the trick${pts}.`,
          `${e.winner === ME ? "You take" : who(e.winner) + " takes"} the trick${HEARTS && e.points ? ", with " + plural(e.points, "point") : ""}.`);
      } else if (e.type === "handEnd") {
        const w = handWords(e.result);
        both(w.show, w.say);
      } else if (e.type === "gameOver") {
        both([gameOverWords(e.winners), tooFarDown(e.winners)].filter(Boolean).join(" "));
      }
    }
    return { show: show.join(" "), say: sayIt.join(" | ") };
  }
  function teamBid(i) {
    const tb = t();
    return [i, partnerOf(i)].reduce((s, k) => s + (tb.players[k].bid || 0), 0);
  }
  function handWords(r) {
    if (HEARTS) {
      if (r.moon >= 0) {
        const s = r.moon === ME ? "You shot the moon! Everyone else gets 26 points." : `${who(r.moon)} shot the moon: everyone else gets 26 points.`;
        return { show: s, say: s };
      }
      const s = `End of the hand. You took ${plural(r.points[ME], "point")}.`;
      return { show: s, say: s };
    }
    const mine = r.teams[ME % 2];
    const s = `End of the hand. Your team ${mine.bid ? (mine.set ? `was set: ${mine.made} of ${mine.bid} tricks` : `made its bid: ${mine.made} of ${mine.bid} tricks`) : "bid only nil"}, ${mine.points >= 0 ? "+" : ""}${mine.points}.`;
    return { show: s, say: s };
  }
  function gameOverWords(winners) {
    if (HEARTS) {
      if (winners.includes(ME)) return winners.length > 1 ? `Game over. You tie for the win with ${list(winners.filter((w) => w !== ME).map(who))}!` : "Game over. You win the game!";
      return `Game over. ${list(winners.map(who))} ${winners.length > 1 ? "win" : "wins"} the game.`;
    }
    return winners.includes(ME) ? `Game over. You and ${who(partnerOf(ME))} win the game!` : `Game over. ${who(winners[0])} and ${who(winners[1])} win the game.`;
  }

  // Spades: why the game is over when nobody reached the target.
  function tooFarDown(winners) {
    const tb = t();
    if (HEARTS || tb.teams.some((x) => x.score >= tb.target)) return "";
    const lost = 1 - (winners[0] % 2);
    const names = lost === ME % 2 ? "Your team" : `${who((ME + 1) % 4)} and ${who((ME + 3) % 4)}`;
    return `${names} fell to minus ${-tb.teams[lost].score}. A team at minus ${-T.LOSE_AT} or below loses the game.`;
  }

  function handOver() {
    const tb = t();
    const key = `${tb.gameNo}-${tb.handNo}`;
    if (game.counted === key) return;
    game.counted = key;
    stats.hands++;
    if (tb.phase === "over") {
      stats.games++;
      if (tb.winners.includes(ME)) stats.won++;
    }
    save("stats", stats);
  }

  // ---------- The end of a hand, in a big box ----------
  function outcomeParts() {
    const tb = t();
    const r = tb.result;
    let head, sub, cls;
    if (tb.phase === "over") {
      const won = tb.winners.includes(ME);
      head = (won ? "🏆 " : "") + gameOverWords(tb.winners).replace(/^Game over\. /, "");
      cls = won ? "won" : "lost";
    } else {
      head = `Hand ${tb.handNo} is over`;
      cls = "even";
    }
    if (HEARTS) {
      sub = r.moon >= 0 ? (r.moon === ME ? "You shot the moon: all 26 points! Everyone else gets 26." : `${who(r.moon)} shot the moon: everyone else gets 26.`)
        : `You took ${plural(r.points[ME], "point")} this hand.`;
      if (tb.phase !== "over") sub += ` The game ends at ${tb.target}; the lowest score wins.`;
      if (tb.phase !== "over") cls = r.added[ME] === 0 ? "won" : r.added[ME] >= 13 ? "lost" : "even";
    } else {
      const m = r.teams[ME % 2];
      sub = m.bid ? (m.set ? `Your team was set: ${m.made} tricks of the ${m.bid} you bid.` : `Your team made its bid: ${m.made} tricks of ${m.bid}.`) : "";
      for (const n of m.nils) sub += ` ${who(n.player)} ${n.made ? "made" : "missed"} ${n.blind ? "blind nil" : "nil"}.`;
      if (m.bagPenalty) sub += " Ten bags: minus 100.";
      if (tb.phase !== "over") cls = m.points > 0 ? "won" : "lost";
      else sub = `${tooFarDown(tb.winners)} ${sub}`;
    }
    return { head, sub: sub.trim(), cls };
  }
  function showOutcome() {
    const o = outcomeParts();
    const box = $("outcome");
    box.className = "outcome " + o.cls;
    $("outcome-head").textContent = o.head;
    $("outcome-sub").textContent = o.sub;
    fillScoreTable($("outcome-table"), true);
    $("btn-outcome-next").textContent = t().phase === "over" ? "New game" : "Next hand";
    box.hidden = false;
    game.outcomeFor = outcomeKey();
    persist();
    renderActions();
  }
  let outcomeTimer = null;
  // The hand is over and you haven't been shown how it ended yet. Until you have,
  // the main button shows the result rather than starting the next hand.
  const outcomeKey = () => `${t().gameNo}-${t().handNo}`;
  const outcomeDue = () => over() && !!t().result && game.outcomeFor !== outcomeKey();
  // First a look at the table, which the box would cover.
  function outcomeSoon() {
    clearTimeout(outcomeTimer);
    if (outcomeDue()) outcomeTimer = setTimeout(outcomeWhenClear, playDelay === null ? lookTime() : playDelay);
  }
  function hideOutcome() { clearTimeout(outcomeTimer); $("outcome").hidden = true; }
  // Shows the box, once nothing you've opened (a note or a panel) is in the way.
  function outcomeWhenClear() {
    if (!game.shown || !outcomeDue()) return;
    if (document.querySelector(".panel:not([hidden]), #note-pop:not([hidden]), #bids-box:not([hidden])")) { outcomeTimer = setTimeout(outcomeWhenClear, 300); return; }
    showOutcome();
  }

  /* The score table: one column per player (Hearts) or per team (Spades).
     brief: just this hand and the totals. */
  function fillScoreTable(tableEl, brief) {
    const tb = t();
    const rows = [];
    const tr = (cells, cls) => { const r = el("tr", cls); for (const c of cells) r.appendChild(c); rows.push(r); };
    const cell = (tag, text, cls, smallText) => { const c = el(tag, cls, text); if (smallText) c.appendChild(el("small", "", smallText)); return c; };
    const log = brief ? tb.handLog.slice(-1) : tb.handLog;
    if (HEARTS) {
      const order = [ME, (ME + 1) % 4, (ME + 2) % 4, (ME + 3) % 4];
      tr([cell("th", "Hand", "label")].concat(order.map((i) => cell("th", who(i), i === ME ? "you" : ""))));
      for (const h of log) {
        tr([cell("td", String(h.handNo), "label")].concat(order.map((i) => cell("td", h.moon >= 0 ? (h.moon === i ? "🌙 0" : "+26") : String(h.added[i]), (i === ME ? "you " : "") + (h.added[i] >= 13 ? "bad" : "")))));
      }
      tr([cell("td", "Total", "label")].concat(order.map((i) => cell("td", String(tb.players[i].score), i === ME ? "you" : ""))), "total");
    } else {
      const mine = ME % 2, theirs = 1 - mine;
      const tname = (k) => (k === mine ? `You & ${who(partnerOf(ME))}` : `${who((ME + 1) % 4)} & ${who((ME + 3) % 4)}`);
      tr([cell("th", "Hand", "label"), cell("th", tname(mine), "you"), cell("th", tname(theirs))]);
      for (const h of log) {
        const c = (k) => {
          const x = h.teams[k];
          const bits = [`bid ${x.bid}${x.nils.map((n) => (n.blind ? " + blind nil" : " + nil")).join("")}, took ${h.taken[k] + h.taken[k + 2]}`];
          if (x.bagPenalty) bits.push("10 bags −100");
          return cell("td", `${x.points >= 0 ? "+" : ""}${x.points}`, (k === mine ? "you " : "") + (x.points < 0 ? "bad" : ""), bits.join(", "));
        };
        tr([cell("td", String(h.handNo), "label"), c(mine), c(theirs)]);
      }
      const tot = (k) => cell("td", String(tb.teams[k].score), k === mine ? "you" : "", `bags: ${tb.teams[k].bags}`);
      tr([cell("td", "Total", "label"), tot(mine), tot(theirs)], "total");
    }
    tableEl.replaceChildren(...rows);
  }
  function scoreWords() {
    const tb = t();
    if (HEARTS) {
      const order = [0, 1, 2, 3].sort((a, b) => tb.players[a].score - tb.players[b].score);
      return `Scores, lowest first: ${list(order.map((i) => `${whoLower(i)} ${tb.players[i].score}`))}. The game ends at ${tb.target}; the lowest score wins.`;
    }
    const m = ME % 2;
    return `Your team has ${tb.teams[m].score} points and ${plural(tb.teams[m].bags, "bag")}. ${who((ME + 1) % 4)} and ${who((ME + 3) % 4)} have ${tb.teams[1 - m].score} and ${plural(tb.teams[1 - m].bags, "bag")}. First to ${tb.target} wins.`;
  }
  function showScores() {
    if (!game.shown) return;
    fillScoreTable($("scores-table"), false);
    $("scores-summary").textContent = scoreWords();
    $("scores-rule").textContent = HEARTS
      ? "Each heart you take is 1 point and the queen of spades is 13. Take all 26 (shoot the moon) and everyone else gets 26 instead."
      : "Making your team's bid scores 10 a trick, plus 1 for each extra trick (a bag). Falling short loses 10 a trick. Every 10 bags costs 100. Nil: plus or minus 100. Blind nil: plus or minus 200.";
    openPanel("panel-scores");
    tell(scoreWords());
  }

  // ---------- Rendering ----------
  function setMessage(text) {
    game.msg = text;
    $("message").textContent = text;
  }
  function render() {
    if (!game.shown) {
      setActions([actButton(mode === "online" ? "Waiting for the game to start…" : "One moment…", "info", null)]);
      return;
    }
    renderTop();
    renderTable();
    renderMe();
    renderActions();
    $("message").textContent = game.msg;
    fitHand();
  }
  function myScoreText() {
    const tb = t();
    if (HEARTS) return narrow() ? `You\n${tb.players[ME].score}` : `Your score: ${tb.players[ME].score}`;
    const m = ME % 2;
    return narrow() ? `Us ${tb.teams[m].score}\nThem ${tb.teams[1 - m].score}` : `Us ${tb.teams[m].score} · Them ${tb.teams[1 - m].score}`;
  }
  function renderTop() {
    $("score-text").textContent = myScoreText();
    const shown = infoShown();
    document.documentElement.dataset.info = shown ? "shown" : "hidden";
    $("btn-info").textContent = shown ? "💬 Hide" : narrow() ? "💬 Info" : "💬 What's happening?";
  }

  // A card that grows while held. Tapping it says its name; a card in a player's
  // box (inBox) lets the tap through to the box instead, which tells about the player.
  // With a player given, the big copy has that player's circled numbers on it too.
  function cardWithZoom(c, cls, inBox, player) {
    const b = cardEl(c, cls);
    b.addEventListener("pointerdown", () => showZoom(c, b, player === undefined ? null : () => corners(player)));
    if (!inBox) b.addEventListener("click", (e) => { e.stopPropagation(); if (settings.speakCards) speak(name(c)); });
    return b;
  }


  function seatLabel(i) {
    const s = lobby && lobby.seats[i];
    if (!s || s.kind === "computer") return "";
    if (s.away) return "Sitting out";
    if (!s.connected) return "Not connected";
    return "";
  }

  /* The table: every player always sits in the same place, as at a real table:
     across from you at the top, on your left and right at the sides, you at the
     bottom. The card each one plays shows in their own box; the card that led the
     trick has an L in the corner of their box (across from the D for the dealer), and after a trick the winner's card is outlined. */
  const PLACE = ["s", "w", "n", "e"];                   // by rel(i): you, left, across, right
  function seatStatus(i) {
    const away = seatLabel(i);
    return away ? { text: away, away: true } : { text: "" };
  }
  // What goes in a player's card space.
  function seatPlay(i, turn) {
    const tb = t();
    const p = tb.players[i];
    const slot = (text, cls) => el("span", "slot" + (cls ? " " + cls : ""), text || "");
    if (choosing(tb)) {
      if (i === ME && (tb.phase === "pass" || tb.swappers.includes(ME))) {
        const row = el("span", "picks");
        const mine = p.pick || game.sel;
        for (let k = 0; k < passCount(); k++) row.appendChild(mine[k] !== undefined ? cardWithZoom(mine[k], "", true) : slot(String(k + 1)));
        return row;
      }
      if (tb.phase === "swap" && !tb.swappers.includes(i)) return slot("");
      return slot(p.picked ? "✓" : turn ? "Choosing…" : "", turn ? "next" : "big");
    }
    if (tb.phase === "bid" || tb.phase === "blind" || tb.phase === "waiting") {
      if (p.blind) return slot("Blind nil", "word");
      if (p.bid !== null) return slot(p.bid === 0 ? "Nil" : String(p.bid), "big");
      return slot(turn ? (tb.phase === "blind" ? "Deciding…" : "Bidding…") : "", turn ? "next" : "");
    }
    const showLast = (game.hold || over()) && tb.lastTrick;
    const plays = showLast ? tb.lastTrick.cards : tb.trick;
    const k = plays.findIndex((x) => x.player === i);
    if (k >= 0) {
      return cardWithZoom(plays[k].card, showLast && tb.lastTrick.winner === i ? "won" : "", true, i);
    }
    if (!showLast && tb.toAct === i) return slot(i === ME ? (plays.length ? "Your turn" : "Your lead") : plays.length ? "…" : "Leads", "next short");
    return slot("");
  }
  const cap1 = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  // What tapping a player (you included) says: their numbers, then everything their
  // box leaves out.
  function seatNote(i, st, showLast) {
    const tb = t();
    const p = tb.players[i];
    const mine = i === ME;
    const bits = [mine ? "You." : `${p.name}, ${WHERE[rel(i)].toLowerCase()}${isPartner(i) ? ", your partner" : ""}.`];
    if (st.away) bits.push(st.text + ".");
    // The numbers from the box's corners first, then the rest.
    if (HEARTS) bits.push(`Tricks taken: ${p.taken}. Points this hand: ${p.points}.`, `Score: ${p.score}.`);
    else if (p.blind && p.bid === null) bits.push("Bidding blind nil.");
    else if (p.bid !== null) bits.push(`Bid: ${p.blind ? "blind nil" : bidWord(p)}. Won: ${p.taken}.`);
    else if (tb.phase === "bid" || tb.phase === "blind") bits.push("Hasn't bid yet.");
    const left = mine ? p.hand.length || p.count : p.count;
    bits.push(`${plural(left, "card")} left.`);
    if (tb.dealer === i) bits.push("Dealer this hand.");
    const plays = showLast ? tb.lastTrick.cards : tb.trick;
    const lp = tb.phase === "play" && plays.find((x) => x.player === i);
    if (lp) bits.push(`Played the ${lname(lp.card)}${plays[0] === lp ? ", leading" : ""}.`);
    if (!HEARTS && (mine || isPartner(i))) {
      const team = tb.teams[ME % 2];
      const q = tb.players[partnerOf(ME)];
      const bid = tb.players[ME].bid !== null && q.bid !== null ? ` Together you've won ${tb.players[ME].taken + q.taken} of the ${teamBid(ME)} you bid.` : "";
      bits.push(`Your team: ${team.score} points, ${plural(team.bags, "bag")}.${bid}`);
    }
    if (mine && p.hand.length) {
      const bySuit = [0, 1, 3, 2].map((su) => p.hand.filter((c) => Cards.suit(c) === su)).filter((x) => x.length);
      bits.push(`Your cards: | ${bySuit.map((x) => `${cap1(Cards.SUITS[Cards.suit(x[0])])}: ${list(x.map((c) => Cards.RANK_NAMES[Cards.rank(c)]))}`).join(". | ")}.`);
    }
    // The card they put on this trick is shown big in the note.
    return { text: bits.join(" | "), cards: lp ? [lp.card] : [] };
  }
  /* The circled numbers over the bottom corners of a player's card.
     Hearts: tricks taken (left), points this hand (right).
     Spades: the bid (left), tricks won (right). */
  function corners(i) {
    const tb = t();
    const p = tb.players[i];
    const counting = tb.phase === "play" || tb.phase === "done" || tb.phase === "over";
    const mark = (cls, text, label) => { const x = el("span", "corner " + cls, text); x.setAttribute("aria-label", label); return x; };
    if (HEARTS) {
      return counting ? [mark("corner-bid", String(p.taken), `${plural(p.taken, "trick")} taken`),
        mark("corner-won corner-pts", String(p.points), `${plural(p.points, "point")} this hand`)] : [];
    }
    if (p.bid === null && !p.blind) return [];
    const bid = p.blind ? mark("corner-bid", "BN", "bid blind nil") : mark("corner-bid", p.bid === 0 ? "Nil" : String(p.bid), p.bid === 0 ? "bid nil" : `bid ${p.bid}`);
    return counting ? [bid, mark("corner-won", String(p.taken), `won ${p.taken}`)] : [bid];
  }
  function renderTable() {
    const tb = t();
    const showLast = (game.hold || over()) && tb.lastTrick && tb.phase !== "bid";
    for (let i = 0; i < 4; i++) {
      const k = rel(i);
      const p = tb.players[i];
      const mine = i === ME;
      // The boxes stay put and only their insides change, so a tap that lands just
      // as someone plays still reaches the box.
      const seat = $("seat-" + PLACE[k]);
      seat.className = "seat seat-" + PLACE[k];
      // Held: who it is and their numbers.
      seat.dataset.hold = `${mine ? "You" : p.name}\n` + (HEARTS ? `Tricks: ${p.taken}\nPoints: ${p.points}`
        : p.blind && p.bid === null ? "Bidding blind nil" : p.bid === null ? "No bid yet" : `Bid: ${p.blind ? "blind nil" : bidWord(p)}\nWon: ${p.taken}`);
      const parts = [];
      const turn = !over() && T.pending(tb).includes(i) && !(choosing(tb) && p.picked);
      if (turn) seat.classList.add("turn");
      if (isPartner(i)) seat.classList.add("partner");
      if (tb.phase === "over" && tb.winners.includes(i)) seat.classList.add("winner");
      if (showLast && tb.lastTrick.winner === i && tb.phase === "play") seat.classList.add("took");
      // Just the name (and "Not connected" for a friend who dropped out): tapping
      // the player tells the rest, so the boxes stay small and nothing overlaps.
      const text = el("span", "seat-text");
      text.appendChild(el("span", "seat-name", mine ? "You" : p.name));
      const st = seatStatus(i);
      if (st.away) text.appendChild(el("span", "seat-act away", st.text));
      const play = el("span", "seat-play");
      play.appendChild(seatPlay(i, turn));
      parts.push(text, play);
      if (tb.dealer === i) { const d = el("span", "dealer", "D"); d.setAttribute("aria-label", "the dealer"); parts.push(d); }
      // L, in the corner across from the D: this player leads the trick on the
      // table, shown as soon as they have the lead, before they've played.
      const plays = showLast ? tb.lastTrick.cards : tb.trick;
      const leader = plays.length ? plays[0].player : !showLast && tb.toAct;
      if (tb.phase === "play" && leader === i) { const l = el("span", "lead-mark", "L"); l.setAttribute("aria-label", "led this trick"); parts.push(l); }
      parts.push(...corners(i));
      seat.replaceChildren(...parts);
    }
    renderLed(tb.phase === "play" || showLast ? (showLast ? tb.lastTrick.cards : tb.trick)[0] : null);
    // The line above the buttons: which trick, or what's being decided.
    let label = "";
    if (tb.phase === "swap" && !tb.swappers.includes(ME)) label = `${list(tb.swappers.map(who))} are swapping cards`;
    else if (choosing(tb)) {
      const swap = tb.phase === "swap";
      const to = swap ? partnerOf(ME) : (ME + dirTo(tb.passDir)) % 4;
      label = tb.players[ME].picked ? `You're ${swap ? "giving" : "passing"} cards to ${who(to)}` : swap ? `Give 2 cards to ${who(to)}, your partner` : `Pass 3 cards ${PASS_WORDS[tb.passDir]}, to ${who(to)}`;
    } else if (tb.phase === "blind") label = "Blind nil? Deciding before looking";
    else if (tb.phase === "bid" || tb.phase === "waiting") label = "Bidding";
    else if (showLast) label = `Trick ${tb.tricks.length}: ${tb.lastTrick.winner === ME ? "you take it" : who(tb.lastTrick.winner) + " takes it"}`;
    else label = `Trick ${tb.tricks.length + 1} of 13` + (tb.broken ? (HEARTS ? " · hearts broken" : " · spades broken") : "");
    $("trick-label").textContent = label;
  }
  // The suit that was led, large, in the free corner above the player on your left.
  function renderLed(first) {
    const led = $("led");
    led.hidden = !first;
    if (!first) return;
    const su = Cards.suit(first.card), word = cap1(Cards.SUITS[su]);
    led.className = `led s${su}`;
    led.dataset.hold = `${word} led`;
    led.setAttribute("aria-label", `${word} led`);
    const sym = el("span", "led-suit", Cards.SUIT_SYMBOLS[su] + Cards.VS), text = el("span", "led-text");
    text.append(el("span", "led-name", word), " ", el("span", "", "led"));
    led.replaceChildren(sym, text);
  }
  function showLed() {
    const tb = t(), first = (tb.trick.length ? tb.trick : (tb.lastTrick || { cards: [] }).cards)[0];
    if (first) note(`${first.player === ME ? "You" : who(first.player)} led ${Cards.SUITS[Cards.suit(first.card)]}, with the ${lname(first.card)}.`, "", [first.card]);
  }
  const renderSeats = renderTable;
  const renderMiddle = renderTable;

  function playSlot(i, c, cls, label) {
    const box = el("div", "play" + (i === ME ? " mine" : "") + (cls ? " " + cls : ""));
    if (c === undefined) box.appendChild(el("span", "slot", label || ""));
    else box.appendChild(cardWithZoom(c));
    box.appendChild(el("span", "who", who(i)));
    return box;
  }

  function legalSet() {
    const tb = t();
    if (tb.phase === "play" && myTurn()) return new Set(T.legal(tb, ME));
    return null;
  }
  function renderMe() {
    const tb = t();
    const me = tb.players[ME];
    const legal = legalSet();
    const fresh = tb.phase === "play" && tb.tricks.length === 0 ? new Set(me.received) : new Set();
    const cards = me.hand.map((c) => {
      const cls = [];
      if (game.sel.includes(c)) cls.push("selected");
      if (legal && !legal.has(c)) cls.push("no");
      if (fresh.has(c)) cls.push("new");
      const b = cardEl(c, cls.join(" "));
      b.addEventListener("pointerdown", () => showZoom(c, b));
      b.addEventListener("click", (e) => { e.stopPropagation(); tapCard(c); });
      return b;
    });
    // Deciding on blind nil: your cards are still face down.
    if (!me.hand.length && me.count) for (let k = 0; k < me.count; k++) cards.push(el("span", "card back"));
    $("hand").replaceChildren(...cards);
    document.querySelector(".me").classList.toggle("turn", myTurn() && !over());
  }
  /* The hand gets the space left between the table and the buttons. The sizes in
     style.css are a guess from the screen's size; on a real phone the browser's
     own bars take some of it, so if the cards would spill over the buttons, make
     them smaller until every row fits. */
  function fitHand() {
    const hand = $("hand");
    const table = $("table");
    const box = document.querySelector(".me");
    hand.style.removeProperty("--hand-w");
    hand.style.maxWidth = "";
    table.style.removeProperty("--trick-w");
    const n = hand.children.length;
    if (!n) return;
    const max = hand.children[0].getBoundingClientRect().width;
    const hs = getComputedStyle(hand);
    const gx = parseFloat(hs.columnGap) || 8, gy = parseFloat(hs.rowGap) || 10;
    // The biggest card width that fits the hand's space as it is now, with at
    // most `cap` cards a row.
    const best = (cap) => {
      const cs = getComputedStyle(box);
      const H = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const W = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const fits = (w) => {
        const cols = Math.max(1, Math.min(n, cap, Math.floor((W + gx) / (w + gx))));
        const rows = Math.ceil(n / cols);
        return rows * w * 1.38 + (rows - 1) * gy + w * 0.12 <= H;
      };
      let w = max;
      while (w > 24 && !fits(w)) w -= 2;
      return w;
    };
    // Phones normally show 5 cards a row; when that's cramped, up to 7.
    let cap, w;
    const pick = () => {
      cap = narrow() ? 5 : 7;
      w = best(cap);
      if (w < max && cap < 7 && best(7) > w) { cap = 7; w = best(7); }
    };
    pick();
    // Still cramped (a short phone): make the table's cards smaller too.
    // On a phone, about the same size as the hand's, so both are easy to see.
    const want = () => Math.min(max, narrow() ? Math.max(50, Math.min(56, tw)) : 56);
    const tc = $("seat-n").querySelector(".seat-play > .card, .seat-play > .slot");
    let tw = tc ? tc.getBoundingClientRect().width : 0;
    while (w < want() && tw > 32) {
      tw -= 2;
      table.style.setProperty("--trick-w", tw + "px");
      pick();
    }
    if (w < max) hand.style.setProperty("--hand-w", w + "px");
    hand.style.maxWidth = cap === 7 && narrow() ? `${w * 7 + gx * 6 + 4}px` : "";
  }


  function tapCard(c) {
    const tb = t();
    hideBids(true);
    if (settings.speakCards) speak(name(c));
    if (!myTurn() || over()) return;
    if (choosing(tb)) {
      const n = passCount();
      if (game.sel.includes(c)) game.sel = game.sel.filter((x) => x !== c);
      else if (game.sel.length < n) game.sel = game.sel.concat(c);
      else { tell(`You've chosen ${n} already. Tap one of them to put it back.`); return; }
      render();
      return;
    }
    if (tb.phase !== "play") return;
    const why = T.whyNot(tb, ME, c);
    if (why) { setMessage(why); tell(why); return; }
    game.sel = game.sel[0] === c ? [] : [c];
    render();
  }

  function actButton(text, cls, onTap, aria) {
    const b = el("button", "act" + (cls ? " " + cls : ""), text);
    b.type = "button";
    if (aria) b.setAttribute("aria-label", aria);
    if (onTap) b.addEventListener("click", onTap);
    return b;
  }
  // Phones: Info and Scores share the bottom row, one each side of the main button.
  const infoBtn = document.getElementById("btn-info"), scoresBtn = document.getElementById("btn-scores");
  function setActions(a) {
    if (narrow()) {
      const mid = el("div", "act-mid");
      mid.append(...a.filter((b) => b.textContent !== "Scores"));
      $("actions").replaceChildren(infoBtn, mid, scoresBtn);
    } else {
      if (infoBtn.parentNode !== $("info-btns")) $("info-btns").append(infoBtn, scoresBtn);
      $("actions").replaceChildren(...a);
    }
  }
  function renderActions() {
    const tb = t();
    const a = [];
    const mySeat = mode === "online" && lobby && lobby.seats[ME];
    if (mySeat && mySeat.away) {
      a.push(actButton("I'm back", "primary", () => { table.resume(); speak("Welcome back."); }));
      a.push(actButton("You're sitting out: the computer plays for you until you come back", "info", null));
    } else if (over() && !game.queue.length && waitingNext) {
      const slow = lobby ? lobby.seats.filter((x, i) => i !== ME && x.kind === "human" && !x.ready && !x.away && x.connected).map((x) => x.name) : [];
      a.push(actButton(slow.length ? `Waiting for ${list(slow)}…` : "Dealing…", "info", null));
    } else if (over() && !game.queue.length) {
      if (outcomeDue()) a.push(actButton("Show results", "primary", showOutcome));
      else a.push(actButton(tb.phase === "over" ? "New game" : "Next hand", "primary", nextHand));
      a.push(actButton("Scores", "", showScores));
    } else if (game.queue.length && T.pending(tb).includes(ME)) {
      a.push(actButton("One moment…", "info", null));
    } else if (myTurn() && tb.phase === "pass") {
      const to = tb.players[(ME + dirTo(tb.passDir)) % 4].name;
      const n = game.sel.length;
      const b = actButton(n === 3 ? `Pass these 3 to ${to}` : `Choose ${3 - n} more card${3 - n === 1 ? "" : "s"}`, n === 3 ? "go" : "info", n === 3 ? () => send({ type: "pass", cards: game.sel.slice() }) : null);
      a.push(b);
      if (clockText()) a.push(clockButton());
    } else if (myTurn() && tb.phase === "swap") {
      const to = tb.players[partnerOf(ME)].name;
      const n = game.sel.length;
      a.push(actButton(n === 2 ? `Give these 2 to ${to}` : `Choose ${2 - n} more card${2 - n === 1 ? "" : "s"}`, n === 2 ? "go" : "info", n === 2 ? () => send({ type: "pass", cards: game.sel.slice() }) : null));
      if (clockText()) a.push(clockButton());
    } else if (myTurn() && tb.phase === "blind") {
      a.push(actButton("Look at my cards", "primary", () => send({ type: "blind", blind: false })));
      if (!tb.players[partnerOf(ME)].blind) a.push(actButton("Bid blind nil", "go", () => send({ type: "blind", blind: true })));
      if (clockText()) a.push(clockButton());
    } else if (myTurn() && tb.phase === "bid") {
      a.push(actButton("Make your bid…", "primary", openBid));
      if (clockText()) a.push(clockButton());
    } else if (myTurn() && tb.phase === "play") {
      const c = game.sel[0];
      if (c !== undefined) a.push(actButton(`Play ${short(c)}`, "go", () => send({ type: "play", card: c }), `Play the ${name(c)}`));
      else a.push(actButton(T.legal(tb, ME).length === 1 ? "Tap your card, then Play" : "Choose a card, then tap Play", "info", null));
      if (clockText()) a.push(clockButton());
    } else if (choosing(tb) && T.pending(tb).length && !T.pending(tb).includes(ME) || (choosing(tb) && tb.players[ME].picked)) {
      const slow = T.pending(tb).map(who);
      a.push(actButton(slow.length ? `Waiting for ${list(slow)} to choose…` : "One moment…", "info", null));
      if (!game.queue.length && clockText()) a.push(clockButton());
    } else if (T.pending(tb).length) {
      const i = T.pending(tb)[0];
      a.push(actButton(tb.phase === "blind" ? `Waiting for ${list(T.pending(tb).map(whoLower))} to decide on blind nil…` : `${who(i)} is ${tb.phase === "bid" ? "bidding" : "thinking"}…`, "info", null));
      if (!game.queue.length && clockText() && isPerson(i)) a.push(clockButton());
    } else a.push(actButton("One moment…", "info", null));
    if (mode === "online" && table && table.status !== "connected") a.unshift(actButton("📶 Reconnecting…", "info", null));
    // Phones: Info and Scores share the bottom row, one each side of the main button.
    setActions(a);
  }
  const isPerson = (i) => !!(lobby && lobby.seats[i] && lobby.seats[i].kind === "human");

  // Online, each move has a time limit, shown once it's under a minute.
  function secondsLeft() {
    const d = mode === "online" && table && table.deadline ? table.deadline() : null;
    if (!d || game.queue.length || !game.shown || over()) return null;
    return Math.max(0, Math.ceil((d - Date.now()) / 1000));
  }
  function clockText() {
    const s = secondsLeft();
    return s === null || s > 60 ? "" : `⏱ ${s}`;
  }
  function clockButton() {
    const s = secondsLeft();
    const b = actButton(clockText(), "info clock" + (s <= 15 ? " low" : ""), () =>
      note(myTurn() ? `${s} seconds left. | If time runs out, the computer moves for you.` : `${s} seconds left for the others.`));
    b.id = "turn-clock";
    return b;
  }
  let warned = null;
  function tickClock() {
    const c = $("turn-clock");
    const s = secondsLeft();
    if (!c) { if (s !== null && s <= 60 && game.shown && T.pending(t()).length) { renderActions(); fitHand(); } return; }
    c.textContent = clockText();
    c.classList.toggle("low", s !== null && s <= 15);
    const key = game.shown && `${t().handNo}-${t().tricks.length}-${t().trick.length}-${t().phase}`;
    if (s === 15 && myTurn() && warned !== key) { warned = key; say("15 seconds left."); }
  }

  // ---------- Bidding ----------
  function openBid() {
    const tb = t();
    const bids = tb.players.map((p, i) => (p.bid === null ? null : `${who(i)} ${bidWord(p)}`)).filter(Boolean);
    $("bid-context").textContent = (bids.length ? `Bids so far: ${list(bids)}. ` : "You bid first. ") + `You have ${tb.players[ME].hand.filter((c) => Cards.suit(c) === T.SPADES).length} spades.`;
    const btns = [];
    for (let b = 0; b <= 13; b++) {
      const btn = el("button", "big-btn", b === 0 ? "Nil" : String(b));
      btn.type = "button";
      if (b === 0) btn.appendChild(el("small", "", "none at all"));
      btn.dataset.bid = String(b);
      // Tapping a number only chooses it; the bid is made with the button below.
      btn.addEventListener("click", () => {
        for (const x of btns) x.classList.toggle("chosen", x === btn);
        const word = b === 0 ? "nil" : String(b);
        confirm.hidden = false;
        confirm.textContent = `Bid ${word}`;
        confirm.onclick = () => { closePanels(); send({ type: "bid", bid: b }); };
        confirm.scrollIntoView({ block: "nearest" });
        if (settings.speakCards) speak(`${word}. Tap Bid ${word} to make your bid.`);
      });
      btns.push(btn);
    }
    $("bid-grid").replaceChildren(...btns);
    let confirm = $("bid-confirm");
    if (!confirm) {
      confirm = el("button", "big-btn wide bid-confirm");
      confirm.type = "button";
      confirm.id = "bid-confirm";
      $("bid-grid").after(confirm);
    }
    confirm.hidden = true;
    openPanel("panel-bid");
    tell($("bid-context").textContent);
  }

  // ---------- Hint ----------
  function hint() {
    if (!game.shown) return;
    const tb = t();
    if (over()) { note(scoreWords(), "Scores"); return; }
    if (!myTurn()) { note(choosing(tb) && tb.players[ME].picked ? "You've passed your cards. Waiting for the others." : "It isn't your turn yet. Ask for a hint when it is."); return; }
    const d = AI.decide(tb, ME);
    if (d.type === "pass") { game.sel = d.cards.slice(); render(); note(d.why, "Hint", d.cards); return; }
    if (d.type === "blind") { note(`${d.blind ? "Bid blind nil" : "Look at your cards"}. | ${d.why}`, "Hint"); return; }
    if (d.type === "bid") {
      // Asked from the bid screen: mark the suggestion there and explain it above the numbers.
      if (!$("panel-bid").hidden) {
        for (const b of $("bid-grid").children) b.classList.toggle("suggested", b.dataset.bid === String(d.bid));
        $("bid-context").textContent = "💡 " + d.why;
        tell(d.why);
      } else note(d.why, "Hint");
      return;
    }
    game.sel = [d.card];
    render();
    note(`Play the ${lname(d.card)}. | ${d.why}`, "Hint", [d.card]);
  }

  // ---------- Tricks this hand ----------
  function showTricks() {
    if (!game.shown) return;
    const tb = t();
    const rows = [];
    const sayIt = [];
    if (tb.trick.length) {
      const r = el("div", "trick-row");
      r.appendChild(el("h3", "", `Trick ${tb.tricks.length + 1}, being played`));
      const ps = el("div", "plays");
      tb.trick.forEach((x, k) => ps.appendChild(playSlot(x.player, x.card, k === 0 ? "lead" : "")));
      r.appendChild(ps);
      rows.push(r);
      sayIt.push(`This trick so far: ${list(tb.trick.map((x) => `${whoLower(x.player)}, ${lname(x.card)}`))}.`);
    }
    tb.tricks.slice().reverse().forEach((tr, k) => {
      const n = tb.tricks.length - k;
      const r = el("div", "trick-row");
      r.appendChild(el("h3", "", `Trick ${n}: ${tr.winner === ME ? "you took it" : who(tr.winner) + " took it"}${HEARTS && tr.points ? ` (${plural(tr.points, "point")})` : ""}`));
      const ps = el("div", "plays");
      tr.cards.forEach((x, j) => ps.appendChild(playSlot(x.player, x.card, [j === 0 ? "lead" : "", x.player === tr.winner ? "won" : ""].join(" ").trim())));
      r.appendChild(ps);
      rows.push(r);
      if (k === 0) sayIt.push(`The last trick: ${list(tr.cards.map((x) => `${whoLower(x.player)}, ${lname(x.card)}`))}. ${tr.winner === ME ? "You" : who(tr.winner)} took it.`);
    });
    if (!rows.length) rows.push(el("p", "note", choosing(tb) ? "No tricks yet: cards are being passed." : tb.phase === "bid" || tb.phase === "blind" ? "No tricks yet: everyone is bidding." : "No tricks played yet this hand."));
    if (tb.phase === "play" || over()) {
      const p = el("p", "note", HEARTS ? `Points taken: ${list([0, 1, 2, 3].map((i) => `${whoLower(i)} ${tb.players[i].points}`))}.`
        : `Tricks won: ${list([0, 1, 2, 3].map((i) => `${whoLower(i)} ${tb.players[i].taken} (bid ${bidWord(tb.players[i])})`))}.`);
      rows.unshift(p);
      sayIt.push(p.textContent);
    }
    $("tricks-list").replaceChildren(...rows);
    openPanel("panel-tricks");
    tell(sayIt.join(" | ") || rows[0].textContent);
  }

  // ---------- Playing with friends ----------
  function remoteTable() {
    return window.RemoteTable.create({ url: SERVER, game: GAME, load, save, onFrames, onLobby, onStatus, onError: onOnlineError });
  }
  const inviteLink = (code) => {
    const q = new URLSearchParams({ join: code });
    const srv = new URLSearchParams(location.search).get("server");
    if (srv) q.set("server", srv);
    return `${location.origin}${location.pathname}?${q}`;
  };
  let pending = null;
  function showFriends(code) {
    openPanel("panel-friends");
    $("friends-off").hidden = !!SERVER;
    for (const id of ["btn-friends-create", "btn-friends-join"]) $(id).disabled = !SERVER;
    $("friends-name").value = load("myName", "");
    $("friends-code").value = code || "";
    $("friends-status").textContent = "";
    if (code) tell(`You're invited to a table, code ${code.split("").join(" ")}. | Enter your name, then tap Join.`);
  }
  function friendsGo(kind) {
    const status = (text) => { $("friends-status").textContent = text; speak(text); };
    const nm = $("friends-name").value.trim();
    if (!nm) { status("Please enter your name first."); $("friends-name").focus(); return; }
    save("myName", nm);
    const code = $("friends-code").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (kind === "join" && code.length !== 6) { status("The table code has 6 letters and numbers."); $("friends-code").focus(); return; }
    $("friends-status").textContent = "Connecting…";
    if (pending) pending.close();
    pending = remoteTable();
    if (kind === "create") pending.create({ name: nm, target: Number(settings.target), blindNil: settings.blindNil !== false });
    else pending.join({ code, name: nm });
  }
  function switchToOnline() {
    if (mode === "online" && table !== pending) table.leave();
    stopPlayback();
    hideOutcome();
    hideBids();
    mode = "online";
    save("mode", mode);
    table = pending;
    pending = null;
    game = freshScreen();
    persist();
    applySettings();
  }
  let lobbyAuto = false;
  let partners = true;
  function onLobby(lb) {
    if (pending && lb) switchToOnline();
    if (mode !== "online") return;
    lobby = lb;
    if (lb.status === "lobby") { lobbyAuto = true; showLobby(); }
    else {
      if (!$("panel-lobby").hidden) { if (lobbyAuto) closeLobbyIfPlaying(); else showLobby(); }
      if (game.shown) { renderSeats(); renderActions(); fitHand(); }
    }
  }
  function closeLobbyIfPlaying() {
    if (lobbyAuto && !$("panel-lobby").hidden) { $("panel-lobby").hidden = true; lobbyAuto = false; }
  }
  function showLobby() {
    const lb = lobby;
    if (!lb) return;
    if ($("panel-lobby").hidden) { openPanel("panel-lobby"); $("lobby-status").textContent = ""; }
    const waiting = lb.status === "lobby";
    const host = lb.you === lb.host;
    $("lobby-code").textContent = lb.code;
    $("lobby-link").textContent = inviteLink(lb.code);
    $("lobby-invite").hidden = !waiting;
    const items = lb.seats.map((x, i) => {
      const li = el("li", i === lb.you ? "you" : "");
      li.append(el("span", "", x.name + (i === lb.you ? " (you)" : "")),
        el("small", "", x.kind === "computer" ? "Computer" : x.away ? "Sitting out" : !x.connected ? "Not connected" : i === lb.host ? "Started the table" : "Here"));
      return li;
    });
    if (waiting && lb.computers) items.push(el("li", "", lb.computers === 1 ? "+ 1 computer player" : `+ ${lb.computers} computer players`));
    $("lobby-seats").replaceChildren(...items);
    $("lobby-host").hidden = !host || !waiting;
    const humans = lb.seats.filter((x) => x.kind === "human").length;
    const showPartners = GAME === "spades" && host && waiting && humans === 2;
    $("lobby-partners").hidden = !showPartners;
    for (const b of $("lobby-partners").children) b.setAttribute("aria-pressed", String((b.dataset.partners === "true") === partners));
    $("lobby-wait").textContent = waiting && !host ? `Waiting for ${lb.seats[lb.host].name} to start the game.` : "";
    $("btn-lobby-close").hidden = waiting;
    $("btn-lobby-leave").textContent = waiting ? "Leave this table" : "Leave the game with friends";
  }
  async function shareInvite() {
    const code = lobby.code;
    const url = inviteLink(code);
    const text = `Come play ${TITLE.toLowerCase()} with me! Table code ${code}.`;
    try {
      if (navigator.share) { await navigator.share({ title: `${TITLE} with friends`, text, url }); return; }
      await navigator.clipboard.writeText(`${text} ${url}`);
      $("lobby-status").textContent = "Copied the invitation. Paste it into a message to your friends.";
      speak("Copied the invitation. Paste it into a message to your friends.");
    } catch (e) {
      if (e && e.name === "AbortError") return;
      $("lobby-status").textContent = "Copy the link above and send it to your friends.";
    }
  }
  function onStatus() { if (mode === "online" && game && game.shown) { renderActions(); fitHand(); } }
  function onOnlineError(e) {
    sending = false;
    if (pending) {
      $("friends-status").textContent = e.message;
      speak(e.message);
      pending.close();
      pending = null;
      return;
    }
    if (mode !== "online") return;
    if (!table.hasSeat()) { save("notice", e.message); goLocal(); return; }
    if (!$("panel-lobby").hidden) { $("lobby-status").textContent = e.message; speak(e.message); }
    else note(e.message);
  }
  function goLocal() {
    mode = "local";
    save("mode", mode);
    save("screen-online", null);
    const q = new URLSearchParams(location.search);
    q.delete("join");
    location.replace(location.pathname + (q.toString() ? "?" + q : ""));
  }
  function leaveOnline() {
    table.leave();
    setTimeout(goLocal, 400);
  }

  // ---------- Help and settings ----------
  const HELP_HEARTS = "Hearts, for four players. Everyone gets 13 cards. The aim is to take as few points as you can: " +
    "each heart is 1 point and the queen of spades is 13. The game ends when someone reaches 100 points, and the lowest score wins. " +
    "| Passing. Before each hand, everyone passes 3 cards: to the left on the first hand, to the right on the second, across the table on the third, " +
    "and no passing on the fourth, then round again. Tap 3 cards, then tap Pass. The cards you were given are marked NEW until the first trick is over. " +
    "| Playing. Whoever has the 2 of clubs leads it to the first trick. Then everyone in turn, going to the left, plays one card. " +
    "You must follow suit: play a card of the suit that was led if you have one. If you don't, you can play any card. " +
    "The highest card of the suit that was led wins the trick, and whoever wins it leads the next one. Aces are high. " +
    "Nobody may play a heart or the queen of spades on the first trick, unless they have nothing else. " +
    "Hearts can't be led until a heart has been played, which is called breaking hearts. " +
    "| Shooting the moon. If you take every heart and the queen of spades, all 26 points, you score nothing and everyone else gets 26. The computer players try it when they have very strong cards, and they try to stop anyone else who seems to be doing it. To stop someone, take just one trick with a point in it. " +
    "| On screen. Everyone keeps the same place around the table: the player across from you at the top, the players on your left and right at the sides, and you at the bottom. " +
    "Each card played shows in its player's box. Once a card is led, its suit shows large at the top left of the table. Whoever leads the trick has an L in the top left corner of their box (from when they have the lead), across from the D for the dealer. The next player's place is outlined. The bottom corners show the tricks they've taken (left) and their points this hand (right, in red). Tap a player to hear their cards left, tricks, points and score. Cards you can't play are dimmed. Tap a card to choose it, then tap Play. " +
    "Tap Hint for a suggestion and the reason. To play without hints, tap Menu, then No hints. Tap Tricks to see every trick so far, and Scores for the score of every hand. " +
    "Hold any card to see it big. To play with friends on their own phones or computers, tap Menu, then Play with friends.";
  const HELP_SPADES = "Spades, for four players in two teams. Your partner sits across from you. Everyone gets 13 cards. " +
    "| Bidding. Before play, each player bids how many tricks they think they'll take, starting to the left of the dealer. " +
    "Your team's bid is your bid and your partner's added together. You can also bid nil: you promise to take no tricks at all. " +
    "| Playing. The player to the left of the dealer leads first. Everyone in turn, going to the left, plays one card. " +
    "You must follow suit if you can. If you can't, you can play any card, including a spade. Spades are trumps: any spade beats every card of the other suits. " +
    "Otherwise the highest card of the suit that was led wins. Aces are high. Whoever wins a trick leads the next. " +
    "Spades can't be led until a spade has been played, which is called breaking spades, unless you have only spades. " +
    "| Scoring. If your team takes at least as many tricks as it bid, it scores 10 points for each trick bid, plus 1 for each extra trick. " +
    "Extra tricks are called bags; every 10 bags costs your team 100 points. If your team takes fewer tricks than it bid, it loses 10 points for each trick bid. " +
    "A nil bid scores 100 if that player takes no tricks, and loses 100 if they take any; a nil bidder's tricks count as bags and don't help the partner's bid. " +
    "| Blind nil. When your team is 100 or more points behind, you may bid blind nil before looking at your cards: your cards stay face down until you choose Bid blind nil or Look at my cards. " +
    "Blind nil scores 200 if you take no tricks and loses 200 if you take any. After the bidding, you give your partner 2 cards and your partner gives you 2. Only one player on a team can bid it; you decide before a computer partner does. You can turn it off in the Menu. " +
    "The first team to reach 500 wins. A team that falls to minus 200 loses. " +
    "| On screen. Everyone keeps the same place around the table: your partner across from you at the top, with a double border, the other team on your left and right, and you at the bottom. " +
    "Once a card is led, its suit shows large at the top left of the table. Each card played shows in its player's box, and whoever leads the trick has an L in the top left corner of their box, from when they have the lead (the D is the dealer). Each box shows that player's bid in its bottom left corner (BN means blind nil) and the number of tricks they've won in the bottom right. Tap a player to hear their cards left, bid and tricks. Cards you can't play are dimmed. Tap a card to choose it, then tap Play. Tap Hint for a suggestion and the reason. To play without hints, tap Menu, then No hints. " +
    "Tap Tricks to see every trick so far, and Scores for the score of every hand. Hold any card to see it big. " +
    "To play with friends on their own phones or computers, tap Menu, then Play with friends. Two friends can sit as partners.";

  function applySettings() {
    ui.applySettings();
    $("btn-new").textContent = mode === "online" ? "Leave the game with friends" : "Start a new game";
    $("btn-friends").textContent = mode === "online" ? "👥 Your table with friends" : "👥 Play with friends";
    // What a new game will be. With friends that's settled when the table starts.
    if ($("new-options")) {
      $("new-options").hidden = mode === "online";
      const now = game && game.shown && !over() ? t().target : null;
      $("target-now").hidden = !now || now === Number(settings.target);
      $("target-now").textContent = `The game you're playing now still goes to ${now}. Start a new game to play to ${settings.target}.`;
    }
    $("menu-stats").textContent = stats.games ? `Games finished: ${fmt(stats.games)}. You've won ${fmt(stats.won)}.` : "";
  }
  function onSettingChange(key, value) {
    if (game && game.shown) render();
    if (key === "hints" && !value && game && /Hints will appear here/.test(game.msg)) setMessage("Playing silently.");
    if (key === "silent" && value) setMessage(`Playing silently.${settings.hints ? " Hints will appear here." : ""}`);
    applySettings();
    if (key === "target") { speak(`New games go to ${value}.` + ($("target-now") && !$("target-now").hidden ? ` ${$("target-now").textContent}` : "")); return false; }
    if (key === "blindNil") { speak(value ? "Blind nil is allowed in new games." : "No blind nil in new games."); return false; }
    return undefined;
  }

  // ---------- Wiring ----------
  // The very first time: choose how to play.
  const first = ui.firstTime({
    choices: () => [...($("new-options") ? [$("new-options")] : []), document.querySelector('[data-setting="pace"]').closest(".setting"), ...ui.looks()],
    start: () => newGame(),
    help: () => ui.showHelp(HEARTS ? HELP_HEARTS : HELP_SPADES),
    friends: () => showFriends(""),
    friendsText: "👥 Play with friends",
  });
  const askFirst = () => { if (mode === "local" && !table.hasGame()) first.show(); };

  function init() {
    applySettings();
    const params = new URLSearchParams(location.search);
    const joinCode = (params.get("join") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (mode === "online") {
      table = SERVER ? remoteTable() : null;
      if (!table || !table.hasSeat()) { if (table) table.close(); mode = "local"; save("mode", mode); }
    }
    if (mode === "online") {
      game = Object.assign(freshScreen(), load("screen-online", null) || {}, { queue: [], sel: [] });
      if (game.shown) ME = game.shown.me;
      render();
    } else initLocal();
    applySettings();
    const notice = load("notice", null);
    if (notice) { save("notice", null); setMessage(notice); render(); }
    if (joinCode && !(mode === "online" && table.code === joinCode)) showFriends(joinCode);
    else askFirst();
    setInterval(tickClock, 1000);
    wire();
  }
  function initLocal() {
    table = window.TricksLocal.create({ game: GAME, load, save, opponents: OPPONENTS, onFrames });
    game = Object.assign(freshScreen(), load("screen", null) || {}, { sel: [] });
    if (!table.hasGame()) { game = freshScreen(); render(); }      // the first time: init asks how to play
    else {
      if (!game.queue.length || !game.shown) game.shown = table.current();
      ME = game.shown.me;
      game.hold = false;
      render();
      if (game.queue.length) playTimer = setTimeout(playNext, 400);
      else outcomeSoon();
    }
  }

  function wire() {
    $("btn-score").addEventListener("click", showScores);
    $("btn-scores").addEventListener("click", showScores);
    $("btn-hint").addEventListener("click", hint);
    $("btn-bid-hint").addEventListener("click", hint);
    $("btn-tricks").addEventListener("click", showTricks);
    // Tapping a player's box (yours too) tells about them.
    PLACE.forEach((pl, k) => {
      const box = $("seat-" + pl);
      const tellAbout = () => {
        if (!game || !game.shown) return;
        const tb = t();
        const n = seatNote((k + ME) % 4, seatStatus((k + ME) % 4), (game.hold || over()) && tb.lastTrick && tb.phase !== "bid");
        note(n.text, "", n.cards, corners((k + ME) % 4));
      };
      box.addEventListener("click", tellAbout);
      box.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tellAbout(); } });
    });
    $("trick-label").addEventListener("click", showTricks);
    $("led").addEventListener("click", showLed);
    $("btn-outcome-next").addEventListener("click", nextHand);
    $("btn-outcome-scores").addEventListener("click", () => { hideOutcome(); showScores(); });
    $("btn-outcome-ok").addEventListener("click", hideOutcome);
    if (!HEARTS && $("bids-box")) {
      $("btn-bids-ok").addEventListener("click", () => hideBids(true));
      $("bids-head").addEventListener("click", () => tell(bidsWords()));
    }
    $("btn-note-ok").addEventListener("click", () => { stopSpeech(); hideNote(); });
    $("outcome-head").addEventListener("click", () => { const o = outcomeParts(); tell(`${o.head.replace("🏆 ", "")}. | ${o.sub} | ${scoreWords()}`); });
    $("btn-scores-hear").addEventListener("click", () => speak(scoreWords()));
    $("btn-menu").addEventListener("click", () => { applySettings(); openPanel("panel-menu"); });
    $("btn-help").addEventListener("click", () => ui.showHelp(HEARTS ? HELP_HEARTS : HELP_SPADES));
    $("btn-new").addEventListener("click", () => {
      $("confirm-text").textContent = mode === "online" ? "Leave the game with friends, and go back to playing the computer?"
        : `Start a new game to ${settings.target} points? The scores go back to 0.`;
      $("btn-confirm-yes").textContent = mode === "online" ? "Yes, leave" : "Yes, new game";
      openPanel("panel-confirm");
    });
    $("btn-confirm-yes").addEventListener("click", () => (mode === "online" ? leaveOnline() : newGame()));
    $("btn-friends").addEventListener("click", () => { if (mode === "online") { lobbyAuto = false; showLobby(); } else showFriends(""); });
    $("btn-friends-create").addEventListener("click", () => friendsGo("create"));
    $("btn-friends-join").addEventListener("click", () => friendsGo("join"));
    $("friends-code").addEventListener("keydown", (e) => { if (e.key === "Enter") friendsGo("join"); });
    $("btn-lobby-share").addEventListener("click", shareInvite);
    $("lobby-partners").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-partners]");
      if (!b) return;
      partners = b.dataset.partners === "true";
      showLobby();
      speak(b.textContent);
    });
    $("btn-lobby-start").addEventListener("click", () => {
      $("lobby-status").textContent = "Starting…";
      table.start({ partners: GAME === "spades" && partners, target: Number(settings.target), blindNil: settings.blindNil !== false });
    });
    $("btn-lobby-leave").addEventListener("click", () => {
      if (lobby && lobby.status === "lobby") leaveOnline();
      else $("btn-new").click();
    });
    $("btn-lobby-close").addEventListener("click", () => { $("panel-lobby").hidden = true; });
    $("message").addEventListener("click", () => speak(Cards.speakable(game.msg)));
    $("btn-info").addEventListener("click", () => {
      settings.showInfo = !infoShown();
      save("settings", settings);
      render();
      if (settings.showInfo) speak(Cards.speakable(game.msg));
    });
    let wasNarrow = narrow();
    window.addEventListener("resize", () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); if (game.shown) render(); } else fitHand(); });
    for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", () => { stopSpeech(); closePanels(); askFirst(); });
    ui.wireChoices(onSettingChange);
    ui.initVoices($("voice-select"), $("btn-test-voice"), HEARTS ? "Hank plays the queen of spades. Rose takes the trick." : "Hank bids 3. Rose plays the ace of spades.");
    ui.registerServiceWorker();
  }

  // Exposed for automated tests only.
  window.__tricks = {
    get game() { return game; },
    setAiDelay(ms) { playDelay = ms; },
    render() { render(); },
  };

  init();
})();
