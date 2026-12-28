/* Hold a button or a message to see its words very big and hear them. Letting go does
   nothing else: a tap still does what the button does. Every game uses this.

   HoldText.install({ speak(text), busy(), skip })
     speak  says the words (and says nothing if the game is silent)
     busy   true if something else is already using this press (a card being held)
     skip   a selector for more places where holding does nothing

   data-hold="..." on an element gives other words to show and say; data-hold="" means none. */
(function (root) {
  "use strict";
  const HOLD_MS = 500;
  const TARGETS = "button, [role=button], [data-hold], p, li, h1, h2, h3, th, td, label, .hold";
  const SKIP = "input, select, textarea, a:not([data-hold]), .lobby-link, .card:not(.back), [role=application]";
  // The pictures on buttons (not the card suits), left out when the words are said.
  const PICTURES = /(?![\u2660\u2663\u2665\u2666])[\p{Extended_Pictographic}\u25A0-\u25FF\u2190-\u21FF\u27F0-\u27FF\u232B\u2713\uFE0F]/gu;
  const STYLE = `
    button, [role=button], p, li, h1, h2, h3, th, td, label { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
    a[data-hold], a[data-hold] * { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; -webkit-user-drag: none; }
    #hold-text { position: fixed; z-index: 60; pointer-events: none; box-sizing: border-box; width: max-content; max-width: calc(100vw - 16px);
      padding: 0.3em 0.45em; background: var(--bg, #000); color: var(--fg, #ffe600); border: 6px solid var(--line, #ffe600); border-radius: 20px;
      box-shadow: 0 0 0 6px var(--bg, #000), 0 12px 40px rgba(0, 0, 0, 0.7);
      font-weight: 700; line-height: 1.2; text-align: center; text-wrap: balance; white-space: pre-line; }
    #hold-text[hidden] { display: none; }`;

  function install(o) {
    const doc = root.document;
    const style = doc.createElement("style");
    style.textContent = STYLE;
    doc.head.appendChild(style);
    let timer = null, start = null, shown = false;

    // What to show for the place that's pressed, or null.
    function find(at) {
      if (!at || !at.closest || at.closest(SKIP) || (o.skip && at.closest(o.skip))) return null;
      const el = at.closest("button, [role=button], [data-hold]") || at.closest(TARGETS);
      if (!el) return null;
      const own = el.dataset.hold;
      const text = (own !== undefined ? own : el.innerText || "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
      // A letter, a number or an arrow is as big as its button already.
      if (text.replace(PICTURES, "").trim().length < 3) return null;
      return { el, text, say: own !== undefined ? own : el.getAttribute("aria-label") || text };
    }

    function show(hit) {
      let box = doc.getElementById("hold-text");
      if (!box) {
        box = doc.createElement("div");
        box.id = "hold-text";
        box.setAttribute("aria-hidden", "true");
        doc.body.appendChild(box);
      }
      box.textContent = hit.text;
      box.hidden = false;
      // The biggest size that fits.
      const W = root.innerWidth, H = root.innerHeight;
      const was = parseFloat(getComputedStyle(hit.el).fontSize) || 20;
      let size = Math.round(Math.max(was * 1.3, Math.min(96, W * 0.16)));
      do {
        box.style.fontSize = size + "px";
        size -= 2;
      } while (size > 20 && (box.offsetHeight > H * 0.62 || box.scrollWidth > box.clientWidth));
      // Above the finger if there's room, otherwise below it.
      const r = hit.el.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
      let top = r.top - h - 18;
      if (top < 8) top = r.bottom + 18 + h <= H - 8 ? r.bottom + 18 : 8;
      box.style.left = Math.max(8, Math.min(W - w - 8, r.left + r.width / 2 - w / 2)) + "px";
      box.style.top = top + "px";
      shown = true;
      o.speak(hit.say.replace(PICTURES, "").replace(/\n/g, " | "));
    }
    function hide() {
      clearTimeout(timer);
      timer = start = null;
      const box = doc.getElementById("hold-text");
      if (box) box.hidden = true;
    }

    root.addEventListener("pointerdown", () => { hide(); shown = false; }, true);
    root.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || e.button || (o.busy && o.busy())) return;
      const hit = find(e.target);
      if (!hit) return;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => show(hit), HOLD_MS);
    });
    // Sliding or scrolling isn't holding.
    root.addEventListener("pointermove", (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) hide(); });
    for (const type of ["pointerup", "pointercancel", "blur"]) root.addEventListener(type, hide);
    root.addEventListener("scroll", () => { if (start) hide(); }, true);
    // Android's own menu for a long press.
    root.addEventListener("contextmenu", (e) => { if (start) e.preventDefault(); });
    // A link would be dragged instead of held.
    root.addEventListener("dragstart", (e) => { if (start) e.preventDefault(); });
    // The click that ends a hold never reaches the game. (One from the keyboard always does.)
    root.addEventListener("click", (e) => {
      if (!shown || e.detail === 0) return;
      shown = false;
      e.stopImmediatePropagation();
      e.preventDefault();
    }, true);
  }

  root.HoldText = { install };
})(this);
