/* A game with friends (poker, hearts, spades, cribbage, reversi, mancala, gin, tigers or code): the rules of the room, with no AWS in it.

   A game record is plain data (stored as one item). It holds the seats, the real
   table (deck and all), and the computer players' reasoning. What differs between
   the games (how a table is made, who may move, what each seat sees) is in kinds.js;
   a record's "type" says which game it is (none means poker, as in older records).
   Nothing here talks to the network: each operation takes the record, changes it,
   and returns what each seat should be sent. server.js does the storing and sending.

   Seats are taken in the lobby; the host starts the game, filling the empty places
   with computer players. Everyone is identified by a secret token handed out when
   they join; only its hash is kept. Turns have a deadline: when it passes, any
   player's device can ask for a "tick", and a player who hasn't moved gets an
   automatic move (in poker, check or fold; in hearts and spades, the computer's
   choice). After two missed turns they're marked away and move automatically at
   once until they come back. Some games allow more time, or have no time limit (kinds.js). */
"use strict";
const crypto = require("crypto");
const { KINDS, kindOf, MoveError } = require("./kinds.js");

const PROTOCOL = 1;
const MAX_SEATS = 6;                  // the most any game has (poker); see kinds.js
const TURN_MS = Number(process.env.POKER_TURN_MS) || 60 * 1000;   // time for a person to make a move (the dev server can shorten it)
const PLAYBACK_MS = 2500;             // allowance per move for the screens to play it back
const NEXT_HAND_MS = 25 * 1000;       // after the first "Next hand", the rest get this long
const MISSES_BEFORE_AWAY = 2;
const EXPIRE_S = 12 * 3600;           // a game nobody touches is deleted after this

const nextMs = (kind) => kind.nextMs || NEXT_HAND_MS;
const turnMs = (kind) => TURN_MS * (kind.turnTimes || 1);

const COMPUTERS = KINDS.poker.computers;

// Codes avoid letters that look alike (no I, L, O, 0, 1).
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newCode() {
  let s = "";
  for (let k = 0; k < 6; k++) s += CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)];
  return s;
}
const newToken = () => crypto.randomBytes(24).toString("hex");
const hash = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");
const random = () => crypto.randomInt(2 ** 47) / 2 ** 47;      // card shuffles use this

class GameError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function cleanName(name) {
  const s = String(name || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 20);
  if (!s) throw new GameError("name", "Please enter your name.");
  return s;
}

// How many computer players there will be: chosen in poker, whatever fills the table otherwise.
function computerCount(kind, humans, wanted) {
  if (kind.friendsOnly) return 0;
  if (kind.exactSeats) return Math.max(0, kind.exactSeats - humans);
  return Math.max(0, Math.min(kind.maxSeats - humans, Number(wanted) || 0));
}

function create({ name, computers, game: type, target, blindNil, options, now }) {
  if (type !== undefined && !KINDS[type]) throw new GameError("game", "The server doesn't know that game.");
  const kind = KINDS[type || "poker"];
  const token = newToken();
  const game = {
    code: newCode(), protocol: PROTOCOL, version: 0, type: kind.id,
    status: "lobby", created: now, updated: now,
    computers: computerCount(kind, 1, computers),
    seats: [{ name: cleanName(name), kind: "human", tokenHash: hash(token), missed: 0, away: false, conns: [], ready: false }],
    t: null, aiLog: [], deadline: null, readySince: null, target: Number(target) || null, blindNil: blindNil !== false,
    options: kind.options ? kind.options(options && typeof options === "object" ? options : {}) : null,
  };
  touch(game, now);
  return { game, token, seat: 0 };
}

function touch(game, now) {
  game.updated = now;
  game.expires = Math.floor(now / 1000) + (kindOf(game).expireS || EXPIRE_S);
}

// Which seat a token belongs to (or an error).
function seatOf(game, token) {
  const h = hash(token);
  const i = game.seats.findIndex((s) => s.kind === "human" && s.tokenHash === h);
  if (i < 0) throw new GameError("token", "That invitation isn't valid for this game.");
  return i;
}

