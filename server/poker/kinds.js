/* The games the server can host: poker, hearts, spades, cribbage, word board, reversi, mancala and gin. game.js (the room:
   seats, turns, deadlines) is the same for all of them; each kind says how its
   table is made, who may move now, how a computer player or an absent person
   moves, and what each seat may see. The rules themselves are the very files the
   web pages use (poker/*.js, shared/tricks/*.js, cribbage/*.js, word-board/*.js, reversi/engine.js, mancala/engine.js, gin/*.js).

   Optional settings of a kind:
     friendsOnly  no computer players: it starts once enough people have joined
     turnTimes    how many times the usual minute each move gets
     untimed      moves have no time limit at all
     nextMs       how long the others get after someone taps "Next hand"
     options(x)   what the person starting a table may choose, made safe (game.options)
     expireS      how long a game nobody touches is kept */
"use strict";
const H = require("../../poker/engine.js");
const PAI = require("../../poker/ai.js");
const PV = require("../../poker/view.js");
const T = require("../../shared/tricks/engine.js");
const TAI = require("../../shared/tricks/ai.js");
const TV = require("../../shared/tricks/view.js");
const K = require("../../cribbage/engine.js");
const KV = require("../../cribbage/view.js");
const W = require("../../word-board/engine.js");
const WV = require("../../word-board/view.js");
const Reversi = require("../../reversi/engine.js");
const Mancala = require("../../mancala/engine.js");
const GT = require("../../gin/table.js");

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

// The engines' own messages ("The game is over.") are fit to show, but not a crash's.
function refuse(e, fallback) {
  throw new MoveError(e instanceof TypeError || !e.message ? fallback : e.message);
}

/* Cribbage for two. The table is the engine's own state plus the names. When the
   pegging ends the hands are all counted at once; each screen then goes through the
   count at its own pace, so the wait for "Next deal" is longer than in other games. */
const cribbage = {
  id: "cribbage", title: "Cribbage", maxSeats: 2, exactSeats: 2, friendsOnly: true,
  turnTimes: 2, nextMs: 120 * 1000, computers: [],
  newTable: (players) => ({ names: players.map((p) => p.name), gameNo: 0, firstDealer: null, phase: "new", events: [] }),
  startHand(t, random) {
    if (t.phase === "show") K.nextDeal(t, random);
    else {
      // A random first dealer, then take turns dealing first.
      t.firstDealer = t.firstDealer === null ? Math.floor(random() * 2) : 1 - t.firstDealer;
      t.gameNo++;
      Object.assign(t, K.newGame(2, t.firstDealer, random));
    }
    t.events.push({ type: "deal", dealer: t.dealer, handNo: t.handNo });
  },
  handDone: (t) => t.phase === "over" || t.phase === "show",
  pending: (t) => (t.phase === "discard" ? [0, 1].filter((p) => !t.discarded[p]) : t.phase === "peg" ? [t.peg.turn] : []),
  move(t, i, a) {
    if (a.type === "discard") {
      t.events.push({ type: "crib", player: i });
      K.discard(t, i, a.cards);
    } else if (a.type === "play") K.play(t, i, a.card);
    else K.go(t, i);
    K.countAll(t);
  },
  // Someone who's away or out of time plays as the computer would.
  autoMove(game, i) {
    const t = game.t;
    if (t.phase === "discard") this.move(t, i, { type: "discard", cards: K.chooseDiscard(t.hands[i], t.dealer === i, "medium", []) });
    else if (K.mustGo(t, i)) this.move(t, i, { type: "go" });
    else this.move(t, i, { type: "play", card: K.choosePlay(t, i, "medium") });
  },
  act(game, i, a) {
    if (!["discard", "play", "go"].includes(a.type)) throw new MoveError("That isn't a move.");
    try {
      this.move(game.t, i, { type: a.type, card: Number(a.card), cards: Array.isArray(a.cards) ? a.cards.slice(0, 3).map(Number) : [] });
    } catch (e) {
      throw new MoveError("That move isn't allowed right now.");
    }
  },
  view: (game, seat) => KV.view(game.t, seat),
  events: (list, game, seat) => KV.events(list, game.t, seat),
  arrange: (seats) => seats,
};

// The word list takes a moment to build, so only when a word game needs it.
let words = null;
const dictionary = () => (words = words || W.buildDictionary(require("../../word-board/words.js")));

/* Word Board for two. Thinking takes as long as it takes: no time limit, and a game can
   be put down and picked up days later. What happened is in the game's own log. */
