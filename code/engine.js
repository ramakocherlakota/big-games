/* Crack the Code: the rules, what each player may see, and the computer player. No screen
   code, so it runs in Node too (tests, and the game server).

   A code is a row of shapes, each a number from 0. A table is
     { names, solo, gameNo, first, phase, turn, o: { spaces, shapes, repeats, tries },
       codes: [player 0's secret, player 1's], guesses: [player 0's, player 1's], winner, last }
   phase: "set" (choosing secret codes), "play" or "over". Each player guesses the OTHER one's
   code: guesses[i] are [{ g: code, c: [right place, right shape but wrong place] }] against
   codes[1 - i]. solo: only player 0 guesses, and there may be a limit (tries; 0: none).
   winner: a player, or null for a tie (or for a solo game lost).
   Whoever goes second gets a last guess if the first one cracks the code. */
(function (root) {
  "use strict";
  const LIMITS = { spaces: [3, 4, 5, 6], shapes: [4, 5, 6, 7, 8], tries: [0, 8, 10, 12] };

  // What someone chose, made safe.
  function options(x) {
    x = x || {};
    const one = (k, d) => (LIMITS[k].includes(Number(x[k])) ? Number(x[k]) : d);
    const spaces = one("spaces", 4), shapes = one("shapes", 6);
    // With more places than shapes, some shape has to come twice.
    return { spaces, shapes, repeats: x.repeats !== false || spaces > shapes, tries: x.tries === undefined ? 10 : one("tries", 10) };
  }
  const valid = (o, code) => Array.isArray(code) && code.length === o.spaces &&
    code.every((x) => Number.isInteger(x) && x >= 0 && x < o.shapes) && (o.repeats || new Set(code).size === code.length);

  // [in the right place, the right shape in the wrong place]
  function clue(secret, guess) {
    let right = 0, both = 0;
    const n = new Array(8).fill(0), m = new Array(8).fill(0);
    for (let i = 0; i < secret.length; i++) {
      if (secret[i] === guess[i]) right++;
      n[secret[i]]++;
      m[guess[i]]++;
    }
    for (let k = 0; k < 8; k++) both += Math.min(n[k], m[k]);
    return [right, both - right];
  }
  function randomCode(o, random) {
    const rnd = random || Math.random, bag = Array.from({ length: o.shapes }, (_, i) => i);
    return Array.from({ length: o.spaces }, () => (o.repeats ? Math.floor(rnd() * o.shapes) : bag.splice(Math.floor(rnd() * bag.length), 1)[0]));
  }

  /* ---------- The table ---------- */
  const newTable = (names, opts, solo) => ({ names, solo: !!solo, o: options(opts), gameNo: 0, first: null, phase: "new", events: [] });
  function startGame(t, random) {
    const rnd = random || Math.random;
    t.first = t.solo ? 0 : t.first === null ? Math.floor(rnd() * 2) : 1 - t.first;
    t.gameNo++;
    Object.assign(t, { phase: t.solo ? "play" : "set", turn: t.first, codes: [null, t.solo ? randomCode(t.o, rnd) : null], guesses: [[], []], winner: null, last: null });
  }
  const pending = (t) => (t.phase === "set" ? [0, 1].filter((i) => !t.codes[i]) : t.phase === "play" ? [t.turn] : []);
  const cracked = (t, i) => { const g = t.guesses[i]; return g.length > 0 && g[g.length - 1].c[0] === t.o.spaces; };

  function act(t, i, a) {
    if (!pending(t).includes(i)) throw new Error("It isn't your turn.");
    if (a.type !== (t.phase === "set" ? "set" : "guess")) throw new Error("That isn't a move.");
    if (!valid(t.o, a.code)) throw new Error("That code isn't allowed in this game.");
    const code = a.code.slice();
    if (t.phase === "set") {
      t.codes[i] = code;
      if (t.codes[0] && t.codes[1]) t.phase = "play";
      return;
    }
    t.guesses[i].push({ g: code, c: clue(t.codes[1 - i], code) });
    t.last = i;
    if (t.solo) {
      if (cracked(t, 0)) { t.phase = "over"; t.winner = 0; } else if (t.o.tries && t.guesses[0].length >= t.o.tries) t.phase = "over";
      return;
    }
    // Both have had the same number of guesses, so it can end.
    if (i !== t.first && (cracked(t, 0) || cracked(t, 1))) {
      t.phase = "over";
      t.winner = cracked(t, 0) && cracked(t, 1) ? null : cracked(t, 0) ? 0 : 1;
      return;
    }
    t.turn = 1 - i;
  }

  /* What one player may see, turned around so that they are player 0. The other player's
     secret stays hidden until the end; whether they've chosen one is in "set". */
  function view(t, seat) {
    const me = seat || 0, you = 1 - me, turned = (i) => (i === null || i === undefined ? null : i === me ? 0 : 1);
    return JSON.parse(JSON.stringify({
      gameNo: t.gameNo, solo: t.solo, o: t.o, phase: t.phase, names: [t.names[me], t.names[you]],
      turn: turned(t.turn), first: turned(t.first), last: turned(t.last), winner: turned(t.winner),
      set: [!!t.codes[me], !!t.codes[you]],
      codes: [t.codes[me], t.phase === "over" ? t.codes[you] : null],
      guesses: [t.guesses[me], t.guesses[you]],
    }));
  }

  /* ---------- Working it out: the computer player and Hint ---------- */
  // Every code that fits the clues. At most 8^6 to go through, dropping whole branches early.
  function fitting(o, guesses, most) {
    const out = [], code = new Array(o.spaces), used = new Array(8).fill(0);
    let count = 0;
    const right = new Array(guesses.length).fill(0);
    const go = (at) => {
      if (at === o.spaces) {
        for (const g of guesses) { const c = clue(code, g.g); if (c[0] !== g.c[0] || c[1] !== g.c[1]) return; }
        count++;
        if (out.length < most) out.push(code.slice());
        return;
      }
      for (let k = 0; k < o.shapes; k++) {
        if (!o.repeats && used[k]) continue;
        let ok = true;
        for (let j = 0; j < guesses.length; j++) {
          if (guesses[j].g[at] === k) right[j]++;
          if (right[j] > guesses[j].c[0] || right[j] + o.spaces - 1 - at < guesses[j].c[0]) ok = false;
        }
        if (ok) { code[at] = k; used[k]++; go(at + 1); used[k]--; }
        for (let j = 0; j < guesses.length; j++) if (guesses[j].g[at] === k) right[j]--;
      }
    };
    go(0);
    return { list: out, count };
  }
  const ALL = Infinity;

  /* The computer sees only its own guesses and clues.
     easy    forgets a lot of the clues; medium: forgets the odd one;
     hard    remembers them all, and picks a guess that will tell it the most. */
  function choose(o, guesses, level, random) {
    const rnd = random || Math.random;
    const keep = level === "hard" ? 1 : level === "medium" ? 0.75 : 0.35;
    const known = guesses.filter(() => rnd() < keep);
    const seen = new Set(guesses.map((x) => x.g.join()));
    if (!known.length) {
      if (level === "hard" && o.repeats && o.spaces > 3) {      // two pairs or so tell more than a plain guess
        const a = randomCode({ spaces: Math.min(o.shapes, Math.ceil(o.spaces / 2)), shapes: o.shapes, repeats: false }, rnd);
        return Array.from({ length: o.spaces }, (_, i) => a[Math.min(a.length - 1, i >> 1)]);
      }
      for (let k = 0; k < 50; k++) { const c = randomCode(o, rnd); if (!seen.has(c.join())) return c; }
      return randomCode(o, rnd);
    }
    const list = fitting(o, known, ALL).list.filter((c) => !seen.has(c.join()));
    if (!list.length) return randomCode(o, rnd);
    const any = () => list[Math.floor(rnd() * list.length)];
    return level === "hard" ? sharpest(list, any) : any();
  }
  // Of some that fit, the one whose answer should leave the fewest.
  function sharpest(list, any) {
    if (list.length < 3) return any();
    const tries = list.length <= 60 ? list : Array.from({ length: 60 }, any);
    const against = list.length <= 400 ? list : Array.from({ length: 400 }, any);
    let pick = null, top = Infinity;
    for (const g of tries) {
      const n = {};
      for (const s of against) { const c = clue(s, g), k = c[0] * 10 + c[1]; n[k] = (n[k] || 0) + 1; }
      const v = Object.values(n).reduce((x, y) => x + y * y, 0);
      if (v < top) { top = v; pick = g; }
    }
    return pick;
  }
  // For Hint: a guess that fits every clue so far, and how many codes do.
  function hint(o, guesses, random) {
    const rnd = random || Math.random, all = fitting(o, guesses, ALL).list;
    return { count: all.length, code: guesses.length ? sharpest(all, () => all[Math.floor(rnd() * all.length)]) : choose(o, [], "hard", rnd) };
  }
  // The first of your guesses whose clue a new one doesn't fit (so it can't be the code), or -1.
  const clash = (guesses, code) => guesses.findIndex((x) => { const c = clue(code, x.g); return c[0] !== x.c[0] || c[1] !== x.c[1]; });

  const api = { LIMITS, options, valid, clue, randomCode, newTable, startGame, pending, cracked, act, view, fitting, choose, hint, clash };
  if (typeof module !== "undefined") module.exports = api; else root.CodeGame = api;
})(this);