function join(game, { name, type, now }) {
  const kind = kindOf(game);
  if (type && type !== kind.id) {
    const want = KINDS[type] ? KINDS[type].title : "this game";
    throw new GameError("wronggame", `That table is for ${kind.title}, not ${want}. Open ${kind.title} and join it there.`);
  }
  if (game.status !== "lobby") throw new GameError("started", "That game has already started.");
  const humans = game.seats.length;
  if (humans >= kind.maxSeats) throw new GameError("full", "That game is full.");
  let nm = cleanName(name);
  // Two people with the same name would be confusing: number the second.
  const taken = new Set(game.seats.map((s) => s.name.toLowerCase()));
  for (let k = 2; taken.has(nm.toLowerCase()); k++) nm = `${cleanName(name).slice(0, 17)} ${k}`;
  const token = newToken();
  game.seats.push({ name: nm, kind: "human", tokenHash: hash(token), missed: 0, away: false, conns: [], ready: false });
  // Fewer computer players when the table fills with people.
  game.computers = kind.exactSeats ? computerCount(kind, game.seats.length) : Math.min(game.computers, kind.maxSeats - game.seats.length);
  touch(game, now);
  return { token, seat: game.seats.length - 1 };
}

function lobbyView(game, seat) {
  const kind = kindOf(game);
  return {
    code: game.code, game: kind.id, status: game.status, you: seat, host: 0,
    computers: game.computers, maxSeats: kind.maxSeats, exactSeats: kind.exactSeats, nextMs: nextMs(kind), target: game.target || null, options: game.options || null,
    seats: game.seats.map((s) => ({ name: s.name, kind: s.kind, style: s.style || null, connected: s.kind === "computer" || s.conns.length > 0, away: !!s.away, left: !!s.left, ready: !!s.ready })),
  };
}

/* Begin: fill the empty seats with computer players. options.partners (spades, two
   friends): the two friends sit across from each other, as partners. options.target:
   the score that ends a game of hearts or spades; options.blindNil (spades): false
   to play without blind nil. */
function start(game, { seat, computers, partners, target, blindNil, now }) {
  const kind = kindOf(game);
  if (seat !== 0) throw new GameError("host", "Only the person who made the game can start it.");
  if (game.status !== "lobby") throw new GameError("started", "The game has already started.");
  if (computers !== undefined || kind.exactSeats) game.computers = computerCount(kind, game.seats.length, computers);
  if (game.seats.length + game.computers < 2) throw new GameError("alone", kind.friendsOnly ? "Wait for your friend to join first." : "Add at least one computer player, or wait for a friend to join.");
  const names = new Set(game.seats.map((s) => s.name.toLowerCase()));
  for (const c of kind.computers.filter((c) => !names.has(c.name.toLowerCase())).slice(0, game.computers)) {
    game.seats.push({ name: c.name, kind: "computer", style: c.style || null, conns: [] });
  }
  game.seats = kind.arrange(game.seats, { partners: !!partners });
  if (target !== undefined) game.target = Number(target) || null;
  if (blindNil !== undefined) game.blindNil = blindNil !== false;
  game.t = kind.newTable(game.seats.map((s) => ({ name: s.name, style: s.kind === "computer" ? s.style : null })), { target: game.target, blindNil: game.blindNil !== false, options: game.options });
  game.status = "playing";
  const out = beginHand(game, now);
  touch(game, now);
  return out;
}

/* ----- The table moving on ----- */

// Collect one frame per move, per seat: { seat: [frames] }.
function recorder(game) {
  const kind = kindOf(game);
  const frames = {};
  game.seats.forEach((s, i) => { if (s.kind === "human") frames[i] = []; });
  return {
    frames,
    snap() {
      const events = game.t.events.splice(0);
      for (const i of Object.keys(frames)) {
        frames[i].push({ view: kind.view(game, Number(i)), events: kind.events(events, game, Number(i)) });
      }
    },
  };
}

function beginHand(game, now) {
  const rec = recorder(game);
  game.seats.forEach((s) => { if (s.kind === "human") s.ready = false; });
  game.readySince = null;
  game.deadline = null;
  kindOf(game).startHand(game.t, random);
  game.aiLog = [];
  rec.snap();
  return carryOn(game, rec, now);
}

/* Let computer players and away players move until present people have to act or
   the hand ends. Sets the next deadline: fresh when someone new has to move, kept
   when the same people are still choosing (in hearts, everyone picks cards to pass
   at once, and one person's choice doesn't give the others more time). */
function carryOn(game, rec, now, waitingBefore) {
  const kind = kindOf(game);
  const t = game.t;
  let moves = rec.frames[Object.keys(rec.frames)[0]].length;
  for (let guard = 0; guard < 500 && !kind.handDone(t); guard++) {
    const isPerson = (k) => game.seats[k].kind !== "computer" && !game.seats[k].away;
    const i = kind.pendingComputers ? kind.pendingComputers(t, isPerson)[0] : kind.pending(t).find((k) => !isPerson(k));
    if (i === undefined) break;
    if (game.seats[i].kind === "computer") kind.computerMove(game, i, random);
    else kind.autoMove(game, i);
    rec.snap();
    moves++;
  }
  if (kind.handDone(t)) { game.deadline = null; return rec.frames; }
  const waiting = kind.pending(t);
  const same = waitingBefore && game.deadline && waiting.every((k) => waitingBefore.includes(k));
  if (kind.untimed) game.deadline = null;
  else if (!same) game.deadline = now + turnMs(kind) + moves * PLAYBACK_MS;
  return rec.frames;
}

