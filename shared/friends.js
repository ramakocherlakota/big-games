/* Playing a two-player game with a friend, each on their own device: the panels to start
   or join a table, the table itself (who's here, the invitation), and the connection
   (table-remote.js). Used by Cribbage, Gin Rummy, Crack the Code, and the board games (duel.js); poker, hearts and spades have
   their own. Needs ui.js, table-remote.js and online-config.js, and friends.css.

   const friends = Friends.create({ ui, game: "cribbage", title: "Cribbage", note,
     onSwitch(), onFrames(frames, { reset }), onChange(), onNotice(text), onError(text) });
   Optional: choices, an element to put above "Start a table", with options() giving what was
   chosen there (for the server), and about(options) saying it to whoever joins.
   friends.start()        call before showing a game; true if in a game with a friend
   friends.invited()      call once the page is up: if it was opened from an invitation, offers to join
   friends.online         in a game with a friend (or at a table waiting for one)?
   friends.open()         the panel to start or join a table, or the table you're at
   friends.act(move), friends.next(), friends.resume(), friends.askLeave()
   friends.away()         you've been marked as sitting out
   friends.asked()        you've tapped "next" and it's waiting for your friend
   friends.waiting()      "Waiting for Ann…"
   friends.offline()      the connection is down (it comes back by itself)
   friends.clock()        seconds left for this move, once it's under a minute (else null)

   onSwitch: the game against the computer must stop (its saved game is left alone, and
   comes back when you leave). onChange: something above changed, so redraw the buttons.
   onNotice: news about your friend. onError: a move was refused. */
