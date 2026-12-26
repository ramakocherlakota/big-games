/* The rules of Hearts and Spades: four players, thirteen cards each, follow suit,
   the highest card of the suit led wins the trick (in Spades, a spade beats any
   other suit). No DOM; also runs under Node (the server runs the same rules).

   Cards are numbers 0-51 as in shared/cards.js: suit = floor(c / 13) (spades,
   hearts, diamonds, clubs), rank = c % 13 (0 = ace ... 12 = king). Aces are high.

   A table is plain data:
     game: "hearts" | "spades", target: points that end the game
     players[i]: { name, style, hand, taken (tricks), points (Hearts, this hand),
                   score (Hearts, the game), bid (Spades), blind (Spades: null = still
                   deciding on blind nil, true = bid it, false = not), pick (cards chosen to
                   pass), received (cards passed to you) }
     teams (Spades): [{ score, bags }, { score, bags }] — seats 0 and 2 are partners, 1 and 3
     blindNil (Spades: blind nil allowed), swappers (Spades: who exchanges cards after a blind nil)
     phase: "waiting" | "pass" | "blind" | "bid" | "swap" | "play" | "done" (hand over) | "over" (game over)
     dealer, handNo, passDir, toAct, leader, trick [{ player, card }],
     tricks (this hand's finished tricks), lastTrick, broken (hearts or spades played),
     handLog (one entry per hand), result (the last hand's entry), winners, events

   Play goes to the left: seat i is followed by seat (i + 1) % 4.

   Tricks.newTable(players, { game, target }), Tricks.startHand(t, random),
   Tricks.pending(t) (seats that may act now), Tricks.legal(t, i),
   Tricks.act(t, i, { type: "pass", cards } | { type: "blind", blind } | { type: "bid", bid } | { type: "play", card })

   Blind nil (Spades): a player whose team is behind by 100 or more may bid nil
   before looking at their cards. It scores 200 if they take no tricks, minus 200 if
   they take any. After the bidding, the blind nil bidder and their partner each give
   the other 2 cards. Only one player on a team can bid it: once one does, the other
   isn't asked. */
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const Cards = isNode ? require("../cards.js") : root.Cards;

  const SPADES = 0, HEARTS = 1, DIAMONDS = 2, CLUBS = 3;
  const QS = 11;                  // queen of spades
  const TWO_C = 40;               // 2 of clubs
  const DIRS = ["left", "right", "across", "none"];
  const DIR_OFFSET = { left: 1, right: 3, across: 2 };
  const TARGETS = { hearts: [100, 50], spades: [500, 300, 200] };
  const LOSE_AT = -200;           // Spades: a team this far down loses
  const BLIND_BEHIND = 100;       // Spades: how far behind a team must be to bid blind nil

  const suit = Cards.suit;
  // 2 is 1 ... king 12, ace 13.
  const hi = (c) => { const r = c % 13; return r === 0 ? 13 : r; };
  // Hand order: by suit (spades, hearts, clubs, diamonds, so red and black alternate), low to high.
  const SUIT_ORDER = [0, 1, 3, 2];
  const byHand = (a, b) => SUIT_ORDER[suit(a)] - SUIT_ORDER[suit(b)] || hi(a) - hi(b);
  const cardPoints = (c) => (suit(c) === HEARTS ? 1 : c === QS ? 13 : 0);
  const team = (i) => i % 2;
  const partner = (i) => (i + 2) % 4;
  const isOver = (t) => t.phase === "done" || t.phase === "over";

  function newTable(players, opts) {
    const game = opts && opts.game === "spades" ? "spades" : "hearts";
    const target = TARGETS[game].includes(Number(opts && opts.target)) ? Number(opts.target) : TARGETS[game][0];
    if (players.length !== 4) throw new Error("Hearts and Spades need four players.");
    return {
      game, target,
      players: players.map((p) => ({ name: p.name, style: p.style || null, hand: [], taken: 0, points: 0, score: 0, bid: null, blind: false, pick: null, received: [] })),
      blindNil: game === "spades" && !(opts && opts.blindNil === false), swappers: [],
      teams: game === "spades" ? [{ score: 0, bags: 0 }, { score: 0, bags: 0 }] : null,
      handNo: 0, gameNo: 1, dealer: 3, phase: "waiting", passDir: "none",
      toAct: -1, leader: -1, trick: [], tricks: [], lastTrick: null, broken: false,
      handLog: [], result: null, winners: null, events: [],
    };
  }

  function startHand(t, random) {
    if (t.phase !== "waiting" && !isOver(t)) throw new Error("The hand isn't over.");
    if (t.phase === "over") {
      // A new game at the same table.
      t.gameNo++;
      t.handNo = 0;
      t.handLog = [];
      t.winners = null;
      for (const p of t.players) p.score = 0;
      if (t.teams) t.teams = [{ score: 0, bags: 0 }, { score: 0, bags: 0 }];
      t.events.push({ type: "newGame", gameNo: t.gameNo });
    }
    t.handNo++;
    t.dealer = (t.dealer + 1) % 4;
    const deck = Cards.shuffled(random);
    t.players.forEach((p, i) => {
      p.hand = deck.slice(i * 13, i * 13 + 13).sort(byHand);
      p.taken = 0; p.points = 0; p.bid = null; p.blind = false; p.pick = null; p.received = [];
    });
    t.swappers = [];
    t.trick = []; t.tricks = []; t.lastTrick = null; t.broken = false; t.result = null;
    t.toAct = -1; t.leader = -1;
    if (t.game === "hearts") {
      t.passDir = DIRS[(t.handNo - 1) % 4];
      t.events.push({ type: "hand", handNo: t.handNo, dealer: t.dealer, passDir: t.passDir });
      if (t.passDir === "none") beginPlay(t);
      else t.phase = "pass";
    } else {
      t.passDir = "none";
      t.events.push({ type: "hand", handNo: t.handNo, dealer: t.dealer, passDir: "none" });
      // Players on a team far enough behind decide on blind nil before seeing their cards.
      const able = [0, 1, 2, 3].filter((i) => mayBlind(t, i));
      if (able.length) {
        for (const i of able) t.players[i].blind = null;
        t.phase = "blind";
      } else beginBidding(t);
    }
  }

  function mayBlind(t, i) {
    if (t.game !== "spades" || !t.blindNil) return false;
    const k = team(i);
    return t.teams[k].score <= t.teams[1 - k].score - BLIND_BEHIND;
  }

  function beginBidding(t) {
    t.phase = "bid";
    t.players.forEach((p) => { if (p.blind) p.bid = 0; else p.blind = false; });
    t.toAct = nextBidder(t, t.dealer);
    if (t.toAct < 0) afterBidding(t);
  }
  // The next player to the left of seat i who still has to bid, or -1.
  function nextBidder(t, i) {
    for (let k = 1; k <= 4; k++) { const j = (i + k) % 4; if (t.players[j].bid === null) return j; }
    return -1;
  }
  // After a blind nil, the bidder and their partner swap 2 cards; then play begins.
  function afterBidding(t) {
    const blind = [0, 1, 2, 3].filter((i) => t.players[i].blind);
    if (!blind.length) { beginPlay(t); return; }
    t.swappers = blind.flatMap((i) => [i, partner(i)]).sort();
    t.phase = "swap";
    t.toAct = -1;
    t.events.push({ type: "swap", players: t.swappers.slice() });
  }

  function beginPlay(t) {
    t.phase = "play";
    t.leader = t.game === "hearts" ? t.players.findIndex((p) => p.hand.includes(TWO_C)) : (t.dealer + 1) % 4;
    t.toAct = t.leader;
    t.events.push({ type: "lead", player: t.leader });
  }

  // Seats that may act now: everyone still choosing cards to pass, or the one whose turn it is.
  function pending(t) {
    // "picked": as a view shows it
    if (t.phase === "pass") return [0, 1, 2, 3].filter((i) => !t.players[i].pick && !t.players[i].picked);
    if (t.phase === "swap") return t.swappers.filter((i) => !t.players[i].pick && !t.players[i].picked);
    if (t.phase === "blind") return [0, 1, 2, 3].filter((i) => t.players[i].blind === null);
    if ((t.phase === "bid" || t.phase === "play") && t.toAct >= 0) return [t.toAct];
    return [];
  }

  /* The computer's seats that may act now; isPerson(i) says who's a person playing.
     A computer partner lets the person decide on blind nil first, since only one of
     them can bid it. */
  function pendingComputers(t, isPerson) {
    return pending(t).filter((i) => !isPerson(i)
      && !(t.phase === "blind" && isPerson(partner(i)) && t.players[partner(i)].blind === null));
  }

  // The cards seat i may play now.
  function legal(t, i) {
    const hand = t.players[i].hand;
    if (t.phase !== "play" || t.toAct !== i) return [];
    const first = t.tricks.length === 0;
    if (!t.trick.length) {
      if (t.game === "hearts" && first && hand.includes(TWO_C)) return [TWO_C];
      const breaker = t.game === "hearts" ? HEARTS : SPADES;
      if (!t.broken) {
        const others = hand.filter((c) => suit(c) !== breaker);
        if (others.length) return others;
      }
      return hand.slice();
    }
    const led = suit(t.trick[0].card);
    const follow = hand.filter((c) => suit(c) === led);
    if (follow.length) return follow;
    if (t.game === "hearts" && first) {
      // No points on the first trick, unless there's nothing else.
      const safe = hand.filter((c) => cardPoints(c) === 0);
      if (safe.length) return safe;
      const noQueen = hand.filter((c) => c !== QS);
      if (noQueen.length) return noQueen;
    }
    return hand.slice();
  }

  // Why a card can't be played, in words (for the screen), or "" if it can.
  function whyNot(t, i, c) {
    if (legal(t, i).includes(c)) return "";
    const hand = t.players[i].hand;
    if (!t.trick.length) {
      if (t.game === "hearts" && t.tricks.length === 0) return "The 2 of clubs leads the first trick.";
      return t.game === "hearts" ? "Hearts can't be led until a heart has been played." : "Spades can't be led until a spade has been played.";
    }
    const led = suit(t.trick[0].card);
    if (hand.some((x) => suit(x) === led)) return `You have to follow suit: play a ${Cards.SUITS[led].replace(/s$/, "")}.`;
    return "No hearts or queen of spades on the first trick.";
  }

  // The card winning a list of plays so far.
  function winningPlay(t, plays) {
    let best = plays[0];
    for (const p of plays.slice(1)) {
      const s = suit(p.card), bs = suit(best.card);
      if (t.game === "spades" && s === SPADES && bs !== SPADES) best = p;
      else if (s === bs && hi(p.card) > hi(best.card)) best = p;
    }
    return best;
  }

  function act(t, i, a) {
    if (!a || typeof a !== "object") throw new Error("No move.");
    const p = t.players[i];
    if (a.type === "pass") {
      const swap = t.phase === "swap";
      if ((t.phase !== "pass" && !swap) || p.pick || (swap && !t.swappers.includes(i))) throw new Error("Not passing now.");
      const n = swap ? 2 : 3;
      const cards = Array.isArray(a.cards) ? a.cards.map(Number) : [];
      if (cards.length !== n || new Set(cards).size !== n || !cards.every((c) => p.hand.includes(c))) throw new Error(`Pass ${n === 2 ? "two" : "three"} of your own cards.`);
      p.pick = cards.sort(byHand);
      t.events.push({ type: "picked", player: i });
      if (swap ? t.swappers.every((k) => t.players[k].pick) : t.players.every((q) => q.pick)) (swap ? doSwap : doPass)(t);
      return;
    }
    if (a.type === "blind") {
      if (t.phase !== "blind" || p.blind !== null) throw new Error("Not deciding on blind nil now.");
      const yes = !!a.blind;
      if (yes && t.players[partner(i)].blind) throw new Error("Your partner already bid blind nil.");
      p.blind = yes;
      t.events.push({ type: "blind", player: i, blind: yes });
      // Only one player on a team can, so there's nothing left for the partner to decide.
      if (yes && t.players[partner(i)].blind === null) t.players[partner(i)].blind = false;
      if (pending(t).length === 0) beginBidding(t);
      return;
    }
    if (a.type === "bid") {
      const b = Number(a.bid);
      if (t.phase !== "bid" || t.toAct !== i) throw new Error("It isn't your turn to bid.");
      if (!Number.isInteger(b) || b < 0 || b > 13) throw new Error("Bid 0 to 13.");
      p.bid = b;
      t.events.push({ type: "bid", player: i, bid: b });
      t.toAct = nextBidder(t, i);
      if (t.toAct < 0) afterBidding(t);
      return;
    }
    if (a.type === "play") {
      const c = Number(a.card);
      if (t.phase !== "play" || t.toAct !== i) throw new Error("It isn't your turn.");
      if (!legal(t, i).includes(c)) throw new Error(whyNot(t, i, c) || "You can't play that card.");
      p.hand = p.hand.filter((x) => x !== c);
      t.trick.push({ player: i, card: c });
      const breaker = t.game === "hearts" ? HEARTS : SPADES;
      const broke = !t.broken && suit(c) === breaker;
      if (broke) t.broken = true;
      t.events.push({ type: "play", player: i, card: c, broke });
      if (t.trick.length < 4) { t.toAct = (i + 1) % 4; return; }
      const win = winningPlay(t, t.trick);
      const pts = t.trick.reduce((s, x) => s + cardPoints(x.card), 0);
      const w = t.players[win.player];
      w.taken++;
      if (t.game === "hearts") w.points += pts;
      const done = { leader: t.trick[0].player, cards: t.trick, winner: win.player, points: pts };
      t.tricks.push(done);
      t.lastTrick = done;
      t.trick = [];
      t.events.push({ type: "trick", winner: win.player, card: win.card, cards: done.cards, points: pts, number: t.tricks.length });
      if (t.tricks.length === 13) endHand(t);
      else { t.toAct = win.player; t.leader = win.player; }
      return;
    }
    throw new Error("That isn't a move.");
  }

  function doPass(t) {
    const off = DIR_OFFSET[t.passDir];
    for (const p of t.players) p.hand = p.hand.filter((c) => !p.pick.includes(c));
    t.players.forEach((p, i) => {
      const to = t.players[(i + off) % 4];
      to.received = p.pick.slice();
    });
    for (const p of t.players) p.hand = p.hand.concat(p.received).sort(byHand);
    t.events.push({ type: "passed", dir: t.passDir });
    beginPlay(t);
  }

  function doSwap(t) {
    for (const i of t.swappers) { const p = t.players[i]; p.hand = p.hand.filter((c) => !p.pick.includes(c)); }
    for (const i of t.swappers) t.players[partner(i)].received = t.players[i].pick.slice();
    for (const i of t.swappers) { const p = t.players[i]; p.hand = p.hand.concat(p.received).sort(byHand); }
    t.events.push({ type: "swapped", players: t.swappers.slice() });
    beginPlay(t);
  }

  // Spades: one team's score for the hand.
  function teamHand(t, k) {
    const ms = [k, k + 2];
    const out = { team: k, bid: 0, made: 0, nils: [], points: 0, bagsAdded: 0, set: false, bagPenalty: 0 };
    for (const m of ms) {
      const p = t.players[m];
      if (p.bid === 0) {
        const ok = p.taken === 0;
        const worth = p.blind ? 200 : 100;
        out.nils.push({ player: m, made: ok, taken: p.taken, blind: !!p.blind });
        out.points += ok ? worth : -worth;
        out.bagsAdded += p.taken;              // a nil bidder's tricks count as bags
      } else {
        out.bid += p.bid;
        out.made += p.taken;
      }
    }
    if (out.bid > 0) {
      if (out.made >= out.bid) { out.points += 10 * out.bid; out.bagsAdded += out.made - out.bid; }
      else { out.points -= 10 * out.bid; out.set = true; }
    }
    out.points += out.bagsAdded;
    let bags = t.teams[k].bags + out.bagsAdded;
    while (bags >= 10) { bags -= 10; out.points -= 100; out.bagPenalty++; }
    out.bags = bags;
    return out;
  }

  function endHand(t) {
    t.toAct = -1;
    let entry;
    if (t.game === "hearts") {
      const pts = t.players.map((p) => p.points);
      const moon = pts.indexOf(26);
      const added = moon >= 0 ? pts.map((x, i) => (i === moon ? 0 : 26)) : pts;
      t.players.forEach((p, i) => { p.score += added[i]; });
      entry = { handNo: t.handNo, points: pts, added, moon, totals: t.players.map((p) => p.score) };
    } else {
      const teams = [0, 1].map((k) => teamHand(t, k));
      teams.forEach((x, k) => { t.teams[k].score += x.points; t.teams[k].bags = x.bags; });
      entry = { handNo: t.handNo, bids: t.players.map((p) => p.bid), taken: t.players.map((p) => p.taken), teams, totals: t.teams.map((x) => x.score) };
    }
    t.handLog.push(entry);
    t.result = entry;
    t.phase = "done";
    t.events.push({ type: "handEnd", result: entry });
    const winners = gameWinners(t);
    if (winners) {
      t.phase = "over";
      t.winners = winners;
      t.events.push({ type: "gameOver", winners });
    }
  }

  // Who won the game, if it's over: seats (Hearts: lowest score; Spades: both partners).
  function gameWinners(t) {
    if (t.game === "hearts") {
      const s = t.players.map((p) => p.score);
      if (Math.max(...s) < t.target) return null;
      const low = Math.min(...s);
      return [0, 1, 2, 3].filter((i) => s[i] === low);
    }
    const [a, b] = t.teams.map((x) => x.score);
    const ended = a >= t.target || b >= t.target || a <= LOSE_AT || b <= LOSE_AT;
    if (!ended || a === b) return null;
    const k = a > b ? 0 : 1;
    return [k, k + 2];
  }

  const api = {
    SPADES, HEARTS, DIAMONDS, CLUBS, QS, TWO_C, DIRS, DIR_OFFSET, TARGETS, LOSE_AT, BLIND_BEHIND, SUIT_ORDER,
    hi, byHand, cardPoints, team, partner, isOver, mayBlind,
    newTable, startHand, pending, pendingComputers, legal, whyNot, winningPlay, act,
  };
  if (isNode) module.exports = api;
  else root.Tricks = api;
})(this);
