/* Is a move a good one? Shared by the coach.js of the board games: weigh compares a move with the
   best one by looking ahead, and verdict puts the answer into words. No screen code, so it runs in Node too. */
(function (root) {
  "use strict";
  /* o: { moves, at: the move, best: the one already suggested this turn (or null), to compare with only
       that, ms: time to look, from, to: the least and the most moves to look ahead,
       value(move, depth, low, stop): how good a move is, exactly if it's above low; throws something
       that isn't an Error once the time is stop (0: no limit) }
     Gives { best, gap: how much better the best is (0: nothing is), depth, own, top: their values } */
  function weigh(o) {
    const { at, value } = o, given = o.best !== null && o.best !== undefined, stop = Date.now() + o.ms;
    let list = !given ? o.moves.filter((k) => k !== at) : o.best === at ? [] : [o.best], out = null;
    try {
      for (let d = o.from; d <= Math.max(o.from, o.to); d++) {
        const until = d > o.from ? stop : 0, own = value(at, d, -Infinity, until);
        let top = own, best = at;
        for (const k of list) { const v = value(k, d, top, until); if (v > top) { top = v; best = k; } }
        out = { gap: top - own, best, depth: d, own, top };
        list = [...list.filter((k) => k === best), ...list.filter((k) => k !== best)];      // the best first: it's quicker
        if (Date.now() > stop) break;
      }
    } catch (e) { if (e instanceof Error) throw e; }        // out of time: keep the last full look
    // As good as the move already suggested: that one stays the computer's choice.
    if (given) out.best = o.best;
    return out;
  }

  /* o: { at, w: from weigh, good, fair: the most gap for each, about({ looked, best }): the lesson for the
       move, fault(): { id, short, idea, ask }, facts(id): what the move does, better(): about the best move }
     Gives { verdict: "best", "good", "fair" or "weak", gap, best, id, short, parts, against }, like a lesson. */
  function verdict(o) {
    const best = o.w.best, isBest = best === o.at;
    if (o.w.gap <= o.good) {
      const x = o.about({ looked: isBest ? null : best, best: isBest });
      if (!isBest) for (const p of x.parts) if (p.title === "The move you were looking at") p.title = "The computer's choice";
      return Object.assign(x, { gap: o.w.gap, verdict: isBest ? "best" : "good", best, short: `${isBest ? "Great choice! The computer would play it too." : "Good move."} ${x.short}` });
    }
    const wrong = o.fault(), fair = o.w.gap <= o.fair;
    return {
      gap: o.w.gap, id: wrong.id, verdict: fair ? "fair" : "weak", best, against: best,
      short: `${fair ? "Not bad, but there's a better move." : "Not a good move."} ${wrong.short}`,
      parts: [{ title: fair ? "What could be better" : "What's wrong with it", text: `${wrong.short} ${wrong.idea}` },
        { title: "What this move does", text: o.facts(wrong.id) },
        { title: "A better move", text: o.better() },
        { title: "Next time, ask yourself", text: wrong.ask }],
    };
  }

  /* After a game: the moves to show, out of those judged, the costliest first. big: they were
     real mistakes; if there were none, one or two that could have been a bit better.
     Of two that cost about the same, the one with a reason that can be explained comes first. */
  function worst(judged) {
    const cost = (x) => x.gap * (x.id === "ahead" ? 0.6 : 1), by = (v) => judged.filter((x) => x.verdict === v).sort((p, q) => cost(q) - cost(p));
    const weak = by("weak");
    return weak.length ? { big: true, list: weak.slice(0, 3) } : { big: false, list: by("fair").slice(0, 2) };
  }

  /* A judged move, made ready for "Where did I go wrong?". o: { small: [ids], over: when the gap is more
     than this, those small reasons aren't the whole story; next: what came of the move, or null }
     x.same: near the end, whether the move makes no difference to who wins: then it isn't where it went wrong. */
  function inHindsight(x, o) {
    x.parts = x.parts.filter((p) => p.title !== "What this move does");
    if (x.same && x.verdict === "weak") x.verdict = "fair";
    if (o.small.includes(x.id) && x.gap > o.over) x.parts[0].text += " But that isn't all: the computer also found trouble a few moves later.";
    if (o.next) x.parts.splice(1, 0, { title: "What happened next", text: o.next });
    return x;
  }

  // When nothing simple is wrong with a move.
  const later = (them) => ({ id: "ahead", short: "The trouble comes a few moves later.",
    idea: `Nothing looks wrong with it at first sight. But the computer tried ${them} answers, and your answers to those, and another move came out better.`, ask: "What is their best answer to this move?" });

  const api = { weigh, verdict, worst, inHindsight, later };
  if (typeof module !== "undefined") module.exports = api; else root.Judge = api;
})(this);