function act(game, { seat, action, now }) {
  const kind = kindOf(game);
  const t = game.t;
  if (game.status !== "playing" || kind.handDone(t)) throw new GameError("turn", "The hand is over.");
  const before = kind.pending(t);
  if (!before.includes(seat)) throw new GameError("turn", "It isn't your turn.");
  const a = action && typeof action === "object" ? action : {};
  const s = game.seats[seat];
  const rec = recorder(game);
  try {
    kind.act(game, seat, a);
  } catch (e) {
    if (e instanceof MoveError) throw new GameError("move", e.message);
    throw e;
  }
  s.missed = 0;
  s.away = false;
  rec.snap();
  const out = carryOn(game, rec, now, before.filter((k) => k !== seat));
  touch(game, now);
  return out;
}

// "Next hand": starts when every present person has asked, or a little after the first.
function next(game, { seat, now }) {
  if (game.status !== "playing" || !kindOf(game).handDone(game.t)) return null;
  game.seats[seat].ready = true;
  game.seats[seat].away = false;
  if (!game.readySince) game.readySince = now;
  touch(game, now);
  const waiting = game.seats.filter((s) => s.kind === "human" && !s.ready && !s.away && s.conns.length > 0);
  if (waiting.length) return null;
  return beginHand(game, now);
}

/* A device noticed a deadline passing. Whoever was due to move checks or folds; a
   hand that's over starts the next one if people were left waiting. Returns frames,
   or null if nothing was due. */
function tick(game, { now }) {
  if (game.status !== "playing") return null;
  const kind = kindOf(game);
  const t = game.t;
  if (kind.handDone(t)) {
    if (game.readySince && now >= game.readySince + nextMs(kind)) return beginHand(game, now);
    return null;
  }
  if (!game.deadline || now < game.deadline) return null;
  const late = kind.pending(t).filter((i) => game.seats[i] && game.seats[i].kind === "human");
  if (!late.length) return null;
  const rec = recorder(game);
  for (const i of late) {
    if (!kind.pending(t).includes(i)) continue;
    const s = game.seats[i];
    s.missed = (s.missed || 0) + 1;
    if (s.missed >= MISSES_BEFORE_AWAY) s.away = true;
    kind.autoMove(game, i);
    rec.snap();
    if (kind.handDone(t)) break;
  }
  const out = carryOn(game, rec, now);
  touch(game, now);
  return out;
}

/* Someone leaves for good: their seat moves automatically from now on, starting at once
   if it's their turn (while anyone is still there to play). Returns frames, or null. */
function leave(game, { seat, now }) {
  const s = game.seats[seat];
  // Before the start, a guest's seat is simply free again, so someone (or they) can take it.
  if (game.status === "lobby" && seat > 0) {
    game.seats.splice(seat, 1);
    touch(game, now);
    return null;
  }
  if (game.status !== "playing") return null;
  s.away = true;
  s.left = true;
  const kind = kindOf(game);
  if (kind.handDone(game.t) || !kind.pending(game.t).includes(seat)) return null;
  if (!game.seats.some((x) => x.kind === "human" && !x.away)) return null;
  const out = carryOn(game, recorder(game), now, kind.pending(game.t).filter((k) => k !== seat));
  touch(game, now);
  return out;
}

// Coming back: no longer away. If it's your turn, you get a fresh minute.
function comeBack(game, { seat, now }) {
  const s = game.seats[seat];
  s.away = false;
  s.left = false;
  s.missed = 0;
  if (!kindOf(game).untimed && game.status === "playing" && !kindOf(game).handDone(game.t) && kindOf(game).pending(game.t).includes(seat)) {
    game.deadline = Math.max(game.deadline || 0, now + turnMs(kindOf(game)));
  }
  touch(game, now);
}

// What a seat needs after (re)connecting: the lobby, or the table as it is now.
function currentFrame(game, seat) {
  if (game.status !== "playing") return null;
  return { view: kindOf(game).view(game, seat), events: [] };
}

module.exports = {
  PROTOCOL, MAX_SEATS, TURN_MS, NEXT_HAND_MS, GameError, COMPUTERS,
  create, join, start, act, next, tick, leave, comeBack, seatOf, lobbyView, currentFrame, hash,
};
