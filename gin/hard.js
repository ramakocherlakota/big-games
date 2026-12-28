/* The Hard computer player for Gin Rummy: it looks ahead.

   For each thing it could do, it imagines many hands you might be holding, and plays the
   rest of the hand out quickly from there, for both sides. It does whatever comes out best
   on average. The imagined hands fit what everyone at the table has seen: they hold the
   cards you picked up (and cards that go with them), not the ones you threw away, and rarely
   ones that would have used a card you left lying. So it weighs the risk of throwing you a card
   you can use, and when to knock, without ever looking at your cards or the deck.
   (Refusing more firmly to give useful cards away was tried: the firmer, the worse it played.)

   ctx = { stockLeft, seen, oppPicked,       as for the other levels (engine.js)
           oppThrown: [cards],               what the other player threw away
           mineThrown: [cards],              what this player threw away
           worlds, random }                  how many hands to imagine; for tests */
(function (root) {
  "use strict";
  const G = root.Gin || require("./engine.js");
  const WORLDS = 600;
  const VAL = [], RANK = [], SUIT = [];
  for (let c = 0; c < 52; c++) { VAL.push(G.value(c)); RANK.push(G.rank(c)); SUIT.push(G.suit(c)); }

  /* ----- A quick way to find the best melds -----
     Fills `loose` with the cards left over and returns their total. */
  const has = new Uint8Array(52);
  const melds = [];
  let bestSaved, bestPick;
  function search(from, used, saved, pick) {
    if (saved > bestSaved) { bestSaved = saved; bestPick = pick; }
    for (let i = from; i < melds.length; i++) {
      const m = melds[i];
      if (m.lo & used.lo || m.hi & used.hi) continue;
      search(i + 1, { lo: used.lo | m.lo, hi: used.hi | m.hi }, saved + m.v, { m, next: pick });
    }
  }
  const NONE = { lo: 0, hi: 0 };
  function meldOf(cards) {
    const m = { lo: 0, hi: 0, v: 0, cards };
    for (const c of cards) { if (c < 26) m.lo |= 1 << c; else m.hi |= 1 << (c - 26); m.v += VAL[c]; }
    return m;
  }
  const inSuit = [0, 0, 0, 0];
  function split(hand) {
    let sum = 0;
    inSuit[0] = inSuit[1] = inSuit[2] = inSuit[3] = 0;
    for (let i = 0; i < hand.length; i++) { const c = hand[i]; sum += VAL[c]; inSuit[SUIT[c]] |= 1 << RANK[c]; }
    // Most often there's nothing to find: no three in a row, no three of a kind.
    const [p, q, r, s] = inSuit;
    if (!((p & q & (r | s)) | (r & s & (p | q)) | (p & p >> 1 & p >> 2) | (q & q >> 1 & q >> 2) | (r & r >> 1 & r >> 2) | (s & s >> 1 & s >> 2))) {
      return { value: sum, melds: [], loose: hand.slice() };
    }
    melds.length = 0;
    for (const c of hand) has[c] = 1;
    for (const c of hand) {
      const s = SUIT[c], r = RANK[c];
      // Runs starting here.
      if (r < 11 && has[c + 1] && has[c + 2]) {
        const run = [c, c + 1, c + 2];
        melds.push(meldOf(run.slice()));
        for (let k = 3; r + k < 13 && has[c + k]; k++) { run.push(c + k); melds.push(meldOf(run.slice())); }
      }
      // Sets, found once, at their first suit.
      let first = true;
      for (let q = 0; q < s; q++) if (has[q * 13 + r]) first = false;
      if (first) {
        const set = [];
        for (let q = s; q < 4; q++) if (has[q * 13 + r]) set.push(q * 13 + r);
        if (set.length === 3) melds.push(meldOf(set));
        else if (set.length === 4) {
          melds.push(meldOf(set));
          for (let q = 0; q < 4; q++) melds.push(meldOf(set.filter((_, i) => i !== q)));
        }
      }
    }
    for (const c of hand) has[c] = 0;
    bestSaved = 0; bestPick = null;
    if (melds.length) search(0, NONE, 0, null);
    const chosen = [];
    let lo = 0, hi = 0;
    for (let p = bestPick; p; p = p.next) { chosen.push(p.m.cards); lo |= p.m.lo; hi |= p.m.hi; }
    return { value: sum - bestSaved, melds: chosen, loose: melds.length ? hand.filter((c) => !(c < 26 ? lo & (1 << c) : hi & (1 << (c - 26)))) : hand.slice() };
  }

  // How much a loose card is worth keeping: its chances of becoming part of a meld.
  function promise(c, cards, gone) {
    let p = 0;
    const live = (x) => (gone[x] ? 0 : 1);
    for (const d of cards) {
      if (d === c) continue;
      if (RANK[c] === RANK[d]) {
        for (let s = 0; s < 4; s++) { const x = s * 13 + RANK[c]; if (x !== c && x !== d) p += live(x); }
      } else if (SUIT[c] === SUIT[d]) {
        const a = Math.min(c, d), b = Math.max(c, d);
        if (b - a === 1) p += (RANK[a] > 0 ? live(a - 1) : 0) + (RANK[b] < 12 ? live(b + 1) : 0);
        else if (b - a === 2) p += live(a + 1);
      }
    }
    return p;
  }

  // The quick player's discard from 11 cards.
  function quickDiscard(hand, gone, left, forbidden) {
    const b = split(hand);
    let pool = b.loose.filter((c) => c !== forbidden);
    if (!pool.length) {
      // Everything is in melds: throw whatever costs least.
      let pick = -1, low = 1e9;
      for (const c of hand) {
        if (c === forbidden) continue;
        const v = split(hand.filter((x) => x !== c)).value;
        if (v < low) { low = v; pick = c; }
      }
      return { card: pick, value: low };
    }
    const w = 1.6 * Math.max(0.25, Math.min(1, left / 31));
    let pick = pool[0], high = -1e9;
    for (const c of pool) {
      const v = VAL[c] - w * promise(c, b.loose, gone);
      if (v > high) { high = v; pick = c; }
    }
    // Low enough to knock by throwing the biggest one?
    let big = pool[0];
    for (const c of pool) if (VAL[c] > VAL[big]) big = c;
    if (b.value - VAL[big] <= 10) return { card: big, value: b.value - VAL[big] };
    return { card: pick, value: b.value - VAL[pick] };
  }
  function quickTake(hand, card) {
    // Could it make a meld with these at all?
    let kind = 0, near = 0;
    for (let i = 0; i < hand.length; i++) {
      const c = hand[i];
      if (RANK[c] === RANK[card]) kind++;
      else if (SUIT[c] === SUIT[card] && c - card <= 2 && card - c <= 2) near |= 1 << (c - card + 2);     // two below, one below, (itself), one above, two above
    }
    if (kind < 2 && (near & 3) !== 3 && (near & 10) !== 10 && (near & 24) !== 24) return false;
    const all = hand.concat(card);
    const b = split(all);
    if (!b.loose.includes(card)) {
      const now = split(hand).value;
      let big = 0;
      for (const c of b.loose) if (VAL[c] > big) big = VAL[c];
      return b.value - big < now;
    }
    return false;
  }

  // Points to the knocker (less than zero if undercut).
  function settle(knocker, other) {
    const k = split(knocker);
    if (k.value === 0) return 25 + split(other).value;
    const o = split(other);
    let v = o.value;
    const sets = k.melds.map((m) => m.slice());
    const rest = o.loose.slice();
    for (let again = true; again;) {
      again = false;
      for (let i = rest.length - 1; i >= 0; i--) {
        const c = rest[i];
        for (const m of sets) {
          const set = RANK[m[0]] === RANK[m[1]];
          const lo = Math.min(...m), hi = Math.max(...m);
          if (set ? m.length === 3 && RANK[c] === RANK[m[0]] : SUIT[c] === SUIT[lo] && (c === lo - 1 || c === hi + 1)) {
            m.push(c); rest.splice(i, 1); v -= VAL[c]; again = true;
            break;
          }
        }
      }
    }
    return v > k.value ? v - k.value : -(25 + k.value - v);
  }

  /* Play a hand out. me and you: 10 cards each, `turn` 0 is me. top: the card on the pile
     (-1 for none that may be taken). Returns the points to me. */
  function playOut(hands, deck, at, top, turn, seen) {
    const gone = Uint8Array.from(seen);
    while (deck.length - at > 2) {
      let hand = hands[turn], took = -1;
      if (top >= 0 && quickTake(hand, top)) took = top;
      else { took = -1; hand = hand.concat(deck[at++]); }
      if (took >= 0) hand = hand.concat(took);
      const d = quickDiscard(hand, gone, deck.length - at, took);
      hand = hand.filter((c) => c !== d.card);
      hands[turn] = hand;
      if (d.value <= 10) {
        const p = settle(hand, hands[1 - turn]);
        return turn === 0 ? p : -p;
      }
      gone[d.card] = 1;
      top = d.card;
      turn = 1 - turn;
    }
    return 0;
  }

  /* ----- Imagining the other player's cards ----- */
  function shuffle(a, random) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function picture(hand, ctx, pile) {
    const thrown = ctx.oppThrown || [], picked = ctx.oppPicked || [];
    const inPile = new Set(pile || ctx.seen || []);
    // Taken and not in the pile since: still in the other hand.
    const held = [...new Set(picked)].filter((c) => !hand.includes(c) && thrown.lastIndexOf(c) < 0);
    const known = new Set([...hand, ...inPile, ...held]);
    const unknown = [];
    for (let c = 0; c < 52; c++) if (!known.has(c)) unknown.push(c);
    const left = (ctx.mineThrown || []).filter((c) => !picked.includes(c));      // left lying
    return { held, unknown, left, turns: thrown.length };
  }
  function imagine(pic, random) {
    let bestHand = null, bestScore = 1e9;
    // The longer the hand has gone on, the better the other hand has become.
    const tries = 2 + Math.min(6, pic.turns);
    for (let k = 0; k < tries; k++) {
      const pool = shuffle(pic.unknown.slice(), random);
      const cards = pic.held.slice();
      // Someone takes a card because it goes with others: give it company.
      for (const c of pic.held) {
        if (!split(cards).loose.includes(c)) continue;
        const ways = [];
        const ok = (x) => cards.includes(x) || pool.includes(x);
        const mates = [0, 1, 2, 3].map((s) => s * 13 + RANK[c]).filter((x) => x !== c && ok(x));
        for (let i = 0; i < mates.length; i++) for (let j = i + 1; j < mates.length; j++) ways.push([mates[i], mates[j]]);
        for (let a = -2; a <= 0; a++) {
          if (RANK[c] + a < 0 || RANK[c] + a + 2 > 12) continue;
          const w = [c + a, c + a + 1, c + a + 2].filter((x) => x !== c);
          if (w.every(ok)) ways.push(w);
        }
        if (!ways.length) continue;
        for (const x of ways[Math.floor(random() * ways.length)]) {
          if (cards.includes(x) || cards.length >= 10) continue;
          cards.push(x);
          pool.splice(pool.indexOf(x), 1);
        }
      }
      while (cards.length < 10 && pool.length) cards.push(pool.pop());
      let score = split(cards).value;
      for (const c of pic.left) if (!split(cards.concat(c)).loose.includes(c)) score += 15;   // it would have been taken
      if (score < bestScore) { bestScore = score; bestHand = { cards, deck: pool }; }
    }
    return bestHand;
  }
  function worldsFor(hand, ctx, pile) {
    const random = ctx.random || Math.random;
    const pic = picture(hand, ctx, pile);
    const out = [];
    for (let i = 0; i < (ctx.worlds || WORLDS); i++) out.push(imagine(pic, random));
    // Some unknown cards are left over if the counts don't quite add up: never deal more than there are.
    for (const w of out) w.deck = w.deck.slice(0, ctx.stockLeft);
    return out;
  }
  function goneFrom(ctx) {
    const g = new Uint8Array(52);
    for (const c of ctx.seen || []) g[c] = 1;
    return g;
  }

  /* ----- The two decisions ----- */
  function chooseDiscard(hand, ctx, forbidden) {
    const gone = goneFrom(ctx);
    const options = hand.filter((c) => c !== forbidden).map((c) => {
      const rest = hand.filter((x) => x !== c), b = split(rest);
      return { card: c, rest, value: b.value, look: b.value - 1.2 * b.loose.reduce((n, x) => n + promise(x, b.loose, gone), 0) / 2 };
    });
    const gin = options.find((o) => o.value === 0);
    if (gin) return { discard: gin.card, knock: true, gin: true, deadwood: 0 };
    options.sort((a, b) => a.look - b.look);
    let plans = options.slice(0, 7).map((o) => ({ o, knock: false, sum: 0 }));
    const low = options.filter((o) => o.value <= 10).sort((a, b) => a.value - b.value)[0];
    if (low) plans.push({ o: low, knock: true, sum: 0 });
    const worlds = worldsFor(hand, ctx);
    const cut = [Math.floor(worlds.length / 5), Math.floor(worlds.length / 2)];
    for (let i = 0; i < worlds.length; i++) {
      const w = worlds[i];
      // Drop the plans that are clearly behind, and think longer about the rest.
      if (cut.includes(i)) plans = plans.sort((a, b) => b.sum - a.sum).slice(0, i === cut[0] ? 4 : 2);
      for (const p of plans) {
        if (p.knock) { p.sum += settle(p.o.rest, w.cards); continue; }
        gone[p.o.card] = 1;
        p.sum += playOut([p.o.rest, w.cards], w.deck, 0, p.o.card, 1, gone);
        gone[p.o.card] = 0;
      }
    }
    const pick = plans.reduce((a, b) => (b.sum > a.sum ? b : a));
    return { discard: pick.o.card, knock: pick.knock, gin: false, deadwood: pick.o.value };
  }

  function shouldTake(hand, card, ctx) {
    const b = split(hand.concat(card));
    const now = split(hand).value;
    // Taking a card that joins nothing only tells the other player something.
    if (b.loose.includes(card) && b.value - Math.max(...b.loose.filter((c) => c !== card).map((c) => VAL[c]), 0) > 10) return false;
    if (b.value - (b.loose.length ? Math.max(...b.loose.map((c) => VAL[c])) : 0) === 0) return true;
    const gone = goneFrom(ctx);
    let take = 0, draw = 0;
    const after = quickDiscard(hand.concat(card), gone, ctx.stockLeft, card);
    const rest = hand.concat(card).filter((c) => c !== after.card);
    for (const w of worldsFor(hand, ctx)) {
      if (after.value <= 10) take += settle(rest, w.cards);
      else {
        gone[after.card] = 1;
        take += playOut([rest, w.cards], w.deck, 0, after.card, 1, gone);
        gone[after.card] = 0;
      }
      draw += playOut([hand, w.cards], w.deck, 0, -1, 0, gone);
    }
    return take > draw && (after.value < now || after.value <= 10);
  }

  const api = { chooseDiscard, shouldTake, split };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GinHard = api;
})(this);
