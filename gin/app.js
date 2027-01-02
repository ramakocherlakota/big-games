/* Gin Rummy against the computer or with a friend, built for low vision.
   Rules and computer strategy live in engine.js; this file is the table, the turn
   flow, speech and hints. Progress is kept in localStorage.

   A game with a friend runs on the server (table.js, ../shared/friends.js, server/poker),
   which sends the game as you may see it after each move, in the same shape as here:
   "cpu" is then your friend. The computer calls itself "I"; a friend goes by name. */
(function () {
  "use strict";
  const G = window.Gin;
  const Cards = window.Cards;
  const VS = Cards.VS;
  const ui = window.CardUI.create({
    prefix: "gin.v1.",
    defaults: { level: "medium", meldsFirst: true, sortBy: "suit" },
  });
  const { settings, load, save, speak, stopSpeech, cardEl, showZoom, hideZoom, openPanel, closePanels } = ui;
  // Older versions had one "order" setting: melds / suit / rank.
  if (settings.order) {
    settings.meldsFirst = settings.order === "melds";
    settings.sortBy = settings.order === "rank" ? "rank" : "suit";
    delete settings.order;
    save("settings", settings);
  }
  const stats = Object.assign({ games: 0, won: 0 }, load("stats", {}));
  let game = load("game", null);
  let selected = null;     // card chosen for discarding (not saved)
  let cpuTimer = null;
  let cpuDelay = 1100;     // pause before the computer moves, so you can follow along

  // With a friend:
  let sending = false;     // a move sent, waiting for the server
  let asked = false;       // you've asked for the next hand
  let queue = [], queueTimer = null, nextShow = 0;    // moves still to be shown, one at a time
  let heldHand = false;    // the next hand began while you were still at the last one's result
  let resultHeard = 0;     // about when the result has been read out
  let warned = 999;        // seconds left when you were last told about the time
  const friends = window.Friends.create({
    ui, game: "gin", title: "Gin Rummy",
    note: "Each move has two minutes. If time runs out, the computer plays that move for you.",
    onSwitch() { clearTimeout(cpuTimer); game = null; queue = []; selected = null; sending = asked = heldHand = false; save("game-online", null); applySettings(); },
    onFrames, onChange() { if (game) renderActions(); },
    onNotice(text) { if (text && game) { setMessage(text); speakIf(text); } },
    onError(text) { sending = asked = false; if (game) { setMessage(text); speak(text); render(); } },
  });
  // The other player: "I", or a friend's name; and a verb to go with it.
  const them = () => game.names.cpu;
  const They = () => (friends.online ? them() : "I");
  const Me = () => (friends.online ? them() : "Me");
  const me = () => (friends.online ? them() : "me");
  const verb = (v) => (friends.online ? v + "s" : v);
  const isAsked = () => friends.online && (asked || friends.asked());

  const other = (who) => (who === "you" ? "cpu" : "you");
  const top = () => game.discard[game.discard.length - 1];
  const persist = () => save(friends.online ? "game-online" : "game", game);

  const name = (c) => G.cardName(c);
  const short = (c) => G.RANK_LABELS[G.rank(c)] + G.SUIT_SYMBOLS[G.suit(c)] + VS;
  const list = Cards.list;
  const plural = Cards.plural;

  // ---------- Game setup ----------
  function newGame() {
    game = {
      scores: { you: 0, cpu: 0 },
      wins: { you: 0, cpu: 0 },
      dealer: "cpu",           // you get the first choice of the up card in game one
      handNo: 0,
      over: false,
    };
    startHand();
  }

  function startHand() {
    game.lastMove = "";
    const deck = G.shuffled();
    const hands = { you: [], cpu: [] };
    for (let i = 0; i < 10; i++) {
      hands[other(game.dealer)].push(deck.pop());
      hands[game.dealer].push(deck.pop());
    }
    const up = deck.pop();
    Object.assign(game, {
      handNo: game.handNo + 1,
      deck, hands,
      discard: [up],
      seen: [up],
      youPicked: [], cpuPicked: [],
      phase: "upcard",
      upTurn: other(game.dealer),
      passes: 0,
      mustDraw: false,
      justTaken: null,
      customOrder: null,       // her own arrangement of the loose cards, if she made one
      drawn: null,
      result: null,
      msg: "",
    });
    selected = null;
    closePanels();
    persist();
    if (game.upTurn === "cpu") {
      setMessage(`New hand. I deal. The first card up is the ${short(up)}.`);
      render();
      scheduleCpu();
    } else {
      const say = `New hand. ${game.dealer === "cpu" ? "I dealt" : "You dealt"}. ` +
        `The first card up is the ${name(up)}. You get first choice: take it, or pass.`;
      setMessage(`New hand. The first card up is the ${short(up)}. Take it, or pass?`);
      render();
      speakIf(say);
    }
  }

  // ---------- With a friend ----------
  function send(move) {
    if (sending) return;
    sending = true;
    friends.act(move);
    renderActions();
  }
  function onFrames(frames, o) {
    if (o.reset) {
      // The table as it is now: the first time, or after the connection came back.
      queue = [];
      heldHand = false;
      const v = frames[frames.length - 1].view;
      const same = game && game.key === JSON.stringify(v);
      const sameHand = game && game.gameNo === v.gameNo && game.handNo === v.handNo;
      sending = false;
      asked = friends.asked();
      take(v);
      if (!sameHand) closePanels();
      if (!same || !game.msg) setMessage(whereWeAre());
      persist();
      render();
      if (game.phase === "over" && !isAsked()) showResult(false);
      return;
    }
    queue.push(...frames);
    showNextFrame();
  }
  function showNextFrame() {
    clearTimeout(queueTimer);
    if (!queue.length) return;
    const e = queue[0].events[0];
    // A new hand waits until you've finished with the result of the last one.
    if (e.type === "hand" && game && game.phase === "over" && !isAsked()) { nextHandStarted(); return; }
    const wait = nextShow - Date.now();
    if (wait > 0) { queueTimer = setTimeout(showNextFrame, wait); return; }
    sending = false;
    if (e.type === "hand") { asked = heldHand = false; closePanels(); }
    take(queue.shift().view);
    game.playedForYou = !!e.auto && e.player === "you";
    const said = narrate(e);
    setMessage(said.show);
    persist();
    render();
    if (game.phase === "over") {
      resultHeard = Date.now() + (settings.silent ? 0 : resultText().say.length * 90 / (Number(settings.rate) || 0.85));
      showResult(true);
    } else speakIf(said.say);
    nextShow = Date.now() + (settings.silent || !settings.autoSpeak ? cpuDelay : cpuDelay + said.say.length * cpuDelay / 20);
    showNextFrame();
  }
  // Your friend didn't wait any longer: the time for your move may be running, so say so.
  function nextHandStarted() {
    if (heldHand) return;
    heldHand = true;
    nextLabel();
    // Not on top of the result, if that's still being read out.
    setTimeout(() => { if (heldHand) speakIf("The next hand has started. Tap the button to go to it."); }, Math.max(0, resultHeard - Date.now()));
  }
  function nextLabel() {
    $("btn-next").textContent = heldHand ? "The next hand has started: go to it" : game.over ? "New game" : "Next hand";
  }
  // Put what the server sent on the table, keeping your own arrangement of the cards.
  function take(v) {
    const old = game && game.gameNo === v.gameNo && game.handNo === v.handNo ? game : {};
    game = Object.assign({ customOrder: old.customOrder || null, theirMove: old.theirMove || "", lastMove: old.lastMove || "", msg: old.msg || "", key: JSON.stringify(v) }, v);
    if (game.phase !== "discard" || !game.hands.you.includes(selected)) selected = null;
  }
  // One move, in words: { show, say }. If time ran out, it wasn't your own choice, so say that first.
  function narrate(e) {
    const said = moveText(e), pre = game.playedForYou ? "The computer played for you. " : "";
    return { show: pre + said.show, say: pre + said.say };
  }
  function moveText(e) {
    const c = e.card === undefined ? "" : short(e.card);
    const both = (show, say) => ({ show, say: Cards.speakable(say || show) });
    const mine = e.player === "you";
    if (e.type === "hand") {
      const first = game.upTurn === "you" ? "You get first choice: take it, or pass." : `${them()} gets first choice.`;
      return both(`New hand. ${mine ? "You" : them()} dealt. The first card up is the ${short(top())}. ${first}`);
    }
    if (e.type === "pass") {
      if (mine) return both(`You passed on the ${c}.${game.passes === 2 ? ` ${them()} draws from the deck.` : ""}`);
      return game.passes === 2 ? both(`${them()} passed on the ${c} too. Draw a card from the deck.`) : both(`${them()} passed on the ${c}. Do you want it? Take it, or pass.`);
    }
    if (e.type === "take" || e.type === "draw") {
      if (mine) return both(`You ${e.type === "take" ? "took" : "drew"} the ${c}.`, `You ${e.type === "take" ? "took" : "drew"} the ${c}. Now tap a card to throw away.`);
      game.theirMove = e.type === "take" ? `took the ${c}` : "drew from the deck";
      game.lastMove = "";
      return both(`${them()} ${game.theirMove}.`);
    }
    if (mine) return both(`You threw away the ${c}.`);
    const how = game.theirMove;
    game.theirMove = "";       // it belongs to this turn only
    game.lastMove = `${them()} ${how ? how + " and " : ""}threw away the ${c}.`;
    return both(`${game.lastMove} Your turn: draw a card.`,
      `${them()} threw away the ${c}. Your turn. Draw from the deck, or take the ${c}.`);
  }
  function whereWeAre() {
    if (game.phase === "over") return "The hand is over.";
    if (game.phase === "discard") return "Your turn: tap a card to throw away.";
    if (game.phase === "draw") return game.mustDraw ? "Your turn: draw a card from the deck." : `${them()} threw away the ${short(top())}. Your turn: draw a card.`;
    if (game.phase === "upcard" && game.upTurn === "you") return `The first card up is the ${short(top())}. Take it, or pass?`;
    return friends.waiting();
  }
  // The next hand, or another game.
  function askNext() {
    asked = true;
    closePanels();
    stopSpeech();
    if (queue.length) showNextFrame();
    else friends.next();
    if (isAsked()) render();
  }

  function speakIf(text) { if (settings.autoSpeak) speak(text); }

  // ---------- Your moves ----------
  function takeUpcard() {
    if (game.phase !== "upcard" || game.upTurn !== "you") return;
    takeFromDiscard();
  }

  function pass() {
    if (game.phase !== "upcard" || game.upTurn !== "you") return;
    if (friends.online) { send({ type: "pass" }); return; }
    game.passes++;
    if (game.passes === 1) {
      game.upTurn = "cpu";
      setMessage(`You passed on the ${short(top())}.`);
      persist();
      render();
      scheduleCpu();
    } else {
      // Both passed: the non-dealer must draw from the deck. You passed second,
      // so you're the dealer and I (the non-dealer) draw.
      game.phase = "cpu";
      setMessage(`You passed too. I'll draw from the deck…`);
      persist();
      render();
      scheduleCpu();
    }
  }

  function drawFromDeck() {
    if (game.phase !== "draw") return;
    if (friends.online) { send({ type: "draw" }); return; }
    const c = game.deck.pop();
    game.hands.you.push(c);
    game.drawn = c;
    game.justTaken = null;
    game.mustDraw = false;
    game.phase = "discard";
    selected = null;
    setMessage(`You drew the ${short(c)}.`);
    persist();
    render();
    speakIf(`You drew the ${name(c)}. Now choose a card to throw away.`);
  }

  function takeFromDiscard() {
    if (!(game.phase === "draw" && !game.mustDraw) && !(game.phase === "upcard" && game.upTurn === "you")) return;
    if (friends.online) { send({ type: "take" }); return; }
    const c = game.discard.pop();
    game.hands.you.push(c);
    game.youPicked.push(c);
    game.drawn = c;
    game.justTaken = c;
    game.phase = "discard";
    selected = null;
    setMessage(`You took the ${short(c)}.`);
    persist();
    render();
    speakIf(`You took the ${name(c)}. Now choose a card to throw away.`);
  }

  function tapCard(c) {
    if (game.phase === "discard" && !sending) {
      if (selected === c) {
        speak(`${name(c)} is chosen. Tap the Discard button to throw it away.`);
        return;
      }
      selected = c;
      render();
      if (!settings.speakCards) return;
      if (c === game.justTaken) {
        speak(`${name(c)}. You just took this card, so you can't throw it straight back.`);
        return;
      }
      const after = G.best(game.hands.you.filter((x) => x !== c)).value;
      let say = `${name(c)} chosen. Tap Discard to throw it away.`;
      if (after === 0) say += " If you throw this one, you have gin!";
      else if (after <= 10) say += ` Or knock: your deadwood would be ${after}.`;
      speak(say);
    } else if (settings.speakCards) {
      speak(cardRole(c));
    }
  }

  function cardRole(c) {
    const b = G.best(game.hands.you);
    const m = b.melds.find((x) => x.includes(c));
    return m ? `${name(c)}. Part of ${G.describeMeld(m)}.` : `${name(c)}. A loose card, ${plural(G.value(c), "point")}.`;
  }

  function discard(knock) {
    if (game.phase !== "discard" || selected === null || selected === game.justTaken) return;
    const c = selected;
    const rest = game.hands.you.filter((x) => x !== c);
    const dw = G.best(rest).value;
    if (knock && dw > 10) return;
    if (friends.online) { send({ type: "discard", card: c, knock }); return; }
    game.hands.you = rest;
    game.discard.push(c);
    game.seen.push(c);
    game.drawn = null;
    game.justTaken = null;
    selected = null;
    if (knock) {
      resolveKnock("you");
      return;
    }
    if (game.deck.length <= 2) { handDrawn(); return; }
    game.phase = "cpu";
    setMessage(`You threw away the ${short(c)}.`);
    persist();
    render();
    scheduleCpu();
  }

  // ---------- Computer's moves ----------
  function ctx() {
    return { level: settings.level, stockLeft: game.deck.length, seen: game.seen, oppPicked: game.youPicked,
      oppThrown: thrownBy("you"), mineThrown: thrownBy("cpu") };
  }
  // The Hard player looks ahead (hard.js); the others go by simple rules (engine.js).
  const player = () => (settings.level === "hard" ? window.GinHard : G);

  // Who threw away each card there has been on the pile: "you", "cpu", or "" for the first one turned up.
  function throwers() {
    // The deal passes on as soon as a hand is won.
    const dealer = game.phase === "over" && game.result && game.result.type !== "draw" ? other(game.dealer) : game.dealer;
    // You take turns from the first throw, by whoever took the first card (or had to draw).
    const first = game.passes === 1 ? dealer : other(dealer);
    return game.seen.map((c, i) => ({ card: c, who: i === 0 ? "" : i % 2 ? first : other(first) }));
  }
  const thrownBy = (who) => throwers().filter((x) => x.who === who).map((x) => x.card);

  function scheduleCpu() {
    clearTimeout(cpuTimer);
    cpuTimer = setTimeout(cpuAct, cpuDelay);
  }

  function cpuAct() {
    if (friends.online) return;
    if (game.phase === "upcard" && game.upTurn === "cpu") {
      const c = top();
      if (player().shouldTake(game.hands.cpu, c, ctx())) {
        cpuTakeAndDiscard(c, `I'll take the ${name(c)}.`, `I took the ${short(c)}`);
        return;
      }
      game.passes++;
      if (game.passes === 1) {
        game.upTurn = "you";
        setMessage(`I passed on the ${short(c)}. Do you want it?`);
        persist();
        render();
        speakIf(`I pass on the ${name(c)}. Do you want it? Take it, or pass.`);
      } else {
        // Both passed: the non-dealer must draw from the deck. I passed second,
        // so I'm the dealer and you (the non-dealer) draw.
        game.phase = "draw";
        game.mustDraw = true;
        setMessage(`I passed on the ${short(c)} too. Draw a card from the deck.`);
        persist();
        render();
        speakIf(`I pass on the ${name(c)} too. Since we both passed, you draw from the deck.`);
      }
      return;
    }
    if (game.phase !== "cpu") return;
    const c = top();
    if (game.passes === 2 && game.discard.length && game.seen.length === 1) {
      // First turn after we both passed on the up card: I must draw from the deck.
      game.hands.cpu.push(game.deck.pop());
      cpuDiscard(null, "I drew from the deck.", "I drew from the deck");
      return;
    }
    if (player().shouldTake(game.hands.cpu, c, ctx())) {
      cpuTakeAndDiscard(c, `I took your ${name(c)}.`, `I took the ${short(c)}`);
    } else {
      game.hands.cpu.push(game.deck.pop());
      cpuDiscard(null, "I drew from the deck.", "I drew from the deck");
    }
  }

  function cpuTakeAndDiscard(c, say, show) {
    game.discard.pop();
    game.hands.cpu.push(c);
    game.cpuPicked.push(c);
    cpuDiscard(c, say, show);
  }

  function cpuDiscard(taken, say, show) {
    const m = player().chooseDiscard(game.hands.cpu, ctx(), taken);
    game.hands.cpu = game.hands.cpu.filter((x) => x !== m.discard);
    game.discard.push(m.discard);
    game.seen.push(m.discard);
    if (m.knock) {
      resolveKnock("cpu", `${say} I threw away the ${name(m.discard)}, and ${m.gin ? "I have gin!" : "I'm knocking."}`);
      return;
    }
    if (game.deck.length <= 2) { handDrawn(); return; }
    game.phase = "draw";
    game.mustDraw = false;
    const d = top();
    game.lastMove = `${show} and threw away the ${short(d)}.`;
    setMessage(`${game.lastMove} Your turn: draw a card.`);
    persist();
    render();
    speakIf(`${say} I threw away the ${name(d)}. Your turn. Draw from the deck, or take the ${name(d)}.`);
  }

  // ---------- End of a hand ----------
  function resolveKnock(knocker, lead) {
    const defender = other(knocker);
    const r = G.scoreKnock(game.hands[knocker], game.hands[defender]);
    const winner = r.winner === "knocker" ? knocker : defender;
    game.scores[winner] += r.points;
    game.wins[winner]++;
    game.result = { type: r.kind, knocker, winner, points: r.points, detail: r, lead: lead || "" };
    finishHand();
  }

  function handDrawn() {
    game.result = { type: "draw" };
    finishHand();
  }

  function finishHand() {
    game.phase = "over";
    const res = game.result;
    if (res.type !== "draw") {
      if (game.scores.you >= 100 || game.scores.cpu >= 100) {
        const w = game.scores.you >= 100 ? "you" : "cpu";
        const t = G.gameTotals({ a: game.scores.you, b: game.scores.cpu }, { a: game.wins.you, b: game.wins.cpu }, w === "you" ? "a" : "b");
        game.over = true;
        game.final = { winner: w, you: t.totals.a, cpu: t.totals.b, shutout: t.shutout };
        stats.games++;
        if (w === "you") stats.won++;
        save("stats", stats);
      }
      game.dealer = other(game.dealer);  // the deal alternates
    }
    // On a drawn hand, the same dealer deals again.
    persist();
    render();
    showResult(true);
  }

  function resultText() {
    const t = handText();
    if (game.playedForYou) t.say = "The computer played your last move for you. " + t.say;
    return t;
  }
  function handText() {
    const res = game.result;
    if (res.type === "draw") {
      return { title: "No winner", say: "The deck is down to two cards and nobody knocked, so this hand doesn't count. Same dealer deals again." };
    }
    const d = res.detail;
    const you = res.knocker === "you" ? d.knocker : d.defender;
    const cpu = res.knocker === "cpu" ? d.knocker : d.defender;
    const laid = d.defender.laid;
    const laidText = laid.length ? ` after laying off the ${list(laid.map(name))}` : "";
    let title, say;
    if (res.knocker === "you") {
      if (res.type === "gin") {
        title = "Gin! You win the hand";
        say = `Gin! ${They()} had ${cpu.value} deadwood. You score ${res.points} points, including the 25-point gin bonus.`;
      } else if (res.type === "undercut") {
        title = `Undercut! ${They()} ${verb("win")} the hand`;
        say = `You knocked with ${you.value} deadwood, but ${They()} had only ${cpu.value}${laidText}. That's an undercut: ${They()} ${verb("score")} ${res.points} points, including the 25-point bonus.`;
      } else {
        title = "You knocked and won the hand";
        say = `You knocked with ${you.value} deadwood. ${They()} had ${cpu.value}${laidText}. You score ${res.points} points.`;
      }
    } else {
      const lead = friends.online ? `${them()} threw away the ${name(top())}, and ${res.type === "gin" ? "has gin!" : "knocked."} ` : res.lead ? res.lead + " " : "";
      if (res.type === "gin") {
        title = `${They()} went gin`;
        say = `${lead}You had ${you.value} deadwood. ${They()} ${verb("score")} ${res.points} points, including the 25-point gin bonus.`;
      } else if (res.type === "undercut") {
        title = `You undercut ${me()}! You win the hand`;
        say = `${lead}${They()} had ${cpu.value} deadwood, but you had only ${you.value}${laidText}. You score ${res.points} points, including the 25-point undercut bonus.`;
      } else {
        title = `${They()} knocked and won the hand`;
        say = `${lead}${They()} had ${cpu.value} deadwood. You had ${you.value}${laidText}. ${They()} ${verb("score")} ${res.points} points.`;
      }
    }
    say += ` The score is you ${game.scores.you}, ${me()} ${game.scores.cpu}.`;
    if (game.over) {
      const f = game.final;
      title = f.winner === "you" ? "You won the game!" : `${They()} won the game`;
      say += ` ${f.winner === "you" ? "You" : They()} reached 100. With bonuses for winning the game and for each hand won` +
        `${f.shutout ? ", doubled for a shutout" : ""}, the final score is you ${f.you}, ${me()} ${f.cpu}.`;
    }
    return { title, say };
  }

  // ---------- Hints ----------
  // Hints come from the Hard player, whatever level the computer plays at. It sees what you
  // can see. The same position always gives the same hint.
  function hintCtx() {
    let a = game.hands.you.reduce((n, c) => (n * 53 + c) >>> 0, game.seen.length);
    return {
      stockLeft: game.deck.length, seen: game.seen, oppPicked: game.cpuPicked,
      oppThrown: thrownBy("cpu"), mineThrown: thrownBy("you"),
      random: () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; },
    };
  }
  // A card the other player picked up (and still has) that this one goes with.
  function helpsThem(c) {
    const held = pickedUp("cpu").filter((x) => !x.back).map((x) => x.card);
    return held.find((x) => G.rank(x) === G.rank(c) || (G.suit(x) === G.suit(c) && Math.abs(G.rank(x) - G.rank(c)) <= 2));
  }
  let hinted = null;               // the hint in the message box, when playing silently
  function hint() {
    if (game.phase === "upcard" && game.upTurn === "you" || game.phase === "draw") {
      const c = top();
      if (game.phase === "draw" && game.mustDraw) return tell("Draw a card from the deck. That's the only choice right now.");
      if (window.GinHard.shouldTake(game.hands.you, c, hintCtx())) {
        const why = G.takeReason(game.hands.you, c);
        tell(`Take the ${name(c)}: ${why || "it lowers your deadwood enough to think about knocking"}.`);
      } else {
        tell(`${game.phase === "upcard" ? "Pass" : "Draw from the deck"}. ` + (G.takeReason(game.hands.you, c)
          ? `The ${name(c)} would go in a meld, but it doesn't help you enough.`
          : `The ${name(c)} doesn't fit with your cards.`));
      }
      return;
    }
    if (game.phase === "discard") {
      const m = window.GinHard.chooseDiscard(game.hands.you, hintCtx(), game.justTaken);
      selected = m.discard;
      render();
      if (m.gin) return tell(`Throw away the ${name(m.discard)} and you have gin! I've chosen it for you. Tap Gin.`);
      if (m.knock) {
        return tell(`You can knock! Throw away the ${name(m.discard)} and your deadwood will be ${m.deadwood}. ` +
          "I've chosen it for you. Tap Knock, or keep playing for gin with Discard.");
      }
      const b = G.best(game.hands.you);
      const c = m.discard;
      const near = b.deadwood.some((x) => x !== c && (G.rank(x) === G.rank(c) ||
        (G.suit(x) === G.suit(c) && Math.abs(G.rank(x) - G.rank(c)) <= 2)));
      let why = "";
      if (b.deadwood.includes(c)) {
        why = `It's a loose card worth ${plural(G.value(c), "point")}` +
          (near ? ", and your other near-melds are more promising. " : ", and it isn't close to a meld. ");
      }
      // The obvious card to throw would help the other player?
      const plain = G.chooseDiscard(game.hands.you, Object.assign({ level: "medium" }, hintCtx()), game.justTaken).discard;
      const mate = plain === c ? undefined : helpsThem(plain);
      if (mate !== undefined && helpsThem(c) === undefined) {
        why += `Keep the ${name(plain)} for now: ${They()} picked up the ${name(mate)}, so it could help ${friends.online ? them() : "me"}. `;
      }
      // You could knock, but it's better to wait.
      if (m.deadwood <= 10) why += `You could knock with ${m.deadwood}, but it looks better to wait for gin, or for ${friends.online ? them() : "me"} to knock with more. `;
      tell(`Throw away the ${name(c)}. ${why}I've chosen it for you. Tap Discard if you agree.`);
      return;
    }
    if (game.phase === "cpu" || (game.phase === "upcard" && game.upTurn === "cpu")) return tell(friends.online ? `It's ${them()}'s turn.` : "It's my turn. One moment.");
    tell("The hand is over.");
  }

  // Things she asked to hear: spoken normally, shown in the message box when silent.
  function tell(text) {
    if (settings.silent) setMessage(text.replace(/\s*\|\s*/g, " "));
    else speak(text);
  }

  function handSpeech() {
    const b = G.best(game.hands.you);
    const parts = [];
    if (b.melds.length) parts.push("You have " + list(b.melds.map(G.describeMeld)) + ".");
    else parts.push("You have no melds yet.");
    if (b.deadwood.length) parts.push(`Loose cards: ${list(b.deadwood.map(name))}.`);
    parts.push(`Your deadwood is ${b.value}.`);
    if (game.hands.you.length === 10 && b.value <= 10) parts.push("That's low enough to knock, once you've drawn.");
    return parts.join(" ");
  }

  function scoreSpeech() {
    return `The score is you ${game.scores.you}, ${me()} ${game.scores.cpu}. First to 100 wins. ` +
      `Hands won: you ${game.wins.you}, ${me()} ${game.wins.cpu}. There are ${plural(game.deck.length, "card")} left in the deck.` +
      (friends.online ? "" : ` I'm playing at ${settings.level} level.`);
  }

  // The discard pile, by suit and by who threw each card away: [{ who, cards }] for a suit.
  function playedIn(s) {
    const last = new Map(throwers().map((x) => [x.card, x.who]));     // a card can go back on the pile
    const cards = game.discard.filter((c) => G.suit(c) === s).sort(G.byRank);
    return ["you", "cpu", ""].map((who) => ({ who, cards: cards.filter((c) => (last.get(c) || "") === who) })).filter((x) => x.cards.length);
  }
  const rankNames = (cards) => list(cards.map((c) => G.RANK_NAMES[G.rank(c)]));
  const suitSpeech = (s) => playedIn(s).map((x) => (x.who === "" ? `the first card up was the ${rankNames(x.cards)}`
    : `${x.who === "you" ? "you" : They()} threw the ${rankNames(x.cards)}`)).join("; ");
  // Cards someone picked up, and which of those they've thrown away since.
  function pickedUp(who) {
    const cards = who === "you" ? game.youPicked : game.cpuPicked;
    return cards.map((c) => ({ card: c, back: thrownBy(who).includes(c) }));
  }
  function pickedSpeech(who) {
    const all = pickedUp(who), back = all.filter((x) => x.back);
    const I = who === "you" ? "You" : They();
    if (!all.length) return `${who === "you" ? "You haven't" : friends.online ? `${them()} hasn't` : "I haven't"} picked up anything from the pile.`;
    return `${I} picked up the ${list(all.map((x) => name(x.card)))}.` + (back.length ? ` ${I} threw the ${list(back.map((x) => name(x.card)))} away again.` : "");
  }
  function playedSpeech() {
    const parts = [0, 1, 2, 3].filter((s) => playedIn(s).length).map((s) => `${G.SUITS[s]}: ${suitSpeech(s)}.`);
    return (parts.length ? "Cards in the discard pile. | " + parts.join(" | ") : "The discard pile is empty.") +
      ` | ${pickedSpeech("you")} | ${pickedSpeech("cpu")}`;
  }

  const HELP = "Gin rummy. Make melds: three or four cards of the same number, or three or more " +
    "cards in a row of the same suit. Aces are low. Cards not in a meld are deadwood: aces count one, " +
    "picture cards ten, others their number. On your turn, draw from the deck or take the top card of " +
    "the discard pile, then throw one card away. When your deadwood is 10 or less after throwing away, " +
    "you can knock to end the hand. The other player then lays any loose cards they can onto the " +
    "knocker's melds. " +
    "Scoring a hand. If the knocker has less deadwood, the knocker scores the difference between the " +
    "two deadwood totals. If the other player has as little deadwood as the knocker, or less, that's an " +
    "undercut: the other player scores the difference plus a 25-point bonus. Knocking with no deadwood " +
    "at all is gin: the knocker scores the other player's deadwood plus a 25-point bonus, and no cards " +
    "can be laid off. " +
    "Winning the game. The game ends when someone reaches 100 points. The winner then gets a 100-point " +
    "game bonus, and each player gets 25 points for every hand they won. If the loser didn't win a " +
    "single hand, that's a shutout, and the winner's total is doubled. " +
    "Tap any card to hear it, tap Your hand to hear your melds, and tap Hint for a suggestion. To play without hints, tap Menu, then No hints. " +
    "To play with a friend on their own phone, tablet or computer, tap Menu, then Play with a friend.";

  const showHelp = () => ui.showHelp(HELP);

  // ---------- Rendering ----------
  const $ = (id) => document.getElementById(id);

  // With "melds first", runs and sets come first in boxes and the loose cards follow,
  // sorted by suit or by number. Without it, the whole hand is sorted that way.
  // Cards she has arranged herself keep her order; cards new to the group (a fresh
  // draw) join at the end. Cards no longer in the group drop out of the order.
  function inCustomOrder(cards) {
    const order = game.customOrder.filter((c) => cards.includes(c));
    const rest = cards.filter((c) => !order.includes(c));
    return order.concat(rest);
  }

  function groupsFor(hand) {
    const bySuit = settings.sortBy !== "rank";
    if (!settings.meldsFirst) {
      if (game.customOrder) return [{ cls: "plain movable", cards: inCustomOrder(hand.slice().sort(bySuit ? G.bySuit : G.byRank)) }];
      if (!bySuit) return [{ cls: "plain", cards: hand.slice().sort(G.byRank) }];
      return [0, 1, 2, 3].map((s) => ({ cls: "plain", cards: hand.filter((c) => G.suit(c) === s).sort(G.byRank) }))
        .filter((g) => g.cards.length);
    }
    const b = G.best(hand);
    const melds = b.melds.map((m) => ({ cls: "meld", cards: m.slice().sort(G.isSet(m) ? G.bySuit : G.byRank) }));
    let loose = b.deadwood.slice().sort(bySuit ? G.bySuit : G.byRank);
    if (game.customOrder) loose = inCustomOrder(loose);
    return melds.concat(loose.length ? [{ cls: "loose movable", cards: loose }] : []);
  }

  function render() {
    renderTop();
    renderPiles();
    renderHand();
    renderActions();
    drawMessage();
    fitHand();
  }

  // Make the cards a little smaller if that's what it takes to see the whole hand.
  function fitHand() {
    const area = document.querySelector(".hand-area"), hand = $("hand");
    for (let size = 100; size >= 60; size -= 4) {
      hand.style.setProperty("--fit", String(size / 100));
      if (area.scrollHeight <= area.clientHeight) return;
    }
    hand.style.setProperty("--fit", "1");      // no use: scroll instead
  }

  const narrow = () => window.innerWidth < 600;

  // A long name, cut so that the points always fit on the score button.
  const brief = (n) => { const first = Array.from(n.split(" ")[0]); return first.length > 7 ? first.slice(0, 6).join("") + "…" : first.join(""); };
  function renderTop() {
    $("score-text").textContent = narrow()
      ? `You ${game.scores.you}\n${brief(Me())} ${game.scores.cpu}`
      : `You ${game.scores.you} · ${brief(Me())} ${game.scores.cpu}`;
  }

  // Read the message box aloud, with card labels like "J♠" spoken as full names.
  function sayMessage() {
    speak(Cards.speakable((earlierMove() ? earlierMove() + " | " : "") + game.msg));
  }

  function renderPiles() {
    const deck = $("pile-deck");
    const back = document.createElement("span");
    back.className = "card back";
    const lab = document.createElement("span");
    lab.className = "pile-label";
    lab.textContent = `Deck · ${game.deck.length}`;
    deck.replaceChildren(back, lab);
    deck.classList.toggle("active", game.phase === "draw");

    const pile = $("pile-discard");
    const lab2 = document.createElement("span");
    lab2.className = "pile-label";
    lab2.textContent = "Discard";
    if (game.discard.length) {
      const face = cardEl(top());
      face.tabIndex = -1;
      const span = document.createElement("span");
      span.className = face.className;
      span.append(...face.childNodes);
      pile.replaceChildren(span, lab2);
      pile.setAttribute("aria-label", `Discard pile: ${name(top())}`);
    } else {
      const e = document.createElement("span");
      e.className = "empty";
      e.textContent = "Empty";
      pile.replaceChildren(e, lab2);
      pile.setAttribute("aria-label", "Discard pile: empty");
    }
    pile.classList.toggle("active", (game.phase === "draw" && !game.mustDraw) || (game.phase === "upcard" && game.upTurn === "you"));
  }

  function renderHand() {
    const hand = game.hands.you;
    const b = G.best(hand);
    $("hand-label").textContent = (narrow() ? `Deadwood ${b.value}` : `Your hand · Deadwood ${b.value}`) +
      (settings.silent ? "" : "  🔊");
    const groups = groupsFor(hand);
    // The cards she can rearrange: the loose cards (or the whole hand, without melds first).
    movable = [];
    for (const g of groups) if (g.cls.includes("movable") || (!settings.meldsFirst && g.cls === "plain")) movable.push(...g.cards);
    if (game.customOrder) game.customOrder = movable.slice();
    const els = groups.map((g) => {
      const div = document.createElement("div");
      div.className = "group " + g.cls;
      for (const c of g.cards) {
        const el = cardEl(c, (c === selected ? "selected" : "") + (c === game.drawn ? " new" : ""));
        el.addEventListener("click", () => {
          if (suppressClick) { suppressClick = false; return; }
          tapCard(c);
        });
        el.addEventListener("pointerdown", () => showZoom(c, el));
        if (movable.includes(c)) {
          el.classList.add("movable");
          el.addEventListener("pointerdown", (e) => startDrag(e, c, el));
        }
        div.appendChild(el);
      }
      return div;
    });
    $("hand").replaceChildren(...els);
    renderSortButton();
  }

  // ---------- Arranging her own cards ----------
  let movable = [];          // the rearrangeable cards, in the order shown
  let suppressClick = false; // a drag ends with a click event we must ignore

  function moveTo(c, index) {
    const order = movable.filter((x) => x !== c);
    index = Math.max(0, Math.min(order.length, index));
    order.splice(index, 0, c);
    game.customOrder = order;
    persist();
    render();
  }

  function moveBy(c, delta) {
    const i = movable.indexOf(c);
    if (i < 0) return;
    const j = i + delta;
    if (j < 0 || j >= movable.length) {
      speak(delta < 0 ? "It's already first." : "It's already last.");
      return;
    }
    moveTo(c, j);
    speak(`Moved the ${name(c)} ${delta < 0 ? "left" : "right"}. It's card ${j + 1} of ${movable.length}.`);
  }

  // Drag a card to a new place. A press that hardly moves is still an ordinary tap.
  function startDrag(e, c, el) {
    if (e.button !== undefined && e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY;
    let dragging = false;
    const onMove = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!dragging) {
        if (Math.hypot(dx, dy) < 14) return;
        dragging = true;
        hideZoom();
        el.classList.add("dragging");
      }
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      ev.preventDefault();
    };
    const onUp = (ev) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!dragging) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 300);
      // Where did it land? Count the other movable cards that come before the drop point.
      const others = [...document.querySelectorAll("#hand .card.movable")].filter((x) => x !== el);
      // A card counts as "before" the drop point if the point is below its row, or
      // in its row and to the right of its middle.
      let index = 0;
      for (const o of others) {
        const r = o.getBoundingClientRect();
        const below = ev.clientY > r.bottom;
        const sameRowRight = ev.clientY >= r.top && ev.clientY <= r.bottom && ev.clientX > r.left + r.width / 2;
        if (below || sameRowRight) index++;
      }
      const before = movable.indexOf(c);
      moveTo(c, index);
      const after = movable.indexOf(c);
      if (settings.speakCards) {
        speak(after === before ? `The ${name(c)} stayed where it was.` : `Moved the ${name(c)}. It's card ${after + 1} of ${movable.length}.`);
      }
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function sortLabel(by) { return by === "rank" ? "number" : "suit"; }

  function renderSortButton() {
    const btn = $("btn-sort");
    const next = game.customOrder ? settings.sortBy : (settings.sortBy === "rank" ? "suit" : "rank");
    btn.textContent = narrow() ? `⇅ By ${sortLabel(next)}` : `⇅ Sort by ${sortLabel(next)}`;
    btn.setAttribute("aria-label", `Sort by ${sortLabel(next)}`);
    btn.dataset.next = next;
  }

  function quickSort() {
    const next = $("btn-sort").dataset.next;
    game.customOrder = null;
    settings.sortBy = next;
    save("settings", settings);
    persist();
    applySettings();
    render();
    speak(`${settings.meldsFirst ? "Loose cards" : "Your cards"} sorted by ${sortLabel(next)}.`);
  }

  function actButton(label, cls, onTap, aria) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "act" + (cls ? " " + cls : "");
    b.textContent = label;
    if (aria) b.setAttribute("aria-label", aria);
    if (onTap) b.addEventListener("click", onTap);
    return b;
  }

  function renderActions() {
    const a = [];
    const p = game.phase;
    if (friends.away()) {
      a.push(actButton("I'm back", "primary", () => { friends.resume(); speak("Welcome back."); }));
      a.push(actButton("You're sitting out: the computer plays for you until you come back", "info", null));
    } else if (friends.offline()) {
      a.push(actButton("📶 Reconnecting…", "info", null));
    } else if (sending) {
      a.push(actButton("Sending…", "info", null));
    } else if (isAsked()) {
      a.push(actButton(friends.waiting(), "info", null));
    } else if (p === "upcard" && game.upTurn === "you") {
      a.push(actButton(`Take the ${short(top())}`, "primary", takeUpcard, `Take the ${name(top())}`));
      a.push(actButton("Pass", "", pass));
    } else if (p === "draw") {
      a.push(actButton("Draw from deck", "primary", drawFromDeck));
      if (!game.mustDraw && game.discard.length) {
        a.push(actButton(`Take the ${short(top())}`, "", takeFromDiscard, `Take the ${name(top())}`));
      }
    } else if (p === "discard") {
      const canMove = selected !== null && movable.includes(selected);
      if (canMove) a.push(actButton("◀", "arrow", () => moveBy(selected, -1), "Move the chosen card left"));
      if (selected === null) {
        a.push(actButton("Tap a card to throw away", "info", null));
      } else if (selected === game.justTaken) {
        a.push(actButton("You just took that card. Choose another.", "info", null));
      } else {
        const dw = G.best(game.hands.you.filter((x) => x !== selected)).value;
        a.push(actButton(`Discard ${short(selected)}`, "primary", () => discard(false), `Discard the ${name(selected)}`));
        if (dw === 0) a.push(actButton("Gin!", "go", () => discard(true), "Go gin"));
        else if (dw <= 10) a.push(actButton(`Knock (${dw})`, "go", () => discard(true), `Knock with ${dw} deadwood`));
      }
      if (canMove) a.push(actButton("▶", "arrow", () => moveBy(selected, 1), "Move the chosen card right"));
    } else if (p === "over") {
      a.push(actButton("See the result", "primary", () => showResult(false)));
    } else {
      a.push(actButton(friends.online ? friends.waiting() : "My turn…", "info", null));
    }
    $("actions").replaceChildren(...a);
    renderClock();
  }
  // With a friend, the last minute of a move's time is shown.
  function renderClock() {
    const left = game && game.phase !== "over" && !friends.away() ? friends.clock() : null;
    let c = $("clock");
    if (left === null) { warned = 999; if (c) c.remove(); return; }
    warnOfTime(left);
    if (!c) {
      c = actButton("", "info clock", () => tell(`${plural(friends.clock() || 0, "second")} left for this move.`));
      c.id = "clock";
      $("actions").append(c);
    }
    c.textContent = `⏱ ${left}`;
    c.classList.toggle("low", left <= 15);
  }

  // The clock is easy to miss, so on your own turn the time is also said: at a minute and at 15 seconds.
  function warnOfTime(left) {
    if (sending || queue.length || friends.offline()) return;
    if (!["draw", "discard"].includes(game.phase) && !(game.phase === "upcard" && game.upTurn === "you")) return;
    const at = left <= 15 ? 15 : 60;
    if (left < 1 || warned <= at) return;
    warned = at;
    speakIf(left > 50 ? "One minute left for this move." : `${plural(left, "second")} left for this move.`);
  }

  function setMessage(text) {
    if (!game) return;           // still choosing how to play
    game.msg = text;
    drawMessage();
  }
  // While you take your turn, what the other player did last stays above your own move.
  function earlierMove() {
    return game.lastMove && /^(You|The computer played for you)/.test(game.msg) ? game.lastMove : "";
  }
  function drawMessage() {
    const box = document.createElement("span");
    for (const t of [earlierMove(), game.msg]) {
      if (!t) continue;
      const line = document.createElement("span");
      line.textContent = t;
      box.appendChild(line);
    }
    const m = $("message");
    m.replaceChildren(box);
    m.scrollTop = 0;
    // A line too long: slightly smaller letters, and past that it scrolls.
    m.style.fontSize = "";
    const full = parseFloat(getComputedStyle(m).fontSize);
    for (let f = full - 1; f >= full * 0.85 && m.scrollHeight > m.clientHeight; f--) m.style.fontSize = f + "px";
  }

  // ---------- Panels ----------
  function sideEl(title, side, laidCards) {
    const wrap = document.createElement("div");
    wrap.className = "result-side";
    const h = document.createElement("h3");
    h.textContent = `${title}: deadwood ${side.value}`;
    const cards = document.createElement("div");
    cards.className = "result-cards";
    for (const m of side.melds) {
      const g = document.createElement("div");
      g.className = "group meld";
      for (const c of m.slice().sort(G.isSet(m) ? G.bySuit : G.byRank)) {
        g.appendChild(cardEl(c, laidCards && laidCards.includes(c) ? "laid" : ""));
      }
      cards.appendChild(g);
    }
    if (side.deadwood.length) {
      const g = document.createElement("div");
      g.className = "group loose";
      for (const c of side.deadwood) g.appendChild(cardEl(c));
      cards.appendChild(g);
    }
    for (const el of cards.querySelectorAll(".card")) {
      el.addEventListener("click", () => speak(el.getAttribute("aria-label")));
    }
    wrap.append(h, cards);
    return wrap;
  }

  function showResult(announce) {
    const res = game.result;
    const t = resultText();
    $("result-title").textContent = t.title;
    $("result-summary").textContent = t.say;
    const hands = $("result-hands");
    if (res.type === "draw") {
      hands.replaceChildren();
    } else {
      const d = res.detail;
      // Show the knocker's melds with the defender's laid-off cards added (dotted).
      const lo = G.layOff(d.knocker.melds, d.defender.laid);
      const knockSide = { melds: lo.melds, deadwood: d.knocker.deadwood, value: d.knocker.value };
      const defSide = { melds: d.defender.melds, deadwood: d.defender.deadwood, value: d.defender.value };
      const youSide = res.knocker === "you" ? knockSide : defSide;
      const cpuSide = res.knocker === "cpu" ? knockSide : defSide;
      hands.replaceChildren(
        sideEl(res.knocker === "you" ? "You knocked" : "You", youSide, res.knocker === "you" ? d.defender.laid : null),
        sideEl(res.knocker === "cpu" ? `${They()} knocked` : Me(), cpuSide, res.knocker === "cpu" ? d.defender.laid : null));
      if (d.defender.laid.length) {
        const n = document.createElement("p");
        n.className = "note";
        n.textContent = `Dotted cards were laid off by ${res.knocker === "you" ? me() : "you"}.`;
        hands.appendChild(n);
      }
    }
    const sc = $("result-score");
    const cells = [["", "You", Me()], ["Points", game.scores.you, game.scores.cpu], ["Hands won", game.wins.you, game.wins.cpu]];
    if (game.over) cells.push(["Final, with bonuses", game.final.you, game.final.cpu]);
    sc.replaceChildren(...cells.flat().map((v, i) => {
      const s = document.createElement("span");
      s.textContent = String(v);
      if (i < 3 || i % 3 === 0) s.className = "head";
      return s;
    }));
    nextLabel();
    openPanel("panel-result");
    if (announce) speak(t.say);
  }

  function showPlayed() {
    const rows = [];
    for (let s = 0; s < 4; s++) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `played-row s${s}`;
      const sym = document.createElement("span");
      sym.className = "big-suit";
      sym.textContent = G.SUIT_SYMBOLS[s] + VS;
      const rs = document.createElement("span");
      rs.className = "ranks";
      const parts = playedIn(s);
      for (const x of parts) {
        const line = document.createElement("span"), w = document.createElement("small");
        w.textContent = x.who === "you" ? "You" : x.who === "cpu" ? Me() : "First";
        line.append(w, " " + x.cards.map((c) => G.RANK_LABELS[G.rank(c)]).join("  "));
        rs.append(line);
      }
      if (!parts.length) rs.textContent = "—";
      b.append(sym, rs);
      b.addEventListener("click", () => speak(parts.length ? `${G.SUITS[s]}: ${suitSpeech(s)}.` : `No ${G.SUITS[s]} thrown away yet.`));
      rows.push(b);
    }
    $("played-suits").replaceChildren(...rows);
    for (const who of ["you", "cpu"]) {
      const I = who === "you" ? "You" : They();
      const picked = pickedUp(who).map((x) => {
        const box = document.createElement("div"), el = cardEl(x.card);
        el.addEventListener("pointerdown", () => showZoom(x.card, el));
        el.addEventListener("click", () => speak(`${I} picked up the ${name(x.card)}${x.back ? ", and threw it away again" : ""}.`));
        box.appendChild(el);
        if (x.back) {
          const t = document.createElement("small");
          t.textContent = "Thrown";
          box.appendChild(t);
        }
        return box;
      });
      if (!picked.length) {
        const p = document.createElement("p");
        p.className = "note";
        p.textContent = "Nothing yet.";
        picked.push(p);
      }
      $(who === "you" ? "played-picked-you" : "played-picked").replaceChildren(...picked);
    }
    $("picked-heading").textContent = `Cards ${They()} picked up from the pile`;
    openPanel("panel-played");
  }

  // ---------- Settings ----------
  function applySettings() {
    ui.applySettings();
    const chk = $("chk-melds");
    chk.setAttribute("aria-checked", String(!!settings.meldsFirst));
    $("sort-heading").textContent = settings.meldsFirst ? "Sort my loose cards" : "Sort my cards";
    $("btn-new").textContent = friends.online ? "Leave the game with your friend" : "Start a new game";
    $("btn-friends").textContent = friends.online ? "👥 Your table with your friend" : "👥 Play with a friend";
    $("menu-level").hidden = friends.online;
    $("menu-stats").textContent = stats.games ? `Games played against the computer: ${stats.games}. You've won ${stats.won}.` : "";
  }

  // A Menu choice changed (the shared code has saved it and will confirm it aloud).
  function onSettingChange(key, value) {
    if (game && (key === "sortBy" || key === "meldsFirst")) { game.customOrder = null; persist(); }
    applySettings();
    if (game) render();
    if (key === "hints" && !value && game && /Hints will appear here/.test(game.msg)) setMessage("Playing silently.");
    if (key === "silent" && value) setMessage(`Playing silently.${settings.hints ? " Hints will appear here." : ""}`);
    if (key === "hints" && !value && game && hinted !== null && game.msg === hinted) setMessage("Hints are off.");
    if (key === "level") { speak(`I'll play at ${value} level.`); return false; }
    return undefined;
  }

  // ---------- Wiring ----------
  // The very first time: choose how to play.
  const first = ui.firstTime({
    choices: () => [$("menu-level"), $("chk-melds").closest(".setting"), ...ui.looks()],
    start: () => newGame(),
    help: () => showHelp(),
    friends: () => friends.open(),
  });

  function init() {
    const withFriend = friends.start();
    applySettings();
    if (withFriend) game = load("game-online", null);
    if (withFriend) {
      // The server sends the table in a moment; until then, show it as it was.
      if (!game) friends.connecting();
      else {
        render();
        if (game.phase === "over") showResult(false);
      }
    } else if (!game || !game.hands || !game.phase) {
      game = null;           // the first time: see the end of this function
    } else {
      render();
      if (game.phase === "over") showResult(false);
      else if (game.phase === "cpu" || (game.phase === "upcard" && game.upTurn === "cpu")) scheduleCpu();
    }

    $("pile-deck").addEventListener("click", () => {
      if (game.phase === "draw") drawFromDeck();
      else tell(`The deck has ${plural(game.deck.length, "card")} left.`);
    });
    $("pile-discard").addEventListener("pointerdown", () => {
      const face = document.querySelector("#pile-discard .card");
      if (game.discard.length && face) showZoom(top(), face);
    });
    $("pile-discard").addEventListener("click", () => {
      if ((game.phase === "draw" && !game.mustDraw) || (game.phase === "upcard" && game.upTurn === "you")) takeFromDiscard();
      else tell(game.discard.length ? `The top of the discard pile is the ${name(top())}.` : "The discard pile is empty.");
    });
    // Read short card labels like "J♠" as "Jack of spades" (a lone capital letter
    // would be read as "capital J").
    $("message").addEventListener("click", sayMessage);
    // The space for the hand also changes with the buttons below it.
    if (window.ResizeObserver) new ResizeObserver(() => { if (game && game.hands) fitHand(); }).observe(document.querySelector(".hand-area"));
    let wasNarrow = narrow();
    window.addEventListener("resize", () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); if (game) render(); } else if (game) fitHand(); });
    $("hand-label").addEventListener("click", () => tell(handSpeech()));
    $("btn-sort").addEventListener("click", quickSort);
    $("btn-score").addEventListener("click", () => tell(scoreSpeech()));
    $("btn-hint").addEventListener("click", () => { hint(); hinted = settings.silent ? game.msg : null; });
    $("btn-played").addEventListener("click", showPlayed);
    $("btn-played-hear").addEventListener("click", () => speak(playedSpeech()));
    $("btn-menu").addEventListener("click", () => { applySettings(); openPanel("panel-menu"); });
    $("btn-help").addEventListener("click", showHelp);
    $("btn-friends").addEventListener("click", () => friends.open());
    setInterval(() => { if (friends.online) renderClock(); }, 1000);
    $("btn-new").addEventListener("click", () => {
      if (friends.online) { friends.askLeave(); return; }
      if (game.over || (game.handNo <= 1 && game.phase === "upcard")) { newGame(); }
      else openPanel("panel-confirm");
    });
    $("btn-confirm-yes").addEventListener("click", newGame);
    $("btn-next").addEventListener("click", () => {
      if (friends.online) askNext();
      else if (game.over) newGame();
      else startHand();
    });
    $("btn-result-hear").addEventListener("click", () => speak(resultText().say));
    for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", () => { stopSpeech(); closePanels(); if (!game && !friends.online) first.show(); });
    ui.wireChoices(onSettingChange);
    $("chk-melds").addEventListener("click", () => {
      settings.meldsFirst = !settings.meldsFirst;
      save("settings", settings);
      if (game) { game.customOrder = null; persist(); }
      applySettings();
      if (game) render();
      speak(settings.meldsFirst
        ? "Melds first is on. Your runs and sets come first, and the loose cards follow."
        : "Melds first is off. Your whole hand is sorted together.");
    });
    ui.initVoices($("voice-select"), $("btn-test-voice"), "I drew from the deck and threw away the Queen of hearts.");
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && game && game.phase !== "over") closePanels();
    });

    ui.registerServiceWorker();
    friends.invited();
    if (!withFriend && !game && $("panel-friends").hidden) first.show();
  }

  // Exposed for automated tests only.
  window.__gin = {
    get game() { return game; },
    get selected() { return selected; },
    setCpuDelay(ms) { cpuDelay = ms; },
    render() { render(); },
  };

  init();
})();
