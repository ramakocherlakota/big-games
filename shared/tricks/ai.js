/* The computer players for Hearts and Spades, and the Hint.

   They only use their own cards and what everyone can see: the cards played so
   far, who couldn't follow suit, the bids and the tricks taken. So decide() works
   the same on the real table and on a seat's view (view.js), which is how the Hint
   uses it. Each decision comes with a reason in plain words.

   TricksAI.decide(t, i) -> { type: "pass", cards } | { type: "blind", blind } | { type: "bid", bid } | { type: "play", card }, plus why */
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const Cards = isNode ? require("../cards.js") : root.Cards;
  const T = isNode ? require("./engine.js") : root.Tricks;
  const { SPADES, HEARTS, QS, hi, cardPoints } = T;
  const suit = Cards.suit;
  const name = (c) => Cards.cardName(c).replace(/^./, (x) => x.toLowerCase());
  const suitName = (s) => Cards.SUITS[s];

  // ---------- What everyone knows ----------
  function playedSet(t) {
    const out = new Set();
    for (const tr of t.tricks) for (const x of tr.cards) out.add(x.card);
    for (const x of t.trick) out.add(x.card);
    return out;
  }
  // voids[p] = suits player p has shown they don't have.
  function voids(t) {
    const v = [new Set(), new Set(), new Set(), new Set()];
    for (const tr of t.tricks.concat(t.trick.length ? [{ cards: t.trick }] : [])) {
      const led = suit(tr.cards[0].card);
      for (const x of tr.cards) if (suit(x.card) !== led) v[x.player].add(led);
    }
    return v;
  }
  // Cards nobody has played yet that aren't in my hand.
  function unseen(t, i) {
    const played = playedSet(t);
    const mine = new Set(t.players[i].hand);
    const out = [];
    for (let c = 0; c < 52; c++) if (!played.has(c) && !mine.has(c)) out.push(c);
    return out;
  }
  const highest = (cs) => cs.reduce((a, b) => (hi(b) > hi(a) ? b : a));
  const lowest = (cs) => cs.reduce((a, b) => (hi(b) < hi(a) ? b : a));
  // A card nobody else can beat in its suit (ignoring trumps).
  const isMaster = (c, out) => !out.some((x) => suit(x) === suit(c) && hi(x) > hi(c));

  function decide(t, i, random) {
    if (t.phase === "pass") return heartsPass(t, i);
    if (t.phase === "blind") return spadesBlind(t, i);
    if (t.phase === "swap") return spadesSwap(t, i);
    if (t.phase === "bid") return spadesBid(t, i);
    if (t.phase === "play") return t.game === "hearts" ? heartsPlay(t, i, random) : spadesPlay(t, i);
    return null;
  }

  // =================== Hearts ===================

  // ---------- Shooting the moon, and stopping it ----------
  /* These numbers were chosen by playing thousands of hands against other settings
     and against the version that only avoided points.
     passLosers, startLosers, laterLosers: how many of my cards may look like losing
     a trick for a try at the moon, when passing, on the first 3 tricks, and after.
     threat: how many points one player must have, all of them so far, and streak: how
     many tricks in a row they must have won, before the others start to stop them.
     queenLeft: with this many cards left, even take the queen of spades to do it. */
  const MOON = { passLosers: 3, startLosers: 2, laterLosers: 1, threat: 8, streak: 2, queenLeft: 4 };

  // About how many tricks these cards would lose if I kept leading them from the top.
  function losers(hand, out) {
    let sum = 0;
    for (let s = 0; s < 4; s++) {
      const mine = hand.filter((c) => suit(c) === s).map(hi).sort((a, b) => b - a);
      const theirs = out.filter((c) => suit(c) === s).map(hi).sort((a, b) => b - a);
      for (const h of mine) {
        if (!theirs.length) break;                 // nobody else has any left
        // About how many of the others still have one to play.
        const follow = Math.min(theirs.length, Math.round(3 * (1 - Math.pow(2 / 3, theirs.length))));
        if (theirs[0] > h) { sum++; theirs.shift(); theirs.splice(theirs.length - Math.max(0, follow - 1)); }
        else theirs.splice(theirs.length - follow);
      }
    }
    return sum;
  }
  // Could I still take every point? Nobody else has any, and my cards look strong enough.
  function moonOn(t, i, out) {
    if (t.players.some((p, k) => k !== i && p.points > 0)) return false;
    return losers(t.players[i].hand, out) <= (t.tricks.length < 3 ? MOON.startLosers : MOON.laterLosers);
  }
  // Is somebody else on the way to it? The player, or -1.
  function moonThreat(t, i) {
    const k = t.players.findIndex((p) => p.points > 0);
    if (k < 0 || k === i || t.players[k].points < MOON.threat) return -1;
    if (t.players.some((p, j) => j !== k && p.points > 0)) return -1;
    // Someone who was only stuck with the queen goes back to losing tricks.
    const recent = t.tricks.slice(-MOON.streak);
    return recent.every((tr) => tr.winner === k) ? k : -1;
  }
  // The 3 cards to pass that leave the best hand for the moon, if it's good enough.
  function moonPass(hand) {
    const out = [];
    for (let c = 0; c < 52; c++) if (!hand.includes(c)) out.push(c);
    let best = null, bestN = Infinity;
    for (let a = 0; a < hand.length; a++) for (let b = a + 1; b < hand.length; b++) for (let d = b + 1; d < hand.length; d++) {
      const n = losers(hand.filter((c, k) => k !== a && k !== b && k !== d), out) + (hi(hand[a]) + hi(hand[b]) + hi(hand[d])) / 1000;
      if (n < bestN) { bestN = n; best = [hand[a], hand[b], hand[d]]; }
    }
    return bestN <= MOON.passLosers + 0.1 ? best : null;
  }
  // A card for the moon, or null to play the ordinary way.
  function moonPlay(t, i, L, out, play) {
    const me = t.players[i];
    if (!moonOn(t, i, out)) return null;
    const go = me.points ? `You have all ${me.points} points so far, so keep going for the moon` : "Your cards are strong enough to try for the moon: all 26 points, which gives everyone else 26";
    const len = (s) => me.hand.filter((c) => suit(c) === s).length;
    if (!t.trick.length) {
      const sure = L.filter((c) => isMaster(c, out));
      if (sure.length) {
        const c = sure.sort((a, b) => len(suit(b)) - len(suit(a)) || hi(b) - hi(a))[0];
        return play(c, `${go}. Lead the ${name(c)}: nobody can beat it.`);
      }
      const c = L.slice().sort((a, b) => hi(b) - hi(a))[0];
      return play(c, `${go}. Lead the ${name(c)}, your highest.`);
    }
    const led = suit(t.trick[0].card);
    const win = T.winningPlay(t, t.trick);
    const pts = t.trick.reduce((s, x) => s + cardPoints(x.card), 0);
    const last = t.trick.length === 3;
    if (suit(L[0]) === led) {
      const over = L.filter((c) => hi(c) > hi(win.card));
      if (over.length) {
        const c = last ? lowest(over) : highest(over);
        return play(c, `${go}. Win this trick with the ${name(c)}.`);
      }
      if (pts) return null;                          // somebody else gets a point: it's over
      const c = lowest(L);
      return play(c, `${go}. You can't win this trick, but it has no points in it, so lose your lowest: the ${name(c)}.`);
    }
    if (pts) return null;
    // Out of the suit: throw away the card that helps least, never a point.
    const spare = L.filter((c) => !cardPoints(c));
    if (!spare.length) return null;
    const c = spare.slice().sort((a, b) => losers(me.hand.filter((x) => x !== a), out) - losers(me.hand.filter((x) => x !== b), out) || hi(a) - hi(b))[0];
    return play(c, `${go}. Throw away the ${name(c)}, the card that helps least, and keep your hearts.`);
  }
  // A card to stop somebody else's moon, or null to play the ordinary way.
  function stopMoon(t, i, L, out, play) {
    const k = moonThreat(t, i);
    if (k < 0) return null;
    const me = t.players[i];
    const them = t.players[k].name;
    const why = `${them} ${them === "You" ? "have" : "has"} all ${t.players[k].points} points so far and may be shooting the moon`;
    if (!t.trick.length) {
      const c = L.filter((x) => suit(x) === HEARTS && isMaster(x, out));
      return c.length ? play(lowest(c), `${why}. Lead the ${name(lowest(c))}: it wins, and one heart is enough to stop them.`) : null;
    }
    const led = suit(t.trick[0].card);
    const win = T.winningPlay(t, t.trick);
    const pts = t.trick.reduce((s, x) => s + cardPoints(x.card), 0);
    const last = t.trick.length === 3;
    const theyMayWin = win.player === k || !t.trick.some((x) => x.player === k);
    if (suit(L[0]) === led) {
      const over = L.filter((c) => hi(c) > hi(win.card) && c !== QS);
      if (theyMayWin && over.length && (pts || led === HEARTS) && (pts < 13 || me.hand.length <= MOON.queenLeft)) {
        const c = last ? lowest(over) : highest(over);
        return play(c, `${why}. Take this trick with the ${name(c)}: a few points now are better than 26.`);
      }
      // Can't take it: hold back the high card for later.
      if (theyMayWin && !over.length) { const c = lowest(L); return play(c, `${why}. You can't win this trick, so play low and keep a high card to stop them later.`); }
      return null;
    }
    if (win.player !== k && last) {
      const h = L.filter((c) => cardPoints(c));
      if (h.length) { const c = h.includes(QS) ? QS : lowest(h); return play(c, `${why}. ${t.players[win.player].name} is winning this trick, so give them the ${name(c)}: that stops the moon.`); }
      return null;
    }
    // Keep the cards that could still win a trick, and high hearts above all.
    const useful = (c) => (isMaster(c, out) ? 20 : 0) + (suit(c) === HEARTS ? 8 : 0) + hi(c);
    const c = L.slice().sort((a, b) => useful(a) - useful(b))[0];
    return play(c, `${why}. Throw away the ${name(c)} and keep the cards that could win a trick from them.`);
  }

  // How much a card is worth getting rid of when passing.
  function passDanger(c, hand) {
    const s = suit(c), h = hi(c);
    const len = hand.filter((x) => suit(x) === s).length;
    const lowSpades = hand.filter((x) => suit(x) === SPADES && hi(x) < 11).length;
    if (c === QS) return lowSpades >= 4 ? 10 : 100;
    if (s === SPADES && h > 11) return hand.includes(QS) || lowSpades < 4 ? 90 : 8;
    if (s === SPADES) return h;
    if (s === HEARTS) return h >= 9 ? 40 + h * 3 : h;
    // Clubs and diamonds: high cards, more so in a short suit (passing them may leave a void).
    return h * 3 + (len <= 3 ? 25 - len * 6 : 0);
  }
  function heartsPass(t, i) {
    const hand = t.players[i].hand;
    const moon = moonPass(hand);
    if (moon) return { type: "pass", cards: moon, why: `Your hand is strong enough to try for the moon: all 26 points, which gives everyone else 26. So keep your high cards, and pass the ${Cards.list(moon.map(name))}, which could lose you a trick.` };
    const pick = hand.slice().sort((a, b) => passDanger(b, hand) - passDanger(a, hand)).slice(0, 3);
    const why = [];
    if (pick.includes(QS)) why.push("the queen of spades costs 13 points if you take it");
    if (pick.some((c) => suit(c) === SPADES && hi(c) > 11)) why.push("the ace and king of spades can catch the queen");
    if (pick.some((c) => suit(c) === HEARTS)) why.push("high hearts win tricks full of points");
    if (pick.some((c) => suit(c) > HEARTS)) why.push("high clubs and diamonds win tricks; passing them can also leave you out of a suit, so you can throw away points later");
    return { type: "pass", cards: pick, why: `Pass the ${Cards.list(pick.map(name))}: ${Cards.list(why)}.` };
  }

  function heartsPlay(t, i) {
    const me = t.players[i];
    const L = T.legal(t, i);
    const out = unseen(t, i);
    const qsOut = out.includes(QS);
    const first = t.tricks.length === 0;
    const play = (card, why) => ({ type: "play", card, why });
    if (L.length === 1) {
      return play(L[0], first && L[0] === T.TWO_C ? "The 2 of clubs always leads the first trick." : `The ${name(L[0])} is the only card you can play.`);
    }

    const special = moonPlay(t, i, L, out, play) || stopMoon(t, i, L, out, play);
    if (special) return special;

    // ---- Leading ----
    if (!t.trick.length) {
      const holdTopSpade = me.hand.some((c) => suit(c) === SPADES && hi(c) >= 11);
      const lowSpades = L.filter((c) => suit(c) === SPADES && hi(c) < 11);
      if (qsOut && !holdTopSpade && lowSpades.length) {
        return play(highest(lowSpades), "Lead a spade below the queen: it can't win if the queen is played, and it pushes whoever has the queen of spades to play it.");
      }
      // The card least likely to win: the lowest card, counting how many higher ones are still out.
      let best = null, bestScore = Infinity;
      for (const c of L) {
        const higher = out.filter((x) => suit(x) === suit(c) && hi(x) > hi(c)).length;
        const lower = out.filter((x) => suit(x) === suit(c) && hi(x) < hi(c)).length;
        let score = lower * 3 - higher;
        if (suit(c) === HEARTS) score += 4;                  // leading hearts hands out points
        if (suit(c) === SPADES && me.hand.includes(QS)) score += 6;  // keep spades to protect the queen
        if (higher === 0) score += 20;                       // a sure winner
        if (score < bestScore) { bestScore = score; best = c; }
      }
      const higher = out.filter((x) => suit(x) === suit(best) && hi(x) > hi(best)).length;
      return play(best, higher ? `Lead the ${name(best)}: a low card that someone else will probably beat, so you won't take the trick.`
        : `Lead the ${name(best)}. Every card you can lead would win, so this one is the least costly.`);
    }

    // ---- Following ----
    const led = suit(t.trick[0].card);
    const win = T.winningPlay(t, t.trick);
    const pts = t.trick.reduce((s, x) => s + cardPoints(x.card), 0);
    const last = t.trick.length === 3;
    if (suit(L[0]) === led) {
      if (led === SPADES && L.includes(QS) && hi(win.card) > 11) {
        return play(QS, `${t.players[win.player].name} played the ${name(win.card)}, so drop your queen of spades on it: they take the 13 points.`);
      }
      const under = L.filter((c) => hi(c) < hi(win.card));
      if (last && pts === 0) {
        const safe = L.filter((c) => c !== QS);
        if (safe.length) return play(highest(safe), `There are no points in this trick and you play last, so get rid of a high card: the ${name(highest(safe))}.`);
      }
      if (under.length) {
        const c = highest(under);
        return play(c, `Play the ${name(c)}: the highest card you have that's still under the ${name(win.card)}, so you don't take the trick.`);
      }
      const safe = L.filter((c) => c !== QS);
      const pool = safe.length ? safe : L;
      if (last) return play(highest(pool), `All your ${suitName(led)} beat the ${name(win.card)}, so you take this trick anyway. Use your highest, the ${name(highest(pool))}.`);
      return play(lowest(pool), `All your ${suitName(led)} beat the ${name(win.card)}. Play your lowest, the ${name(lowest(pool))}: someone after you may still play higher.`);
    }

    // ---- Can't follow suit: throw something away ----
    if (L.includes(QS)) return play(QS, `You have no ${suitName(led)}, so throw away the queen of spades. ${t.players[win.player].name} is winning the trick and takes the 13 points.`);
    const bigSpades = L.filter((c) => suit(c) === SPADES && hi(c) > 11);
    if (qsOut && bigSpades.length) return play(highest(bigSpades), `You have no ${suitName(led)}. Throw away the ${name(highest(bigSpades))}: while the queen of spades is out, it could catch her later.`);
    const hearts = L.filter((c) => suit(c) === HEARTS);
    if (hearts.length && !first) return play(highest(hearts), `You have no ${suitName(led)}, so give away a heart: the ${name(highest(hearts))}. ${t.players[win.player].name} is winning the trick.`);
    // A high card from your shortest suit.
    const counts = {};
    for (const c of me.hand) counts[suit(c)] = (counts[suit(c)] || 0) + 1;
    const c = L.slice().sort((a, b) => hi(b) - counts[suit(b)] * 2 - (hi(a) - counts[suit(a)] * 2))[0];
    return play(c, `You have no ${suitName(led)}. Throw away the ${name(c)}, a high card that could win a trick later.`);
  }

  // =================== Spades ===================

  // How often a king without the ace wins, by the length of its suit (measured over 25,000
  // hands): the longer the suit, the sooner someone is out of it and can trump.
  const KING = [0, 0.2, 0.75, 0.7, 0.6, 0.5, 0.4, 0.25];
  // About how many tricks a hand should take.
  function estimate(hand) {
    const by = [[], [], [], []];
    for (const c of hand) by[suit(c)].push(hi(c));
    const sp = by[SPADES];
    let e = 0;
    let topSpades = 0;
    for (const h of sp) {
      if (h === 13) { e += 1; topSpades++; }
      else if (h === 12) { e += sp.length >= 2 ? 0.9 : 0.4; topSpades++; }
      else if (h === 11) { e += sp.length >= 3 ? 0.7 : 0.2; topSpades++; }
      else if (h === 10 && sp.length >= 4) { e += 0.4; topSpades++; }
    }
    if (sp.length > 3) e += (sp.length - 3) * 0.8;
    let ruffs = 0;
    for (const s of [1, 2, 3]) {
      const x = by[s], len = x.length;
      if (x.includes(13)) e += len <= 5 ? 0.95 : 0.6;
      if (x.includes(12)) e += x.includes(13) && len <= 5 ? 0.7 : KING[Math.min(len, 7)];
      if (x.includes(11) && len >= 3 && len <= 4) e += 0.3;
      if (len === 0) ruffs += 1;
      else if (len === 1) ruffs += 0.6;
      else if (len === 2) ruffs += 0.2;
    }
    const spareSpades = Math.max(0, Math.min(sp.length, 3) - topSpades);
    e += Math.min(ruffs, spareSpades) * 0.85;
    return e;
  }
  /* How much the bids so far move a close bid: up when the others have bid less than
     usual (they're weak, so more tricks are left for you), down when they've bid more.
     Nil bids are left out: they aren't a count of tricks. */
  const USUAL_BID = 3, LEAN = 0.1, MAX_LEAN = 0.4;
  function bidLean(t) {
    const bids = t.players.map((q) => q.bid).filter((b) => b > 0);
    const extra = bids.reduce((s, b) => s + (USUAL_BID - b), 0) * LEAN;
    return Math.max(-MAX_LEAN, Math.min(MAX_LEAN, extra));
  }

  const CAUTION = 0.15;           // round a bit down: being set costs more than a bag
  function spadesBid(t, i) {
    const hand = t.players[i].hand;
    const e = estimate(hand);
    const p = t.players[T.partner(i)];
    const bidSoFar = t.players.reduce((s, q) => s + (q.bid || 0), 0);
    const highSpade = hand.some((c) => suit(c) === SPADES && hi(c) >= 11);
    const spadeCount = hand.filter((c) => suit(c) === SPADES).length;
    const aces = hand.filter((c) => hi(c) === 13).length;
    const kings = hand.filter((c) => hi(c) === 12).length;
    if (e < 1.2 && !highSpade && spadeCount <= 3 && aces === 0 && kings <= 1 && p.bid !== 0) {
      return { type: "bid", bid: 0, why: "Bid nil: no high spades and almost no high cards, so you can probably avoid taking any tricks. Nil scores 100 if you take none, and loses 100 if you take even one." };
    }
    // What the others have bid says something about where the tricks are: it can tip a close bid.
    const alone = Math.max(1, Math.round(e - CAUTION));
    const lean = bidLean(t);
    let b = Math.max(1, Math.round(e - CAUTION + lean));
    const tipped = b - alone;
    if (p.bid === 0) b += 1;                       // partner went nil: take extra tricks to cover them
    b = Math.max(1, Math.min(b, 13 - bidSoFar));
    const why = `Bid ${b}. Your aces, kings and spades are worth about ${Math.round(e * 10) / 10} tricks` +
      (p.bid === 0 ? `, plus one more because ${p.name} bid nil and needs you to win tricks for them` : "") +
      (tipped > 0 ? ". That's close, and the others have bid low, so there should be more tricks left for you"
        : tipped < 0 ? ". That's close, and the others have bid high, so there should be fewer tricks left for you" : "") +
      ". It's better to bid a little low than to be set.";
    return { type: "bid", bid: b, why };
  }

  /* Blind nil, decided without looking at the cards (the computer never peeks):
     only when the team is far behind, or the others are close to winning. */
  function spadesBlind(t, i) {
    const k = T.team(i);
    const us = t.teams[k].score, them = t.teams[1 - k].score;
    const behind = them - us;
    const p = t.players[T.partner(i)];
    const scared = behind >= 200 || (behind >= 100 && them >= t.target - 120);
    if (scared && !p.blind) {
      return { type: "blind", blind: true, why: `Your team is ${behind} points behind${them >= t.target - 120 ? ` and the others are close to ${t.target}` : ""}. Blind nil is a gamble: 200 points if you take no tricks, minus 200 if you take any, and you swap 2 cards with ${p.name} to help.` };
    }
    if (p.blind) return { type: "blind", blind: false, why: `${p.name} already bid blind nil, and only one player on a team can.` };
    return { type: "blind", blind: false, why: behind >= 200
      ? `Your team is ${behind} points behind, but ${p.name} may bid it; look at your cards and bid normally.`
      : `Your team is ${behind} points behind: that's not desperate enough for a blind nil, which loses 200 points if you take even one trick. Look at your cards and bid normally.` };
  }
  // After a blind nil: the bidder gives away their two most dangerous cards; the partner gives two low ones back.
  function spadesSwap(t, i) {
    const me = t.players[i];
    const pi = T.partner(i);
    const pn = t.players[pi].name;
    const val = (c) => hi(c) + (suit(c) === SPADES ? 14 : 0);
    if (me.blind) {
      const give = me.hand.slice().sort((a, b) => val(b) - val(a)).slice(0, 2);
      return { type: "pass", cards: give, why: `You bid blind nil: give ${pn} your two most dangerous cards, the ${Cards.list(give.map(name))}. High cards and spades are what win tricks.` };
    }
    const side = me.hand.filter((c) => suit(c) !== SPADES);
    const pool = side.length >= 2 ? side : me.hand;
    const give = pool.slice().sort((a, b) => hi(a) - hi(b)).slice(0, 2);
    return { type: "pass", cards: give, why: `${pn} bid blind nil: give them your two lowest cards, the ${Cards.list(give.map(name))}, which are easy to lose tricks with.` };
  }

  const SET_REACH = 3;            // go for setting the others when it takes at most this many more tricks
  function spadesPlay(t, i) {
    const me = t.players[i];
    const L = T.legal(t, i);
    const out = unseen(t, i);
    const pi = T.partner(i);
    const pt = t.players[pi];
    const play = (card, why) => ({ type: "play", card, why });
    const mates = [i, pi];
    const teamBid = mates.reduce((s, m) => s + (t.players[m].bid > 0 ? t.players[m].bid : 0), 0);
    const teamTaken = mates.reduce((s, m) => s + (t.players[m].bid > 0 ? t.players[m].taken : 0), 0);
    const need = teamBid - teamTaken;
    const amNil = me.bid === 0 && me.taken === 0;
    const partnerNil = pt.bid === 0 && pt.taken === 0;
    const nonSpade = (cs) => cs.filter((c) => suit(c) !== SPADES);
    if (L.length === 1) return play(L[0], `The ${name(L[0])} is the only card you can play.`);

    // ---- Bid nil: never win a trick ----
    if (amNil) {
      if (!t.trick.length) {
        const c = lowest(nonSpade(L).length ? nonSpade(L) : L);
        return play(c, `You bid nil, so lead your lowest card, the ${name(c)}, and let someone else win.`);
      }
      const win = T.winningPlay(t, t.trick);
      const led = suit(t.trick[0].card);
      if (suit(L[0]) === led) {
        const under = L.filter((c) => !(suit(win.card) === led && hi(c) > hi(win.card)));
        if (under.length) return play(highest(under), `You bid nil: play the ${name(highest(under))}, your highest card that still loses to the ${name(win.card)}.`);
        return play(lowest(L), `You bid nil but every card you have beats the ${name(win.card)}. Play your lowest and hope someone after you plays higher.`);
      }
      const side = nonSpade(L);
      if (side.length) return play(highest(side), `You bid nil and have no ${suitName(led)}: throw away a high card you might win with later, the ${name(highest(side))}.`);
      const under = L.filter((c) => suit(win.card) === SPADES && hi(c) < hi(win.card));
      if (under.length) return play(highest(under), `Only spades left: the ${name(highest(under))} stays under the ${name(win.card)}.`);
      return play(lowest(L), "Only spades left, so play your lowest.");
    }

    // ---- Can the others still be set? They need oppNeed of the tricks left (this one
    // included), so taking setNeed of them leaves the others short. Once our own bid
    // is made that's worth a few bags, if it's within reach.
    const opps = [1, 3].map((k) => t.players[(i + k) % 4]).filter((o) => o.bid > 0);
    const oppNeed = opps.reduce((s, o) => s + o.bid - o.taken, 0);
    const left = me.hand.length;
    const setNeed = left - oppNeed + 1;
    const setting = need <= 0 && !partnerNil && oppNeed > 0 && setNeed > 0 && setNeed <= SET_REACH;
    const wantTricks = need > 0 || partnerNil || setting;
    const setWhy = `Your team has made its bid, but the others still need ${oppNeed === left ? (left === 1 ? "the last trick" : `all ${left} tricks left`) : `${oppNeed} of the ${left} tricks left`}: take ${setNeed === 1 ? "one more" : `${setNeed} more`} to set them.`;

    // ---- An opponent bid nil and hasn't taken a trick: try to make them take one.
    // Breaking a nil costs their team 100 points, worth more than a trick of our own.
    // (Looking after our own nil comes first.)
    const nilOpp = [1, 3].map((k) => (i + k) % 4).find((o) => t.players[o].bid === 0 && t.players[o].taken === 0);
    if (nilOpp !== undefined && !partnerNil) {
      const nn = t.players[nilOpp].name;
      const v = voids(t)[nilOpp];
      if (!t.trick.length) {
        // Lead low in a suit they still have, so they may have to play over it.
        const pool = L.filter((c) => !v.has(suit(c)));
        const side = nonSpade(pool);
        const from = side.length ? side : pool.length ? pool : L;
        const c = lowest(from);
        return play(c, `${nn} bid nil. Lead a low card, the ${name(c)}, so ${nn} may be stuck winning it.`);
      }
      const ledS = suit(t.trick[0].card);
      const winNow = T.winningPlay(t, t.trick);
      const beatsNow = (c) => (suit(c) === suit(winNow.card) ? hi(c) > hi(winNow.card) : suit(c) === SPADES);
      const nilPlayed = t.trick.some((x) => x.player === nilOpp);
      if (nilPlayed && winNow.player === nilOpp) {
        const under = L.filter((c) => !beatsNow(c));
        if (under.length) {
          const followers = under.filter((c) => suit(c) === ledS);
          const c = followers.length ? highest(followers) : highest(nonSpade(under).length ? nonSpade(under) : under);
          return play(c, `${nn} bid nil and is winning this trick. Stay under with the ${name(c)} so ${nn} has to take it.`);
        }
      } else if (!nilPlayed) {
        // They play after us: play low, and don't trump, so their card can win.
        if (suit(L[0]) === ledS) {
          const c = lowest(L);
          return play(c, `${nn} bid nil and plays after you. Play low, the ${name(c)}, so ${nn}'s card might win.`);
        }
        const side = nonSpade(L);
        if (side.length) {
          const c = highest(side);
          return play(c, `${nn} bid nil and plays after you. Don't trump: throw away the ${name(c)} so ${nn}'s card might win.`);
        }
      }
    }

    // ---- Leading ----
    if (!t.trick.length && partnerNil) {
      // Partner bid nil: lead high, so they can play under it. Best is a sure winner;
      // next a high card in a suit they're out of (they can throw anything away);
      // never a low card that leaves them stuck winning.
      const v = voids(t)[pi];
      const side = nonSpade(L);
      const masters = side.filter((c) => isMaster(c, out));
      if (masters.length) {
        const c = highest(masters);
        return play(c, `${pt.name} bid nil. Lead the ${name(c)}: nobody can beat it, so ${pt.name} is safe this trick.`);
      }
      const sp = L.filter((c) => suit(c) === SPADES);
      if (sp.length && isMaster(highest(sp), out)) return play(highest(sp), `${pt.name} bid nil. Lead the ${name(highest(sp))}, the highest spade left, so ${pt.name} can play under it.`);
      const pool = side.length ? side : L;
      const voidSuit = pool.filter((c) => v.has(suit(c)));
      const c = highest(voidSuit.length ? voidSuit : pool);
      return play(c, voidSuit.length ? `${pt.name} bid nil and is out of ${suitName(suit(c))}. Lead the ${name(c)} high: they can throw away any card.`
        : `${pt.name} bid nil. Lead high, the ${name(c)}, so ${pt.name} can play under it.`);
    }
    if (!t.trick.length) {
      if (wantTricks) {
        const masters = nonSpade(L).filter((c) => isMaster(c, out));
        // A master that an opponent can't trump right away.
        const v = voids(t);
        const safeMasters = masters.filter((c) => ![1, 3].some((k) => v[(i + k) % 4].has(suit(c)) && !v[(i + k) % 4].has(SPADES)));
        if (safeMasters.length) {
          const c = highest(safeMasters);
          if (setting) return play(c, `${setWhy} Lead the ${name(c)}: nobody left has a higher ${suitName(suit(c)).replace(/s$/, "")}.`);
          return play(c, `Your team still needs ${need > 0 ? Cards.plural(need, "trick") : "to protect " + pt.name + "'s nil"}. Lead the ${name(c)}: nobody left has a higher ${suitName(suit(c)).replace(/s$/, "")}.`);
        }
        const sp = L.filter((c) => suit(c) === SPADES);
        if (sp.length && isMaster(highest(sp), out)) {
          return play(highest(sp), `${setting ? setWhy + " " : ""}Lead the ${name(highest(sp))}, the highest spade left: a sure trick, and it pulls out the others' spades.`);
        }
      }
      // A low card from your longest side suit.
      const side = nonSpade(L);
      const pool = side.length ? side : L;
      const len = (s) => me.hand.filter((x) => suit(x) === s).length;
      const c = pool.slice().sort((a, b) => len(suit(b)) - len(suit(a)) || hi(a) - hi(b))[0];
      return play(c, wantTricks ? `${setting ? setWhy + " " : ""}Lead the ${name(c)}, a low card from your longest suit, and let ${pt.name} try to win it.`
        : `Your team has made its bid, so extra tricks only add bags. Lead a low card: the ${name(c)}.`);
    }

    // ---- Following ----
    const led = suit(t.trick[0].card);
    const win = T.winningPlay(t, t.trick);
    const last = t.trick.length === 3;
    const trumped = suit(win.card) === SPADES && led !== SPADES;
    const beats = (c) => (suit(c) === suit(win.card) ? hi(c) > hi(win.card) : suit(c) === SPADES);
    const winnerSafe = last || (trumped ? !out.some((x) => suit(x) === SPADES && hi(x) > hi(win.card)) : isMaster(win.card, out));
    const partnerWinning = win.player === pi;
    const winners = L.filter(beats);

    if (partnerWinning && partnerNil) {
      if (winners.length) return play(lowest(winners), `${pt.name} bid nil and is winning this trick, so take it from them with the ${name(lowest(winners))}.`);
      return play(lowest(L), `${pt.name} bid nil and is winning, but you can't beat the ${name(win.card)}. Play low.`);
    }
    // Partner bid nil and plays after you: win the trick as high as you can, so
    // they can play under it.
    if (partnerNil && !t.trick.some((x) => x.player === pi) && winners.length) {
      const c = suit(L[0]) === led && !trumped ? highest(winners) : lowest(winners);
      return play(c, `${pt.name} bid nil and plays after you. Take the trick with the ${name(c)} so ${pt.name} can play under it.`);
    }
    if (partnerWinning && winnerSafe) {
      const pool = nonSpade(L).length ? nonSpade(L) : L;
      return play(lowest(pool), `${pt.name} is winning this trick with the ${name(win.card)}, so play your lowest card, the ${name(lowest(pool))}.`);
    }
    if (wantTricks && winners.length) {
      if (suit(L[0]) === led && !trumped) {
        const top = highest(winners);
        if (!last && isMaster(top, out)) return play(top, `${setting ? setWhy + " " : ""}Win the trick with the ${name(top)}: nobody left can beat it, unless they're out of ${suitName(led)}.`);
        const c = lowest(winners);
        if (setting) return play(c, `${setWhy} The ${name(c)} is the lowest card that beats the ${name(win.card)}.`);
        return play(c, `Your team needs ${Cards.plural(Math.max(need, 1), "more trick")}. The ${name(c)} is the lowest card that beats the ${name(win.card)}.`);
      }
      const c = lowest(winners);
      if (setting) return play(c, `${setWhy} ${suit(c) === SPADES ? "Trump" : "Win"} with the ${name(c)}, the lowest ${suit(c) === SPADES ? "spade" : "card"} that wins.`);
      return play(c, suit(c) === SPADES ? `You have no ${suitName(led)}, and your team needs tricks: trump with the ${name(c)}, the lowest spade that wins.`
        : `Beat the ${name(win.card)} with the ${name(c)}.`);
    }
    if (suit(L[0]) === led) {
      const losers = L.filter((c) => !beats(c));
      if (!wantTricks && losers.length) return play(highest(losers), `Your team has made its bid, so avoid extra tricks (bags): the ${name(highest(losers))} stays under the ${name(win.card)}.`);
      return play(lowest(L), `You can't beat the ${name(win.card)}, so keep your good cards: play the ${name(lowest(L))}.`);
    }
    // Can't follow, not trumping: throw away a low card from a short side suit.
    const side = nonSpade(L);
    if (side.length) {
      const len = (s) => me.hand.filter((x) => suit(x) === s).length;
      const c = side.slice().sort((a, b) => len(suit(a)) - len(suit(b)) || hi(a) - hi(b))[0];
      return play(c, `You have no ${suitName(led)}. Throw away the ${name(c)}, a low card you don't need.`);
    }
    const losers = L.filter((c) => !beats(c));
    if (losers.length) return play(highest(losers), `Only spades left: the ${name(highest(losers))} stays under the ${name(win.card)}.`);
    return play(lowest(L), "Only spades left: play your lowest.");
  }

  const api = { decide, estimate, unseen, voids, playedSet, MOON };
  if (isNode) module.exports = api;
  else root.TricksAI = api;
})(this);
