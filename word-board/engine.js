/* Word Board: the rules of a crossword-tile game (15 x 15 board, 100 letters, seven
   on your rack), the word list, scoring, and the computer player. No DOM; also runs
   under Node.

   A square is a number 0-224: row * 15 + column. A letter is "a"-"z", or "?" for a
   blank still on a rack. A tile on the board is { l: letter, blank: true if a blank
   stands for it }. A play is a list of { at: square, l, blank }.

   A game is plain data, so it can be saved as it is. */
(function (root) {
  "use strict";

  const N = 15;
  const CENTER = 112;
  const RACK = 7;
  const BINGO = 50;
  const VALUES = { a: 1, b: 3, c: 3, d: 2, e: 1, f: 4, g: 2, h: 4, i: 1, j: 8, k: 5, l: 1, m: 3, n: 1, o: 1,
    p: 3, q: 10, r: 1, s: 1, t: 1, u: 1, v: 4, w: 4, x: 8, y: 4, z: 10, "?": 0 };
  const COUNTS = { a: 9, b: 2, c: 2, d: 4, e: 12, f: 2, g: 3, h: 2, i: 9, j: 1, k: 1, l: 4, m: 2, n: 6, o: 8,
    p: 2, q: 1, r: 6, s: 4, t: 6, u: 4, v: 2, w: 2, x: 1, y: 2, z: 1, "?": 2 };
  // T = triple word, D = double word, t = triple letter, d = double letter.
  const BONUS = [
    "T..d...T...d..T", ".D...t...t...D.", "..D...d.d...D..", "d..D...d...D..d", "....D.....D....",
    ".t...t...t...t.", "..d...d.d...d..", "T..d...D...d..T", "..d...d.d...d..", ".t...t...t...t.",
    "....D.....D....", "d..D...d...D..d", "..D...d.d...D..", ".D...t...t...D.", "T..d...T...d..T",
  ].join("");
  const ALL_VALUE = Object.keys(COUNTS).reduce((s, l) => s + COUNTS[l] * VALUES[l], 0);
  const SCORELESS_LIMIT = 6;      // this many turns in a row without points ends the game

  const row = (at) => Math.floor(at / N);
  const col = (at) => at % N;
  const value = (t) => (t.blank ? 0 : VALUES[t.l]);

  /* ---------- The word list ----------
     A trie in flat arrays: each node has a letter, its first child and its next
     sibling. flag: 0 not a word, else 1 everyday, 2 familiar, 3 never played by the
     computer, 4 rarer. Built once from the sorted list in words.js. */
  function buildDictionary(text) {
    const size = text.length + 1;
    let ch = new Uint8Array(size), child = new Uint32Array(size), sib = new Uint32Array(size), flag = new Uint8Array(size);
    let used = 1;
    const path = new Uint32Array(20);
    let prev = [], word = [];
    for (let i = 0; i <= text.length; i++) {
      const c = i < text.length ? text.charCodeAt(i) : 32;
      if (c >= 97) { word.push(c); continue; }
      let mark = 4;
      if (c !== 32) { mark = c - 48; i++; }
      let k = 0;
      while (k < prev.length && k < word.length && prev[k] === word[k]) k++;
      for (; k < word.length; k++) {
        const n = used++;
        ch[n] = word[k] - 97;
        if (k < prev.length && path[k + 1]) sib[path[k + 1]] = n;
        else child[path[k]] = n;
        path[k + 1] = n;
        prev = prev.slice(0, k);       // deeper old nodes no longer belong to this path
      }
      flag[path[word.length]] = mark;
      prev = word;
      word = [];
    }
    ch = ch.slice(0, used); child = child.slice(0, used); sib = sib.slice(0, used); flag = flag.slice(0, used);
    const step = (n, letter) => {
      let k = child[n];
      while (k && ch[k] !== letter) k = sib[k];
      return k;
    };
    function mark(w) {
      let n = 0;
      for (let i = 0; i < w.length; i++) {
        n = step(n, w.charCodeAt(i) - 97);
        if (!n) return 0;
      }
      return flag[n];
    }
    return { ch, child, sib, flag, step, mark, has: (w) => mark(w) > 0 };
  }

  /* ---------- Reading the board ---------- */
  // The run of tiles through a square, across or down: { word, cells, start, across }.
  function runThrough(board, at, across) {
    const d = across ? 1 : N;
    const line = across ? row : col;
    const inLine = (k) => k >= 0 && k < N * N && line(k) === line(at);
    let s = at;
    while (inLine(s - d) && board[s - d]) s -= d;
    const cells = [];
    for (let k = s; inLine(k) && board[k]; k += d) cells.push(k);
    return { word: cells.map((k) => board[k].l).join(""), cells, start: s, across };
  }

  /* Which way a word starting on an empty square most likely goes: true for across.
     It looks at the board only (never at which words the letters could make). For
     each direction: is there room, and how soon would the word join another? Adding to
     a word in line counts most, touching one alongside less. prefer settles a tie. */
  function guessDirection(board, at, prefer) {
    const empty = isEmpty(board);
    const rate = (across) => {
      const d = across ? 1 : N, x = across ? N : 1;
      const along = across ? col : row, over = across ? row : col;
      const beside = (k) => (over(k) > 0 && board[k - x]) || (over(k) < N - 1 && board[k + x]);
      const behind = along(at) > 0 && board[at - d];
      let room = 0, length = behind ? 1 : 0, best = 0;
      if (behind) best = 100;
      for (let k = at, i = along(at); i < N; i++, k += d) {
        length++;
        if (board[k]) {
          // Running into a word means making one that contains all of it: a single
          // letter is easy to use, a long word hardly ever.
          let run = 1;
          while (i + run < N && board[k + run * d]) run++;
          if (room <= RACK) best = Math.max(best, 100 - 10 * (room - 1) - 30 * (run - 1));
          i += run - 1; k += (run - 1) * d; length += run - 1;
          continue;
        }
        room++;
        if (room > RACK) continue;
        if (beside(k)) best = Math.max(best, 60 - 8 * (room - 1));
        if (empty && k === CENTER) best = 100;       // the first word has to cover the star
      }
      if (length < 2) return -1000;                  // no word fits
      // Room for only one letter: likely only if the other way makes no sense.
      return best - (room === 1 ? 45 : 0) + Math.min(room, RACK) / 2;
    };
    const a = rate(true), b = rate(false);
    return a === b ? prefer : a > b;
  }

  // Every word on the board, across then down, from the top.
  function wordsOnBoard(board) {
    const out = [];
    for (const across of [true, false]) {
      for (let at = 0; at < N * N; at++) {
        if (!board[at]) continue;
        const r = runThrough(board, at, across);
        if (r.start === at && r.cells.length > 1) out.push(r);
      }
    }
    return out.sort((a, b) => a.start - b.start || (a.across ? -1 : 1));
  }

  const isEmpty = (board) => !board.some(Boolean);

  function scoreRun(board, run, fresh) {
    let sum = 0, times = 1;
    for (const at of run.cells) {
      const v = value(board[at]);
      const b = fresh.has(at) ? BONUS[at] : ".";
      sum += v * (b === "t" ? 3 : b === "d" ? 2 : 1);
      if (b === "T") times *= 3;
      if (b === "D") times *= 2;
    }
    return sum * times;
  }

  /* Look at a play without making it:
     { ok, why, words: [runs, the main word first], bad: [words not in the list], score, bingo } */
  function check(board, tiles, dict) {
    const no = (why) => ({ ok: false, why, words: [], bad: [], score: 0, bingo: false });
    if (!tiles.length) return no("Put some letters on the board first.");
    const cells = tiles.map((t) => t.at).sort((a, b) => a - b);
    if (cells.some((at, i) => board[at] || at === cells[i - 1])) return no("That square is taken.");
    const sameRow = cells.every((at) => row(at) === row(cells[0]));
    const sameCol = cells.every((at) => col(at) === col(cells[0]));
    if (!sameRow && !sameCol) return no("Your letters must all be in one line.");
    const b = board.slice();
    for (const t of tiles) b[t.at] = { l: t.l, blank: !!t.blank };
    const fresh = new Set(cells);

    let across = sameRow;
    if (cells.length === 1) {
      // One letter can make a word both ways: call the longer one the main word.
      across = runThrough(b, cells[0], true).cells.length >= runThrough(b, cells[0], false).cells.length;
    }
    const main = runThrough(b, cells[0], across);
    const words = [];
    if (main.cells.length > 1) words.push(main);
    for (const at of cells) {
      const r = runThrough(b, at, !across);
      if (r.cells.length > 1) words.push(r);
    }
    const bingo = tiles.length === RACK;
    const score = words.reduce((s, r) => s + scoreRun(b, r, fresh), 0) + (bingo ? BINGO : 0);
    const bad = words.map((r) => r.word).filter((w) => !dict.has(w));
    const out = { ok: false, why: "", words, bad, score, bingo };
    if (!cells.every((at) => main.cells.includes(at))) out.why = "There is a gap between your letters.";
    else if (isEmpty(board) && !fresh.has(CENTER)) out.why = "The first word must cover the star in the middle.";
    else if (isEmpty(board) && tiles.length < 2) out.why = "The first word needs at least 2 letters.";
    else if (!isEmpty(board) && words.reduce((n, r) => n + r.cells.filter((at) => !fresh.has(at)).length, 0) === 0) out.why = "Your word must touch a word already on the board.";
    else if (bad.length) out.why = "words";
    else out.ok = true;
    return out;
  }

  /* ---------- Every possible play ----------
     allowed(flag): which words may be used. Calls found(tiles, score) for each play. */
  function eachPlay(board, rack, dict, allowed, found) {
    const { ch, child, sib, flag, step } = dict;
    const have = new Int8Array(27);
    for (const l of rack) have[l === "?" ? 26 : l.charCodeAt(0) - 97]++;
    const total = rack.length;
    const empty = isEmpty(board);
    const ALL = (1 << 26) - 1;

    for (const across of [true, false]) {
      const d = across ? 1 : N, x = across ? N : 1;     // along the line, and across it
      for (let ln = 0; ln < N; ln++) {
        const base = across ? ln * N : ln;
        // For each square of the line: the letter there, or which letters fit the
        // crossing word, what that word already scores, and whether it touches anything.
        const letter = new Int8Array(N).fill(-1), tile = new Int8Array(N);
        const fits = new Int32Array(N).fill(ALL), crossSum = new Int16Array(N).fill(-1);
        const anchor = new Uint8Array(N);
        let anchors = 0;
        for (let i = 0; i < N; i++) {
          const at = base + i * d;
          if (board[at]) { letter[i] = board[at].l.charCodeAt(0) - 97; tile[i] = value(board[at]); continue; }
          if (empty) { if (at === CENTER) { anchor[i] = 1; anchors++; } continue; }
          const up = ln > 0 && board[at - x], down = ln < N - 1 && board[at + x];
          if (up || down) {
            const before = [], after = [];
            for (let k = ln - 1; k >= 0 && board[at - (ln - k) * x]; k--) before.unshift(board[at - (ln - k) * x]);
            for (let k = ln + 1; k < N && board[at + (k - ln) * x]; k++) after.push(board[at + (k - ln) * x]);
            let n = 0;
            for (const t of before) if (n >= 0) n = step(n, t.l.charCodeAt(0) - 97) || -1;
            let mask = 0;
            if (n >= 0) {
              for (let k = child[n]; k; k = sib[k]) {
                let m = k;
                for (const t of after) { m = step(m, t.l.charCodeAt(0) - 97); if (!m) break; }
                if (m && flag[m] && allowed(flag[m])) mask |= 1 << ch[k];
              }
            }
            fits[i] = mask;
            crossSum[i] = before.concat(after).reduce((s, t) => s + value(t), 0);
          }
          if (up || down || (i > 0 && board[at - d]) || (i < N - 1 && board[at + d])) { anchor[i] = 1; anchors++; }
        }
        if (!anchors) continue;

        const put = [];
        let sum = 0, times = 1, crosses = 0;
        const walk = (i, node, touched) => {
          if (i < N && letter[i] >= 0) {
            const m = step(node, letter[i]);
            if (!m) return;
            sum += tile[i];
            walk(i + 1, m, touched);
            sum -= tile[i];
            return;
          }
          if (put.length && touched && flag[node] && allowed(flag[node])) {
            found(put.slice(), sum * times + crosses + (put.length === RACK ? BINGO : 0));
          }
          if (i >= N || put.length === total) return;
          const at = base + i * d, bonus = BONUS[at];
          const lm = bonus === "t" ? 3 : bonus === "d" ? 2 : 1, wm = bonus === "T" ? 3 : bonus === "D" ? 2 : 1;
          for (let k = child[node]; k; k = sib[k]) {
            const c = ch[k];
            if (!(fits[i] & (1 << c))) continue;
            const l = String.fromCharCode(97 + c);
            for (const blank of [false, true]) {
              const slot = blank ? 26 : c;
              if (!have[slot]) continue;
              const v = blank ? 0 : VALUES[l] * lm;
              const cross = crossSum[i] >= 0 ? (crossSum[i] + v) * wm : 0;
              have[slot]--; put.push({ at, l, blank }); sum += v; times *= wm; crosses += cross;
              walk(i + 1, k, touched || !!anchor[i]);
              have[slot]++; put.pop(); sum -= v; times /= wm; crosses -= cross;
            }
          }
        };
        for (let s = 0; s < N; s++) {
          if (s > 0 && letter[s - 1] >= 0) continue;      // words start after a gap
          // Skip starts too far from anything to connect with.
          let need = 0, reach = false;
          for (let i = s; i < N && need <= total; i++) {
            if (letter[i] >= 0) continue;
            need++;
            if (anchor[i]) { reach = need <= total; break; }
          }
          if (reach) walk(s, 0, false);
        }
      }
    }
  }

  const LEVELS = {
    easy: (f) => f === 1,
    medium: (f) => f === 1 || f === 2,
    hard: (f) => f !== 3,
  };

  // The best few plays, highest score first.
  function plays(board, rack, dict, level) {
    const all = [];
    eachPlay(board, rack, dict, LEVELS[level], (tiles, score) => all.push({ tiles, score }));
    return all.sort((a, b) => b.score - a.score || a.tiles.length - b.tiles.length);
  }

  /* ---------- Judgment: more than the score ----------
     In points, roughly: what the letters kept are worth for later turns, and what
     a play opens up for the next player. */
  const TUNE = { keep: 1, danger: 0.5 };     // the tests turn these off to compare
  const KEEP = { "?": 24, s: 8, e: 2, x: 3, z: 3, r: 1, n: 0.5, t: 0.5, a: 0.5, l: 0, h: 0, c: 0, d: 0, m: 0, p: 0,
    i: -1, y: -1, k: -2, b: -2, j: -2, o: -1.5, f: -2, g: -2.5, u: -3, w: -3.5, v: -5, q: -8 };
  function keepValue(letters) {
    let v = 0, vowels = 0, plain = 0;
    const seen = {};
    for (const l of letters) {
      v += KEEP[l];
      if (l !== "?") { plain++; if ("aeiou".includes(l)) vowels++; }
      seen[l] = (seen[l] || 0) + 1;
      if (seen[l] > 1 && l !== "?") v -= l === "s" ? 4 : 2.5;      // doubles are awkward
    }
    if (seen.q && seen.u) v += 8;
    // All vowels or all consonants is awkward too, the more so the more there are.
    return v - Math.max(0, Math.abs(plain - 2 * vowels) - 1) * 1.5;
  }

  /* How inviting the empty word squares are to the next player: for each, the fewest
     letters that would cover it and connect to a word. Fewer letters, more danger. */
  const WORD_SQUARES = [...BONUS].map((b, at) => at).filter((at) => BONUS[at] === "T" || BONUS[at] === "D");
  const EASE = [0, 1, 1, 0.9, 0.7, 0.4, 0.15, 0.05];
  function danger(board) {
    let sum = 0;
    for (const at of WORD_SQUARES) {
      if (board[at]) continue;
      let best = 0;
      for (const d of [1, N]) {
        const x = d === 1 ? N : 1;
        const same = d === 1 ? row : col, side = d === 1 ? col : row, over = d === 1 ? row : col;
        const near = (k) => (over(k) > 0 && board[k - x]) || (over(k) < N - 1 && board[k + x]);
        if (near(at)) best = 1;
        for (const dir of [-1, 1]) {
          let letters = 1;
          for (let k = at; ;) {
            if (dir < 0 ? side(k) === 0 : side(k) === N - 1) break;
            k += dir * d;
            if (same(k) !== same(at)) break;
            if (board[k]) { best = Math.max(best, EASE[letters]); break; }
            if (++letters > RACK) break;
            if (near(k)) { best = Math.max(best, EASE[letters]); break; }
          }
        }
      }
      sum += best * (BONUS[at] === "T" ? 9 : 2.5);
    }
    return sum;
  }

  // Plays with a value: the score, plus what's kept, minus what's newly opened up.
  function judge(game, i, list) {
    const { board, bag } = game, rack = game.players[i].rack;
    const before = danger(board);
    // Once nothing is left to draw, everyone can work out what the others hold: whatever
    // isn't on the board or on your own rack.
    const others = ALL_VALUE - board.reduce((s, t) => s + (t ? value(t) : 0), 0) - rack.reduce((s, l) => s + VALUES[l], 0);
    const kept = new Map();
    const b = board.slice();
    for (const p of list) {
      const left = takeFrom(rack, p.tiles.map((t) => (t.blank ? "?" : t.l)));
      const id = left.slice().sort().join("");
      if (!kept.has(id)) {
        kept.set(id, bag.length ? keepValue(left) * TUNE.keep
          : left.length ? -left.reduce((s, l) => s + VALUES[l], 0) : others);
      }
      for (const t of p.tiles) b[t.at] = t;
      p.worth = p.score + kept.get(id) - (danger(b) - before) * TUNE.danger;
      for (const t of p.tiles) b[t.at] = null;
    }
    return list.sort((x, y) => y.worth - x.worth || y.score - x.score);
  }

  // The best letters to keep when swapping: { letters to give back, worth }.
  function bestSwap(rack) {
    let best = null;
    for (let m = 1; m < 1 << rack.length; m++) {
      const letters = rack.filter((l, k) => m & (1 << k));
      const worth = keepValue(rack.filter((l, k) => !(m & (1 << k)))) * TUNE.keep;
      if (!best || worth > best.worth) best = { letters, worth };
    }
    return best;
  }

  /* The plays, wisest first, and the letters to swap if that's wiser than any of them
     (else null). Used by the computer players and the Hint. */
  function advise(game, i, dict, level) {
    const rack = game.players[i].rack;
    const list = judge(game, i, plays(game.board, rack, dict, level));
    const s = game.bag.length >= RACK ? bestSwap(rack) : null;
    return { list, swap: s && (!list.length || s.worth > list[0].worth) ? s.letters : null };
  }

  /* The computer's move, from its own rack and the board only. Easy picks a
     middling play by score alone. Medium and Hard judge the letters they keep and
     the bonus squares they open: Medium makes one of its better plays, Hard its best. */
  function decide(game, i, dict, level, random) {
    const rnd = random || Math.random;
    const rack = game.players[i].rack;
    if (level === "easy") {
      const list = plays(game.board, rack, dict, level);
      if (!list.length) return game.bag.length >= RACK ? { type: "swap", letters: rack.slice() } : { type: "pass" };
      const best = list[0].score;
      const modest = list.filter((p) => p.score <= Math.max(8, best * 0.6));
      const pool = modest.length ? modest.slice(0, 12) : list.slice(-3);
      return { type: "play", tiles: pool[Math.floor(rnd() * pool.length)].tiles };
    }
    const { list, swap } = advise(game, i, dict, level);
    if (swap) return { type: "swap", letters: swap };
    if (!list.length) return { type: "pass" };
    const k = level === "medium" ? Math.floor(rnd() * Math.min(6, list.length)) : 0;
    return { type: "play", tiles: list[k].tiles };
  }

  /* ---------- The game ---------- */
  function shuffled(random) {
    const bag = [];
    for (const l of Object.keys(COUNTS)) for (let k = 0; k < COUNTS[l]; k++) bag.push(l);
    return mix(bag, random);
  }
  function mix(a, random) {
    const rnd = random || Math.random;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // players: [{ name, kind: "human" | "computer" }], two to four.
  function newGame(players, opts) {
    const o = opts || {};
    const g = {
      board: new Array(N * N).fill(null), bag: shuffled(o.random), turn: o.first || 0, scoreless: 0, over: false,
      players: players.map((p) => ({ name: p.name, kind: p.kind, score: 0, rack: [], left: 0 })),
      log: [],         // { player, type, word, words, score, cells, across, bingo, count }
    };
    for (const p of g.players) p.rack = g.bag.splice(-RACK);
    return g;
  }

  function takeFrom(rack, letters) {
    const left = rack.slice();
    for (const l of letters) {
      const k = left.indexOf(l);
      if (k < 0) throw new Error("You don't have that letter.");
      left.splice(k, 1);
    }
    return left;
  }

  /* Make the current player's move: { type: "play", tiles, anyway }, { type: "swap",
     letters } or { type: "pass" }. anyway: true plays words that aren't in the list. */
  function act(g, move, dict, random) {
    if (g.over) throw new Error("The game is over.");
    const p = g.players[g.turn];
    const entry = { player: g.turn, type: move.type, score: 0 };
    if (move.type === "play") {
      const c = check(g.board, move.tiles, dict);
      if (!c.ok && !(c.why === "words" && move.anyway)) throw new Error(c.why === "words" ? "Not in the word list." : c.why);
      const left = takeFrom(p.rack, move.tiles.map((t) => (t.blank ? "?" : t.l)));
      for (const t of move.tiles) g.board[t.at] = { l: t.l, blank: !!t.blank };
      p.rack = left;
      while (p.rack.length < RACK && g.bag.length) p.rack.push(g.bag.pop());
      p.score += c.score;
      Object.assign(entry, { score: c.score, word: c.words[0].word, words: c.words.map((r) => r.word),
        cells: c.words[0].cells, across: c.words[0].across, fresh: move.tiles.map((t) => t.at), bingo: c.bingo });
      if (c.bad.length) entry.unlisted = c.bad;
    } else if (move.type === "swap") {
      if (g.bag.length < RACK) throw new Error("You can swap only while at least 7 letters are left to draw.");
      if (!move.letters.length) throw new Error("Choose the letters to swap.");
      const left = takeFrom(p.rack, move.letters);
      const drawn = g.bag.splice(-move.letters.length);
      g.bag.push(...move.letters);
      mix(g.bag, random);
      p.rack = left.concat(drawn);
      entry.count = move.letters.length;
    } else if (move.type !== "pass") throw new Error("That isn't a move.");
    g.scoreless = entry.score > 0 ? 0 : g.scoreless + 1;
    g.log.push(entry);
    if (!p.rack.length || g.scoreless >= SCORELESS_LIMIT) finish(g);
    else g.turn = (g.turn + 1) % g.players.length;
    return entry;
  }

  // Letters left over count against you; someone who used them all gets the others'.
  function finish(g) {
    g.over = true;
    const out = g.players.find((p) => !p.rack.length);
    for (const p of g.players) {
      p.left = p.rack.reduce((s, l) => s + VALUES[l], 0);
      p.score -= p.left;
    }
    if (out) out.score += g.players.reduce((s, p) => s + p.left, 0);
  }

  function winners(g) {
    const top = Math.max(...g.players.map((p) => p.score));
    return g.players.map((p, i) => i).filter((i) => g.players[i].score === top);
  }

  const api = { N, CENTER, RACK, VALUES, COUNTS, BONUS, LEVELS, row, col, value, buildDictionary, guessDirection, runThrough, wordsOnBoard,
    isEmpty, check, plays, advise, decide, keepValue, danger, TUNE, newGame, act, winners, mix };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WordBoard = api;
})(this);
