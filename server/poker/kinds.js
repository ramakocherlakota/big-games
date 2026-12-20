/* The games the server can host: poker, hearts and spades. game.js (the room:
   seats, turns, deadlines) is the same for all of them; each kind says how its
   table is made, who may move now, how a computer player or an absent person
   moves, and what each seat may see. The rules themselves are the very files the
   web pages use (poker/*.js, shared/tricks/*.js). */
"use strict";
const H = require("../../poker/engine.js");
const PAI = require("../../poker/ai.js");
const PV = require("../../poker/view.js");
const T = require("../../shared/tricks/engine.js");
const TAI = require("../../shared/tricks/ai.js");
const TV = require("../../shared/tricks/view.js");

class MoveError extends Error {}

const poker = {
  id: "poker", title: "Texas Hold'em", maxSeats: 6, exactSeats: null,
  computers: [
    { name: "Rose", style: "careful" }, { name: "Hank", style: "bluffer" }, { name: "Mae", style: "solid" },
    { name: "Ozzie", style: "wild" }, { name: "Lou", style: "loose" },
  ],
  newTable: (players) => H.newTable(players),
  startHand: (t, random) => H.startHand(t, random),
  handDone: (t) => t.street === "done",
  pending: (t) => (t.street !== "done" && t.toAct >= 0 ? [t.toAct] : []),
  computerMove(game, i, random) {
    const t = game.t;
    const street = t.street;
    const d = PAI.decide(t, i, random);
    H.act(t, i, d);
    const h = t.history[t.history.length - 1];
    game.aiLog.push({ player: i, street, type: h.type, to: h.to, amount: h.amount, allIn: h.allIn, why: d.why });
  },
  // Time ran out, or the player is sitting out: check if possible, else fold.
  autoMove(game, i) { H.act(game.t, i, H.options(game.t, i).canCheck ? { type: "check" } : { type: "fold" }); },
  act(game, i, a) {
    if (!["fold", "check", "call", "raise"].includes(a.type)) throw new MoveError("That isn't a move.");
    try {
      H.act(game.t, i, a.type === "raise" ? { type: "raise", to: Number(a.to) } : { type: a.type });
    } catch (e) {
      throw new MoveError("That move isn't allowed right now.");
    }
  },
  view: (game, seat) => PV.view(game.t, seat, { aiLog: game.aiLog }),
  events: (list, game) => PV.events(list, game.t),
  arrange: (seats) => seats,
};

function trickKind(id, title) {
  return {
    id, title, maxSeats: 4, exactSeats: 4,
    computers: [{ name: "Rose" }, { name: "Hank" }, { name: "Mae" }, { name: "Ozzie" }, { name: "Lou" }],
    newTable: (players, opts) => T.newTable(players, { game: id, target: opts && opts.target, blindNil: opts && opts.blindNil }),
    startHand: (t, random) => T.startHand(t, random),
    handDone: (t) => T.isOver(t),
    pending: (t) => T.pending(t),
    computerMove(game, i, random) { T.act(game.t, i, TAI.decide(game.t, i, random)); },
    // Someone who's away or out of time plays as the computer would.
    autoMove(game, i) { T.act(game.t, i, TAI.decide(game.t, i)); },
    act(game, i, a) {
      if (!["pass", "blind", "bid", "play"].includes(a.type)) throw new MoveError("That isn't a move.");
      const move = a.type === "pass" ? { type: "pass", cards: Array.isArray(a.cards) ? a.cards.slice(0, 3).map(Number) : [] }
        : a.type === "blind" ? { type: "blind", blind: a.blind === true }
        : a.type === "bid" ? { type: "bid", bid: Number(a.bid) } : { type: "play", card: Number(a.card) };
      try {
        T.act(game.t, i, move);
      } catch (e) {
        throw new MoveError(e.message || "That move isn't allowed right now.");
      }
    },
    view: (game, seat) => TV.view(game.t, seat),
    events: (list) => TV.events(list),
    /* Spades is played in partnerships, across the table (seats 0 and 2, 1 and 3).
       Two friends can choose to be partners. */
    arrange(seats, opts) {
      if (id !== "spades" || !(opts && opts.partners)) return seats;
      const humans = seats.filter((s) => s.kind === "human");
      const comps = seats.filter((s) => s.kind !== "human");
      if (humans.length !== 2) return seats;
      return [humans[0], comps[0], humans[1], comps[1]];
    },
  };
}

const KINDS = { poker, hearts: trickKind("hearts", "Hearts"), spades: trickKind("spades", "Spades") };
const kindOf = (game) => KINDS[(game && game.type) || "poker"];

module.exports = { KINDS, kindOf, MoveError };