const wordboard = {
  id: "wordboard", title: "Word Board", maxSeats: 2, exactSeats: 2, friendsOnly: true,
  untimed: true, nextMs: 60 * 1000, expireS: 14 * 24 * 3600, computers: [],
  newTable: (players) => ({ players: players.map((p) => ({ name: p.name })), gameNo: 0, first: null, over: false, events: [] }),
  startHand(t, random) {
    t.first = t.first === null ? Math.floor(random() * 2) : 1 - t.first;
    t.gameNo++;
    Object.assign(t, W.newGame(t.players.map((p) => ({ name: p.name, kind: "human" })), { first: t.first, random }));
  },
  handDone: (t) => t.over,
  pending: (t) => (t.over ? [] : [t.turn]),
  autoMove(game, i) { W.act(game.t, W.decide(game.t, i, dictionary(), "medium"), dictionary()); },
  act(game, i, a) {
    let move;
    if (a.type === "play") {
      const tiles = Array.isArray(a.tiles) ? a.tiles.slice(0, W.RACK + 1) : [];
      const good = (x) => x && Number.isInteger(x.at) && x.at >= 0 && x.at < W.N * W.N && typeof x.l === "string" && /^[a-z]$/.test(x.l);
      if (!tiles.every(good)) throw new MoveError("That isn't a move.");
      move = { type: "play", tiles: tiles.map((x) => ({ at: x.at, l: x.l, blank: x.blank === true })), anyway: a.anyway === true };
    } else if (a.type === "swap") move = { type: "swap", letters: Array.isArray(a.letters) ? a.letters.slice(0, W.RACK).map(String) : [] };
    else if (a.type === "pass") move = { type: "pass" };
    else throw new MoveError("That isn't a move.");
    try {
      W.act(game.t, move, dictionary());
    } catch (e) {
      refuse(e, "That move isn't allowed right now.");
    }
  },
  view: (game, seat) => WV.view(game.t, seat),
  events: () => [],
  arrange: (seats) => seats,
};

/* Reversi and Mancala (shared/duel.js): nothing is hidden, but each person sees the game
   turned around so that they are player 0. No time limit, as in Word Board. A view has the
   position before the last move too, so a screen can always show that move being made. */
function boardKind(id, title, R, options) {
  return {
    id, title, maxSeats: 2, exactSeats: 2, friendsOnly: true, options,
    untimed: true, nextMs: 60 * 1000, expireS: 14 * 24 * 3600, computers: [],
    newTable: (players, opts) => ({ names: players.map((p) => p.name), options: (opts && opts.options) || {}, gameNo: 0, first: null, s: null, events: [] }),
    startHand(t, random) {
      t.first = t.first === null ? Math.floor(random() * 2) : 1 - t.first;
      t.gameNo++;
      Object.assign(t, { s: R.start(t.first, t.options), prev: null, last: null, n: 0 });
    },
    handDone: (t) => t.s.over,
    pending: (t) => (t.s.over ? [] : [t.s.turn]),
    move(t, at) {
      const next = R.play(t.s, at);
      Object.assign(t, { prev: t.s, last: at, s: next, n: t.n + 1 });
    },
    autoMove(game) { this.move(game.t, R.choose(game.t.s, "medium")); },
    act(game, i, a) {
      if (a.type !== "play" || !Number.isInteger(a.at)) throw new MoveError("That isn't a move.");
      if (!R.moves(i ? R.flip(game.t.s) : game.t.s).includes(a.at)) throw new MoveError("That move isn't allowed right now.");
      this.move(game.t, i ? R.flipMove(a.at) : a.at);
    },
    view(game, seat) {
      const t = game.t, side = (s) => (s && seat ? R.flip(s) : s);
      return JSON.parse(JSON.stringify({
        gameNo: t.gameNo, n: t.n, s: side(t.s), prev: side(t.prev),
        last: t.last !== null && seat ? R.flipMove(t.last) : t.last, names: [t.names[seat], t.names[1 - seat]],
      }));
    },
    events: () => [],
    arrange: (seats) => seats,
  };
}
const reversi = boardKind("reversi", "Reversi", Reversi);
const mancala = boardKind("mancala", "Mancala", Mancala, (x) => ({ stones: [3, 4, 5, 6].includes(Number(x.stones)) ? Number(x.stones) : 4 }));

// Gin rummy for two. A turn is two moves (draw, then throw away), each with its own time.
const gin = {
  id: "gin", title: "Gin Rummy", maxSeats: 2, exactSeats: 2, friendsOnly: true,
  turnTimes: 2, nextMs: 120 * 1000, computers: [],
  newTable: (players) => GT.newTable(players.map((p) => p.name)),
  startHand: (t, random) => GT.startHand(t, random),
  handDone: (t) => t.phase === "over",
  pending: (t) => (t.phase === "over" ? [] : [t.turn]),
  // Someone who's away or out of time plays as the computer would. The moves are marked, so that
  // a person who was only slow is told that it wasn't their own.
  autoMove(game, i) {
    const n = game.t.events.length;
    GT.act(game.t, i, GT.decide(game.t, i));
    for (const e of game.t.events.slice(n)) e.auto = true;
  },
  act(game, i, a) {
    try {
      GT.act(game.t, i, { type: a.type, card: Number(a.card), knock: a.knock === true });
    } catch (e) {
      refuse(e, "That move isn't allowed right now.");
    }
  },
  view: (game, seat) => GT.view(game.t, seat),
  events: (list, game, seat) => GT.events(list, seat),
  arrange: (seats) => seats,
};

const KINDS = { poker, hearts: trickKind("hearts", "Hearts"), spades: trickKind("spades", "Spades"), cribbage, wordboard, reversi, mancala, gin };
const kindOf = (game) => KINDS[(game && game.type) || "poker"];

module.exports = { KINDS, kindOf, MoveError };
