/* The offline Hearts or Spades table: the whole game runs on this device, against
   three computer players, and is saved in this browser. Like the poker table, the
   screen never sees the real game: after every move it gets a frame, { view, events },
   where the view is only what your seat may see (view.js). After you act, the
   computer players play up to your next turn, one frame per move. The table with
   friends (shared/table-remote.js, on the server) sends the same frames.

   const table = TricksLocal.create({ game, load, save, opponents, onFrames });
   table.hasGame(), table.newGame({ target, blindNil }), table.nextHand(), table.act(action), table.current()
   Works in the browser (window.TricksLocal) and in Node (require). */
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const T = isNode ? require("./engine.js") : root.Tricks;
  const AI = isNode ? require("./ai.js") : root.TricksAI;
  const V = isNode ? require("./view.js") : root.TricksView;

  const SEAT = 0;

  function create(opts) {
    const load = opts.load || (() => null);
    const save = opts.save || (() => {});
    const onFrames = opts.onFrames || (() => {});
    const random = opts.random;
    let st = load("table", null);           // { t: the real game }
    if (st && st.t && st.t.game !== opts.game) st = null;

    const persist = () => save("table", st);
    const frame = () => ({ view: V.view(st.t, SEAT), events: V.events(st.t.events.splice(0)) });

    function others(frames) {
      const t = st.t;
      for (let guard = 0; guard < 200; guard++) {
        const who = T.pendingComputers(t, (i) => i === SEAT);
        if (!who.length) break;
        T.act(t, who[0], AI.decide(t, who[0], random));
        frames.push(frame());
      }
    }
    function send(frames) { persist(); onFrames(frames); return frames; }

    return {
      seat: SEAT,
      hasGame: () => !!(st && st.t && st.t.players),
      current: () => (st && st.t ? V.view(st.t, SEAT) : null),
      newGame(o) {
        st = { t: T.newTable([{ name: "You" }].concat(opts.opponents.slice(0, 3)), { game: opts.game, target: o && o.target, blindNil: !(o && o.blindNil === false) }) };
        return this.nextHand();
      },
      // o: what a new game is played to, when the last one is finished.
      nextHand(o) {
        if (!T.isOver(st.t) && st.t.phase !== "waiting") return send([]);
        if (o && st.t.phase === "over") {
          st.t.target = Number(o.target) || st.t.target;
          st.t.blindNil = o.blindNil !== false;
        }
        T.startHand(st.t, random);
        const frames = [frame()];
        others(frames);
        return send(frames);
      },
      act(action) {
        if (!T.pending(st.t).includes(SEAT)) return send([]);
        try { T.act(st.t, SEAT, action); } catch (e) { return send([]); }
        const frames = [frame()];
        others(frames);
        return send(frames);
      },
    };
  }

  const api = { create };
  if (isNode) module.exports = api;
  else root.TricksLocal = api;
})(this);
