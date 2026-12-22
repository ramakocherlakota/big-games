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

  /* The computer's move, from its own rack and the board only. Easy picks a
     middling play; Medium one of its better ones; Hard the highest score. */
  function decide(game, i, dict, level, random) {
    const rnd = random || Math.random;
    const rack = game.players[i].rack;
    const list = plays(game.board, rack, dict, level);
    if (!list.length) {
      return game.bag.length >= RACK ? { type: "swap", letters: rack.slice() } : { type: "pass" };
    }
    let k = 0;
    if (level === "easy") {
      const best = list[0].score;
      const modest = list.filter((p) => p.score <= Math.max(8, best * 0.6));
      const pool = modest.length ? modest.slice(0, 12) : list.slice(-3);
      return { type: "play", tiles: pool[Math.floor(rnd() * pool.length)].tiles };
    }
    if (level === "medium") k = Math.floor(rnd() * Math.min(6, list.length));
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

  const api = { N, CENTER, RACK, VALUES, COUNTS, BONUS, LEVELS, row, col, value, buildDictionary, runThrough, wordsOnBoard,
    isEmpty, check, plays, decide, newGame, act, winners, mix };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WordBoard = api;
})(this);
