/* What one player at a two-player cribbage table is allowed to see.

   The real table (engine.js) holds everyone's cards. A view has the same shape, so the
   screen and the Hint work on it unchanged, but it's turned around so that you are
   always player 0, and cards you may not see (the deck, the other hand, the crib before
   it's counted) are null: you can count them, no more. Works in the browser
   (window.CribbageView) and in Node. */
(function (root) {
  "use strict";
  const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const hide = (cards) => cards.map(() => null);

  function view(t, seat) {
    const from = (p) => (p === null || p === undefined ? p : (p - seat + t.n) % t.n);
    const turn = (list) => list.map((_, i) => list[(i + seat) % t.n]);
    const mine = (hands) => turn(hands).map((h, i) => (i === 0 ? h : hide(h)));
    const v = {
      n: t.n, gameNo: t.gameNo, handNo: t.handNo, phase: t.phase, names: turn(t.names),
      dealer: from(t.dealer), winner: from(t.winner), scores: turn(t.scores), prev: turn(t.prev),
      hands: mine(t.hands), discarded: turn(t.discarded), crib: hide(t.crib), starter: t.starter,
      kept: t.kept && mine(t.kept), peg: null, show: null,
    };
    if (t.peg) {
      v.peg = {
        left: mine(t.peg.left), seq: t.peg.seq, count: t.peg.count, said: turn(t.peg.said), last: from(t.peg.last),
        turn: from(t.peg.turn), played: t.peg.played.map((x) => ({ player: from(x.player), card: x.card })),
      };
    }
    if (t.show) {
      // Only the hands that were counted: the game can end before the rest are shown.
      const steps = t.show.steps.slice(0, t.show.next);
      v.show = {
        next: steps.length,
        steps: steps.map((s) => Object.assign({}, s, { player: from(s.player), scores: turn(s.scores), prev: turn(s.prev) })),
      };
    }
    return copy(v);
  }

  // Events say only what everyone at the table sees; the players are turned around too.
  function events(list, t, seat) {
    return copy(list).map((e) => {
      for (const k of ["player", "dealer"]) if (typeof e[k] === "number") e[k] = (e[k] - seat + t.n) % t.n;
      return e;
    });
  }

  const api = { view, events };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CribbageView = api;
})(this);
