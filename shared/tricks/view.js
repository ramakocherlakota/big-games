/* What one seat at a Hearts or Spades table is allowed to see.

   The real table (engine.js) holds everyone's cards. A view has the same shape, so
   the rules helpers (Tricks.legal, TricksAI.decide for the Hint) work on it
   unchanged, but other players' hands are replaced by how many cards they hold,
   and the cards they chose to pass, and were passed, are left out. While you decide
   on blind nil (Spades), even your own cards are hidden. Cards played
   to tricks are public. Works in the browser (window.TricksView) and in Node. */
(function (root) {
  "use strict";
  const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

  function view(t, seat) {
    // Deciding on blind nil means not having looked at your cards yet.
    const unseen = (i) => t.phase === "blind" && t.players[i].blind === null;
    const v = Object.assign({}, t, {
      me: seat,
      events: undefined,
      players: t.players.map((p, i) => {
        const mine = i === seat;
        return {
          name: p.name, style: p.style, taken: p.taken, points: p.points, score: p.score, bid: p.bid, blind: p.blind,
          count: p.hand.length,
          hand: mine && !unseen(i) ? p.hand.slice() : [],
          picked: !!p.pick,
          pick: mine && p.pick ? p.pick.slice() : null,
          received: mine ? p.received.slice() : [],
        };
      }),
    });
    delete v.events;
    return copy(v);
  }

  // Events carry nothing secret (passing says only who has chosen), so they're shared as they are.
  function events(list) { return copy(list); }

  const api = { view, events };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TricksView = api;
})(this);