(function (root) {
  "use strict";
  const PANELS = `
  <div id="panel-friends" class="panel" hidden>
    <div class="panel-body">
      <div class="panel-head">
        <h2 id="friends-title"></h2>
        <button class="big-btn close" data-close type="button">Close</button>
      </div>
      <p id="friends-intro" class="friends-intro"></p>
      <p id="friends-off" class="friends-status" hidden>Playing with friends isn't switched on yet.</p>
      <label class="field"><span>Your name</span>
        <input id="friends-name" class="big-input" maxlength="20" autocomplete="nickname" autocapitalize="words" enterkeyhint="done"></label>
      <div id="friends-start" class="setting">
        <h3>Start a table</h3>
        <button id="btn-friends-create" class="big-btn primary wide" type="button">Start a table</button>
      </div>
      <div class="setting">
        <h3 id="friends-join-title">Join a friend's table</h3>
        <label class="field"><span>Table code</span>
          <input id="friends-code" class="big-input code-input" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"></label>
        <button id="btn-friends-join" class="big-btn primary wide" type="button">Join</button>
      </div>
      <p id="friends-status" class="friends-status" role="status"></p>
    </div>
  </div>
  <div id="panel-lobby" class="panel" hidden>
    <div class="panel-body">
      <div class="panel-head">
        <h2 id="lobby-heading"></h2>
        <button id="btn-lobby-close" class="big-btn close" data-close type="button" hidden>Close</button>
      </div>
      <p id="lobby-wait" class="friends-status lobby-wait"></p>
      <p id="lobby-code-line" class="lobby-code">Table code: <strong id="lobby-code"></strong></p>
      <div id="lobby-invite">
        <button id="btn-lobby-share" class="big-btn primary wide" type="button">📤 Send the invitation</button>
        <p class="note">Or tell your friend to open <span id="lobby-title"></span>, tap Menu, Play with a friend, and enter the code. The link: <span id="lobby-link" class="lobby-link"></span></p>
      </div>
      <h3>At the table</h3>
      <ul id="lobby-seats" class="lobby-seats"></ul>
      <button id="btn-lobby-start" class="big-btn primary wide" type="button">Start the game</button>
      <p id="lobby-note" class="note"></p>
      <p id="lobby-status" class="friends-status" role="status"></p>
      <button id="btn-lobby-leave" class="big-btn wide" type="button">Leave this table</button>
    </div>
  </div>
  <div id="panel-leave" class="panel" hidden>
    <div class="panel-body center">
      <p id="leave-text" class="big-title"></p>
      <button class="big-btn primary" data-close type="button">No, keep playing</button>
      <button id="btn-leave-yes" class="big-btn" type="button">Yes, leave</button>
    </div>
  </div>
  <div id="panel-left" class="panel" hidden>
    <div class="panel-body center">
      <p id="left-text" class="big-title"></p>
      <button class="big-btn primary" data-close type="button">OK</button>
    </div>
  </div>`;

  function create(o) {
    const { ui, game, title } = o;
    const { load, save, speak, stopSpeech, openPanel } = ui;
    const $ = (id) => document.getElementById(id);
    const query = new URLSearchParams(location.search);
    const SERVER = query.get("server") || root.GAME_SERVER || "";
    const holder = document.createElement("div");
    holder.innerHTML = PANELS;
    document.body.append(...holder.children);
    $("lobby-title").textContent = title;
    if (o.choices) $("btn-friends-create").before(o.choices);

    let online = false;
    let table = null;          // the table you're at
    let pending = null;        // one being started or joined
    let lobby = null;
    let opened = false;        // the lobby opened by itself (so it closes by itself)
    let heard = "";            // the last news about your friend, so it's said once

    const clean = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    const me = () => (lobby ? lobby.seats[lobby.you] : null);
    const friend = () => (lobby ? lobby.seats.find((s, i) => i !== lobby.you) : null);

    function connect() {
      let tb = null;             // (still null while create() below reports "connecting")
      tb = root.RemoteTable.create({
        url: SERVER, game, load, save,
        onFrames(frames, x) {
          if (tb !== table) return;
          if (opened) closeLobby();
          // Moves are being made, so nobody is waiting for the next deal or game any more.
          if (!x.reset && lobby) for (const s of lobby.seats) s.ready = false;
          o.onFrames(frames, x);
        },
        onLobby(lb) { onLobby(tb, lb); },
        onStatus() { if (tb && tb === table) o.onChange(); },
        onError(e) { onError(tb, e); },
      });
      return tb;
    }

    /* ----- Starting or joining a table ----- */
    function showFriends(code) {
      openPanel("panel-friends");
      // Opened from an invitation: only joining makes sense, so that's all there is.
      $("friends-title").textContent = code ? "You're invited!" : "Play with a friend";
      $("friends-intro").textContent = code ? `A friend wants to play ${title} with you. Enter your name, then tap Join.`
        : "Play with a friend, each on your own phone, tablet or computer. Start a table and send the invitation, or join your friend's table.";
      $("friends-start").hidden = $("friends-join-title").hidden = !!code;
      $("friends-off").hidden = !!SERVER;
      for (const id of ["btn-friends-create", "btn-friends-join"]) $(id).disabled = !SERVER;
      $("friends-name").value = load("myName", "");
      $("friends-code").value = code || "";
      $("friends-status").textContent = "";
      if (code) speak(`You're invited! ${$("friends-intro").textContent}`);
    }
    function say(text) { $("friends-status").textContent = text; speak(text); }
    function go(kind) {
      const name = $("friends-name").value.trim();
      if (!name) { say("Please enter your name first."); $("friends-name").focus(); return; }
      save("myName", name);
      const code = clean($("friends-code").value);
      if (kind === "join" && code.length !== 6) { say("The table code has 6 letters and numbers."); $("friends-code").focus(); return; }
      $("friends-status").textContent = "Connecting…";
      if (pending) pending.close();
      pending = connect();
      if (kind === "create") pending.create({ name, options: o.options ? o.options() : undefined });
      else pending.join({ code, name });
    }
    function onLobby(tb, lb) {
      if (tb === pending) {
        // You have a seat: this is your table now.
        if (table) table.leave();
        table = pending;
        pending = null;
        lobby = null;
        online = true;
        save("mode", "online");
        o.onSwitch();
      }
      if (tb !== table) return;
      const before = lobby;
      lobby = lb;
      if (lb.status === "lobby") {
        opened = true;
        showLobby();
        if (!before && lb.you !== lb.host) speak($("lobby-wait").textContent);
        if (before && lb.seats.length > before.seats.length) {
          speak(lb.you === lb.host ? $("lobby-wait").textContent : `${friend().name} is here.`);
        }
        return;
      }
      if (!$("panel-lobby").hidden) { if (opened) closeLobby(); else showLobby(); }
      news();
      o.onChange();
    }
    // Tell you when your friend leaves, or stops playing, or comes back.
    function news() {
      const f = friend();
      if (!f) return;
      const now = f.left ? `${f.name} left the game. The computer plays for them now.`
        : f.away ? `${f.name} is sitting out. The computer plays for them until they come back.` : "";
      if (now === heard) return;
      const was = heard;
      heard = now;
      // Leaving is for good, so it gets a box of its own: the next move would hide a message.
      if (f.left) {
        $("left-text").textContent = now;
        openPanel("panel-left");
        speak(now);
        return;
      }
      o.onNotice(now || (was ? `${f.name} is back.` : ""));
    }

    /* ----- The table: who's here, the invitation ----- */
    const link = (code) => {
      const q = new URLSearchParams({ join: code });
      if (query.get("server")) q.set("server", query.get("server"));
      return `${location.origin}${location.pathname}?${q}`;
    };
    function closeLobby() { opened = false; $("panel-lobby").hidden = true; }
    function showLobby() {
      if ($("panel-lobby").hidden) { openPanel("panel-lobby"); $("lobby-status").textContent = ""; }
      const lb = lobby;
      const waiting = !lb || lb.status === "lobby";
      const host = !!lb && lb.you === lb.host, alone = !!lb && lb.seats.length < 2;
      // The invitation is for whoever started the table, until the other seat is taken.
      $("lobby-invite").hidden = $("lobby-code-line").hidden = !waiting || !host || !alone;
      $("lobby-heading").textContent = lb && waiting && !host ? "You're in!" : "Your table";
      $("btn-lobby-start").hidden = !waiting || !host || alone;
      $("btn-lobby-close").hidden = waiting;
      $("btn-lobby-leave").textContent = waiting ? "Leave this table" : "Leave the game with your friend";
      $("lobby-code").textContent = table && table.code ? table.code : "";
      $("lobby-note").textContent = [lb && lb.options && o.about ? o.about(lb.options) : "", o.note || ""].join(" ").trim();
      if (!lb) { $("lobby-wait").textContent = "Connecting…"; return; }
      $("lobby-link").textContent = link(lb.code);
      $("lobby-seats").replaceChildren(...lb.seats.map((s, i) => {
        const li = document.createElement("li"), name = document.createElement("span"), is = document.createElement("small");
        if (i === lb.you) li.className = "you";
        name.textContent = s.name + (i === lb.you ? " (you)" : "");
        is.textContent = s.left ? "Left the game" : s.away ? "Sitting out" : !s.connected ? "Not connected" : i === lb.host ? "Started the table" : "Here";
        li.append(name, is);
        return li;
      }));
      $("lobby-wait").textContent = !waiting ? "" : !host ? `Waiting for ${lb.seats[lb.host].name} to start the game. You don't need to do anything.`
        : alone ? "Send the invitation, then wait here for your friend to join." : `${friend().name} is here. Tap Start the game.`;
    }
    async function share() {
      const tell = (text) => { $("lobby-status").textContent = text; speak(text); };
      const url = link(lobby.code), text = `Come play ${title} with me! Table code ${lobby.code}.`;
      try {
        if (navigator.share) { await navigator.share({ title: `${title} with a friend`, text, url }); return; }
        await navigator.clipboard.writeText(`${text} ${url}`);
        tell("Copied the invitation. Paste it into a message to your friend.");
      } catch (e) {
        if (!e || e.name !== "AbortError") tell("Copy the link above and send it to your friend.");
      }
    }

    /* ----- Trouble, and leaving ----- */
    function onError(tb, e) {
      if (tb && tb === pending) {
        say(e.message);
        pending.close();
        pending = null;
        return;
      }
      if (tb !== table) return;
      if (!table.hasSeat()) { save("notice", e.message); goHome(); return; }   // the game is gone
      if (!$("panel-lobby").hidden) { $("lobby-status").textContent = e.message; speak(e.message); }
      o.onError(e.message);
    }
    // Back to the game against the computer, just as it was.
    function goHome() {
      save("mode", "local");
      const q = new URLSearchParams(location.search);
      q.delete("join");
      location.replace(location.pathname + (q.toString() ? "?" + q : ""));
    }
    function leave() {
      stopSpeech();
      table.leave();
      setTimeout(goHome, 400);
    }
    function askLeave() {
      const f = friend();
      $("leave-text").textContent = `Leave the game with ${f ? f.name : "your friend"}? You can't come back to it.`;
      openPanel("panel-leave");
      speak($("leave-text").textContent);
    }

    $("btn-friends-create").addEventListener("click", () => go("create"));
    $("btn-friends-join").addEventListener("click", () => go("join"));
    $("friends-code").addEventListener("keydown", (e) => { if (e.key === "Enter") go("join"); });
    $("btn-lobby-share").addEventListener("click", share);
    $("btn-lobby-start").addEventListener("click", () => { $("lobby-status").textContent = "Starting…"; table.start({}); });
    $("btn-lobby-leave").addEventListener("click", () => { if (lobby && lobby.status !== "lobby") askLeave(); else leave(); });
    $("btn-leave-yes").addEventListener("click", leave);

    return {
      get online() { return online; },
      start() {
        if (load("mode", "local") === "online" && SERVER) {
          table = connect();
          if (table.hasSeat()) online = true;
          else { table.close(); table = null; }
        }
        if (!online) save("mode", "local");
        const notice = load("notice", null);
        if (notice) { save("notice", null); setTimeout(() => o.onNotice(notice), 400); }
        return online;
      },
      // Opened from an invitation: offer to join.
      invited() {
        const code = clean(query.get("join"));
        if (code && !(online && table.code === code)) showFriends(code);
      },
      // At the table with nothing to show yet (the page was reloaded before the game began).
      connecting() { opened = true; showLobby(); },
      open() { if (online) { opened = false; showLobby(); } else showFriends(""); },
      act(move) { table.act(move); },
      next() { table.nextHand(); },
      resume() { table.resume(); },
      askLeave,
      away: () => !!(online && me() && me().away),
      asked: () => !!(me() && me().ready),
      waiting() {
        const f = friend();
        if (!f) return "Waiting…";
        return f.connected || f.away ? `Waiting for ${f.name}…` : `Waiting for ${f.name} (not connected)…`;
      },
      offline: () => online && table.status !== "connected",
      clock() {
        const d = online && table.deadline();
        const left = d ? Math.ceil((d - Date.now()) / 1000) : 999;
        return left <= 60 ? Math.max(0, left) : null;
      },
    };
  }

  root.Friends = { create };
})(this);
