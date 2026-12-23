/* What one player in a game with a friend is allowed to see.

   The real game (engine.js) holds everyone's letters. A view has the same shape, so the
   screen and the Hint work on it unchanged, but it's turned around so that you are
   always player 0, and letters you may not see (the bag, your friend's) are null: you
   can count them, no more. Works in the browser (window.WordBoardView) and in Node. */
(function (root) {
  "use strict";
  const hide = (letters) => letters.map(() => null);

  function view(g, seat) {
    const n = g.players.length;
    const from = (p) => (p - seat + n) % n;
    return JSON.parse(JSON.stringify({
      gameNo: g.gameNo, board: g.board, bag: hide(g.bag), turn: from(g.turn), scoreless: g.scoreless, over: g.over,
      players: g.players.map((_, i) => {
        const p = g.players[(i + seat) % n];
        return { name: p.name, kind: i === 0 ? "human" : "friend", score: p.score, left: p.left, rack: i === 0 ? p.rack : hide(p.rack) };
      }),
      log: g.log.map((e) => Object.assign({}, e, { player: from(e.player) })),
    }));
  }

  const api = { view };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WordBoardView = api;
})(this);
