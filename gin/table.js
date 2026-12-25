/* A gin rummy table for two people, each on their own device: the flow of a hand
   (first choice of the up card, drawing, throwing away, knocking) and what each person
   may see. The cards and the scoring are in engine.js. Runs on the server
   (server/poker/kinds.js); the game against the computer is in app.js.

   Players are 0 and 1. Phases: "upcard" (turn may take the first card up, or pass),
   "draw", "discard", and "over" when the hand has ended. */
(function (root) {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const G = node ? require("./engine.js") : root.Gin;
  const Cards = node ? require("../shared/cards.js") : root.Cards;

  const TARGET = 100;
  const top = (t) => t.discard[t.discard.length - 1];

  function newTable(names) {
    return { names, gameNo: 0, handNo: 0, firstDealer: null, dealer: 0, scores: [0, 0], wins: [0, 0], phase: "new", over: true, events: [] };
  }

  // The next hand, or the first of a new game if the last one is finished.
  function startHand(t, random) {
    if (t.over) {
      // A random first dealer, then take turns dealing first.
      t.firstDealer = t.firstDealer === null ? Math.floor(random() * 2) : 1 - t.firstDealer;
      Object.assign(t, { gameNo: t.gameNo + 1, handNo: 0, dealer: t.firstDealer, scores: [0, 0], wins: [0, 0], over: false, final: null });
    }
    const deck = Cards.shuffled(random), hands = [[], []];
    for (let i = 0; i < 10; i++) {
      hands[1 - t.dealer].push(deck.pop());
      hands[t.dealer].push(deck.pop());
    }
    const up = deck.pop();
    Object.assign(t, {
      handNo: t.handNo + 1, deck, hands, discard: [up], seen: [up], picked: [[], []],
      phase: "upcard", turn: 1 - t.dealer, passes: 0, mustDraw: false, justTaken: null, drawn: null, result: null,
    });
    t.events.push({ type: "hand", player: t.dealer });
  }

  /* One move by the player whose turn it is: { type: "take" } (the top of the discard
     pile), "pass", "draw", or { type: "discard", card, knock }. Throws if not allowed. */
  function act(t, p, move) {
    const no = (why) => { throw new Error(why); };
    if (t.phase === "over" || t.turn !== p) no("It isn't your turn.");
    if (move.type === "pass") {
      if (t.phase !== "upcard") no("You can't pass now.");
      t.passes++;
      t.events.push({ type: "pass", player: p, card: top(t) });
      t.turn = 1 - p;
      // Both passed: the one who didn't deal must draw from the deck.
      if (t.passes === 2) { t.phase = "draw"; t.mustDraw = true; }
    } else if (move.type === "take") {
      if (t.phase !== "upcard" && !(t.phase === "draw" && !t.mustDraw)) no("You can't take that card now.");
      const c = t.discard.pop();
      t.hands[p].push(c);
      t.picked[p].push(c);
      Object.assign(t, { phase: "discard", justTaken: c, drawn: c });
      t.events.push({ type: "take", player: p, card: c });
    } else if (move.type === "draw") {
      if (t.phase !== "draw") no("You can't draw now.");
      const c = t.deck.pop();
      t.hands[p].push(c);
      Object.assign(t, { phase: "discard", justTaken: null, drawn: c, mustDraw: false });
      t.events.push({ type: "draw", player: p, card: c });
    } else if (move.type === "discard") {
      if (t.phase !== "discard") no("Draw a card first.");
      if (!t.hands[p].includes(move.card)) no("You don't have that card.");
      if (move.card === t.justTaken) no("You just took that card, so you can't throw it straight back.");
      const rest = t.hands[p].filter((c) => c !== move.card);
      if (move.knock && G.best(rest).value > 10) no("You can knock only with 10 deadwood or less.");
      t.hands[p] = rest;
      t.discard.push(move.card);
      t.seen.push(move.card);
      Object.assign(t, { justTaken: null, drawn: null });
      t.events.push({ type: "discard", player: p, card: move.card });
      if (move.knock) knock(t, p);
      else if (t.deck.length <= 2) end(t, { type: "draw" });      // nobody wins; the same dealer deals again
      else { t.phase = "draw"; t.turn = 1 - p; }
    } else no("That isn't a move.");
  }

  function knock(t, p) {
    const r = G.scoreKnock(t.hands[p], t.hands[1 - p]);
    const winner = r.winner === "knocker" ? p : 1 - p;
    t.scores[winner] += r.points;
    t.wins[winner]++;
    if (t.scores[winner] >= TARGET) {
      const k = G.gameTotals({ a: t.scores[0], b: t.scores[1] }, { a: t.wins[0], b: t.wins[1] }, winner ? "b" : "a");
      t.over = true;
      t.final = { winner, totals: [k.totals.a, k.totals.b], shutout: k.shutout };
    }
    t.dealer = 1 - t.dealer;
    end(t, { type: r.kind, knocker: p, winner, points: r.points, detail: r });
  }
  function end(t, result) {
    t.phase = "over";
    t.result = result;
  }

  // What the computer would do, for someone who's away or out of time.
  function decide(t, p) {
    const ctx = { level: "medium", stockLeft: t.deck.length, seen: t.seen, oppPicked: t.picked[1 - p] };
    if (t.phase === "discard") {
      const m = G.chooseDiscard(t.hands[p], ctx, t.justTaken);
      return { type: "discard", card: m.discard, knock: m.knock };
    }
    if (!t.mustDraw && G.shouldTake(t.hands[p], top(t), ctx)) return { type: "take" };
    return { type: t.phase === "upcard" ? "pass" : "draw" };
  }

  /* What one person may see, in the shape app.js keeps its game: "you" and "cpu" (the
     other player, whoever that is), and phase "cpu" while it's the other's turn. Cards
     you may not see are null: you can count them, no more. */
  function view(t, seat) {
    const who = (p) => (p === seat ? "you" : "cpu");
    const two = (list) => ({ you: list[seat], cpu: list[1 - seat] });
    const hide = (cards) => cards.map(() => null);
    const mine = t.turn === seat && t.phase !== "over";
    const r = t.result;
    return JSON.parse(JSON.stringify({
      gameNo: t.gameNo, handNo: t.handNo, names: two(t.names), scores: two(t.scores), wins: two(t.wins),
      dealer: who(t.dealer), over: t.over, deck: hide(t.deck), hands: { you: t.hands[seat], cpu: hide(t.hands[1 - seat]) },
      discard: t.discard, seen: t.seen, youPicked: t.picked[seat], cpuPicked: t.picked[1 - seat],
      phase: t.phase === "upcard" || t.phase === "over" || mine ? t.phase : "cpu", upTurn: who(t.turn),
      passes: t.passes, mustDraw: mine && t.mustDraw, justTaken: mine ? t.justTaken : null, drawn: mine ? t.drawn : null,
      result: r && (r.type === "draw" ? r : { type: r.type, knocker: who(r.knocker), winner: who(r.winner), points: r.points, detail: r.detail }),
      final: t.final ? Object.assign({ winner: who(t.final.winner), shutout: t.final.shutout }, two(t.final.totals)) : null,
    }));
  }
  // Which card came from the deck is only for the one who drew it.
  function events(list, seat) {
    return list.map((e) => {
      const x = Object.assign({}, e, { player: e.player === seat ? "you" : "cpu" });
      if (e.type === "draw" && e.player !== seat) delete x.card;
      return x;
    });
  }

  const api = { TARGET, newTable, startHand, act, decide, view, events };
  if (node) module.exports = api;
  else root.GinTable = api;
})(this);
