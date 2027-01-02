/* ---------- Phase 12: split-pane layout engine ----------
   Panels (Editor, Terminal, Output, Stdin, Debug, History, Sidebar) live in a tree: "s" nodes split row ("r") or column ("c"),
   "g" nodes are tab groups of panels. Hidden panels wait in #lyPark, so every id the other phases use keeps working.
   Phones (under 700px) ignore the free tree: presets only (Focus, Stacked), one column, bottom tab bar. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const KEY = "cronoff-layout2";
  const root = $("lyRoot"), bar = $("lyBar"), body = document.body;
  if (!root) return;
  const narrowMq = window.matchMedia("(max-width: 699px)");
  const isNarrow = () => narrowMq.matches;
  const park = document.createElement("div");
  park.id = "lyPark"; park.hidden = true; body.appendChild(park);

  const PANELS = {
    editor:   { get title() { return t("panel.editor", "Editor"); },   el: $("editorSec"), minW: 240, minH: 150 },
    terminal: { get title() { return t("panel.terminal", "Terminal"); }, el: $("outSec"),    minW: 160, minH: 90, acts: ["copyOut", "clear"], stash: $("lyStash") },
    output:   { get title() { return t("panel.output", "Output"); },   el: $("vizSec"),    minW: 160, minH: 90 },
    stdin:    { get title() { return t("panel.stdin", "Stdin"); },    el: $("stdinPanel"), minW: 160, minH: 84 },
    debug:    { get title() { return t("panel.debug", "Debug"); },    el: $("dbgPanel"), minW: 240, minH: 150 },
    history:  { get title() { return t("panel.history", "History"); },  el: $("histDlg"),  minW: 240, minH: 150 },
    sidebar:  { get title() { return t("panel.files", "Files"); },    el: $("fsSide"),   minW: 180, minH: 120 },
  };
  const IDS = Object.keys(PANELS);
  for (const id of IDS) { const p = PANELS[id]; if (p.acts) p.btns = p.acts.map($); }   // keep refs: they leave the document while a panel is being moved
  const PRESETS = ["default", "focus", "side", "debug", "stacked"];
  const g = (p, a) => ({ t: "g", p: p.slice(), a: a || p[0] });
  const s = (d, c, w) => ({ t: "s", d, c, w: w.slice(), dw: w.slice() });

  function build(name, phone) {
    const edCol = () => s("c", [g(["editor"]), g(["stdin"])], [0.85, 0.15]);
    const con = () => g(["terminal", "history"], "terminal");
    const wrap = (m) => (phone ? m : s("r", [g(["sidebar"]), m], [0.2, 0.8]));
    switch (name) {
      case "focus": return g(["editor"]);
      case "side": return wrap(s("r", [edCol(), s("c", [g(["debug"]), g(["output"]), con()], [0.4, 0.3, 0.3])], [0.55, 0.45]));
      case "debug": return wrap(s("c", [s("r", [edCol(), g(["debug"])], [0.6, 0.4]), s("c", [g(["output"]), con()], [0.4, 0.6])], [0.72, 0.28]));
      case "stacked": return wrap(s("c", [edCol(), g(["terminal", "output", "debug", "history"], "terminal")], [0.72, 0.28]));
      default: return wrap(s("c", [edCol(), s("c", [g(["debug"]), g(["output"]), con()], [0.4, 0.3, 0.3])], [0.7, 0.3]));
    }
  }

  /* ----- saved state ----- */
  function check(n, seen, depth) {
    if (!n || typeof n !== "object" || depth > 8) return false;
    if (n.t === "g") {
      if (!Array.isArray(n.p) || !n.p.length) return false;
      for (const id of n.p) { if (typeof id !== "string" || !Object.hasOwn(PANELS, id) || seen.has(id)) return false; seen.add(id); }
      if (!n.p.includes(n.a)) n.a = n.p[0];
      return true;
    }
    if (n.t !== "s" || (n.d !== "r" && n.d !== "c") || !Array.isArray(n.c) || n.c.length < 2 || n.c.length > 8) return false;
    for (const k of ["w", "dw"]) {
      if (!Array.isArray(n[k]) || n[k].length !== n.c.length || !n[k].every((x) => typeof x === "number" && isFinite(x) && x > 0)) return false;
    }
    return n.c.every((c) => check(c, seen, depth + 1));
  }
  const okTree = (t) => { const seen = new Set(); return check(t, seen, 0) && seen.has("editor"); };
  const COLLAPSIBLE = ["terminal", "stdin"];
  const untouched = (n) => n.t !== "s" || (n.w.every((w, i) => Math.abs(w - n.dw[i]) < 0.001) && n.c.every(untouched));
  const HEAD_H = 34;   // what a collapsed panel still needs: its header row
  function load() {
    const st = { v: 1, sz: 2, min: {}, preset: "default", tree: build("default"), ph: "stacked", phTree: build("stacked", true), pin: false };
    let sv = null;
    try { sv = JSON.parse(localStorage.getItem(KEY) || "null"); } catch {}
    if (sv && sv.v === 1) {
      if (sv.preset === "custom" || PRESETS.includes(sv.preset)) st.preset = sv.preset;
      // Saved before the smaller default sizes (no sz): a layout nobody resized or rearranged gets the new sizes.
      const old = sv.sz !== 2;
      if (okTree(sv.tree) && !(old && st.preset !== "custom" && untouched(sv.tree))) st.tree = sv.tree;
      else if (old && PRESETS.includes(st.preset)) st.tree = build(st.preset);
      for (const id of COLLAPSIBLE) if (sv.min && sv.min[id] === true) st.min[id] = true;
      if (sv.ph === "focus" || sv.ph === "stacked") st.ph = sv.ph;
      if (okTree(sv.phTree) && !(old && untouched(sv.phTree))) st.phTree = sv.phTree;
      st.pin = sv.pin === true;
    }
    return st;
  }
  const st = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} }

  /* ----- tree helpers ----- */
  const FOCUS = g(["editor"]);
  const tree = () => (isNarrow() ? (st.ph === "focus" ? FOCUS : st.phTree) : st.tree);
  const T = () => (isNarrow() ? st.phTree : st.tree);   // the tree that edits apply to
  const setT = (t) => { if (isNarrow()) st.phTree = t; else st.tree = t; };
  function parentOf(t, n) {
    if (t.t !== "s") return null;
    for (const c of t.c) { if (c === n) return t; const p = parentOf(c, n); if (p) return p; }
    return null;
  }
  function groupOf(t, id) {
    if (t.t === "g") return t.p.includes(id) ? t : null;
    for (const c of t.c) { const r = groupOf(c, id); if (r) return r; }
    return null;
  }
  function replace(n, rep) {
    const p = parentOf(T(), n);
    if (!p) { setT(rep); return; }
    p.c[p.c.indexOf(n)] = rep;
  }
  function removePanel(id) {
    const gr = groupOf(T(), id);
    if (!gr) return;
    gr.p.splice(gr.p.indexOf(id), 1);
    if (gr.a === id) gr.a = gr.p[0];
    if (gr.p.length) return;
    const p = parentOf(T(), gr);
    if (!p) return;
    const i = p.c.indexOf(gr);
    p.c.splice(i, 1); p.w.splice(i, 1); p.dw.splice(i, 1);
    if (p.c.length === 1) replace(p, p.c[0]);
  }
  function dock(id, target, zone) {
    if (zone === "c") {
      if (target.t !== "g") return;
      if (target.p.includes(id)) { target.a = id; return; }
      removePanel(id);
      target.p.push(id); target.a = id;
      return;
    }
    if (target.t === "g" && target.p.length === 1 && target.p[0] === id) return;
    const d = zone === "l" || zone === "r" ? "r" : "c", first = zone === "l" || zone === "t";
    const ng = g([id]);
    removePanel(id);
    const par = parentOf(T(), target);
    if (par && par.d === d) {
      const i = par.c.indexOf(target), tw = par.w[i], td = par.dw[i];
      par.c.splice(first ? i : i + 1, 0, ng);
      par.w.splice(i, 1, ...(first ? [tw * 0.4, tw * 0.6] : [tw * 0.6, tw * 0.4]));
      par.dw.splice(i, 1, ...(first ? [td * 0.4, td * 0.6] : [td * 0.6, td * 0.4]));
    } else {
      replace(target, s(d, first ? [ng, target] : [target, ng], first ? [0.4, 0.6] : [0.6, 0.4]));
    }
  }
  function mainNode() {
    const t = T();
    if (t.t === "s" && t.d === "r" && t.c[0].t === "g" && t.c[0].p.length === 1 && t.c[0].p[0] === "sidebar") return t.c[1];
    return t;
  }
  function insertDefault(id) {
    if (groupOf(T(), id)) return;
    if (id === "sidebar") { setT(s("r", [g(["sidebar"]), T()], [0.2, 0.8])); return; }
    const ed = groupOf(T(), "editor");
    if (id === "stdin") { dock(id, ed, "b"); return; }
    const fam = ["terminal", "output", "debug", "history"].find((x) => x !== id && groupOf(T(), x));
    if (fam) {
      const tg = groupOf(T(), "terminal") || groupOf(T(), fam);
      dock(id, tg, id === "history" ? "c" : id === "terminal" ? "b" : "t");
      return;
    }
    const m = mainNode();
    replace(m, s("c", [m, g([id])], [0.62, 0.38]));
  }

  /* ----- what is visible right now ----- */
  const pvEl = $("pvWrap"), gfxEl = $("gfxWrap");   // keep refs: getElementById returns null while a panel is being moved
  const hasViz = () => pvEl.style.display === "block" || gfxEl.style.display === "block";
  function vis(id) {
    switch (id) {
      case "stdin": return !PANELS.stdin.el.hidden;
      case "debug": return body.classList.contains("debugging");
      case "history": return PANELS.history.el.hasAttribute("open");
      case "sidebar": return !isNarrow() && body.classList.contains("fs-open");
      case "output": return isNarrow() || st.pin || hasViz();
      default: return true;
    }
  }
  const visTabs = (n) => n.p.filter(vis);
  const activeOf = (n) => { const v = visTabs(n); return v.length ? (v.includes(n.a) ? n.a : v[0]) : null; };
  function sig(n) {
    if (n.t === "g") { const a = activeOf(n); return a ? "g[" + visTabs(n).join(",") + "]" + a : ""; }
    const parts = n.c.map(sig).filter(Boolean);
    return parts.length ? n.d + "(" + parts.join(";") + ")" : "";
  }
  function minOf(n, d) {
    if (n.t === "g") { const v = visTabs(n); if (d === "c" && v.length && st.min[activeOf(n)]) return HEAD_H; return v.length ? Math.max(...v.map((id) => (d === "r" ? PANELS[id].minW : PANELS[id].minH))) : 0; }
    const m = n.c.map((c) => minOf(c, d)).filter((x) => x > 0);
    if (!m.length) return 0;
    return n.d === d ? m.reduce((a, b) => a + b, 0) + 6 * (m.length - 1) : Math.max(...m);
  }

  /* ----- drawing ----- */
  let lastSig = "", kickQ = 0;
  function kick() {
    if (kickQ) return;
    kickQ = requestAnimationFrame(() => { kickQ = 0; window.dispatchEvent(new Event("resize")); });
  }
  const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const closable = (id) => id !== "editor" && id !== "debug";

  function hidePanel(id) {
    if (id === "sidebar") { if (body.classList.contains("fs-open")) $("fsHide").click(); return; }
    if (id === "history") { if (PANELS.history.el.hasAttribute("open")) PANELS.history.el.close(); return; }
    if (isNarrow()) { phoneToggle(id, true); return; }
    removePanel(id);
    if (id === "output") st.pin = false;
    st.preset = "custom";
    render(); save();
  }

  const tabOf = (id) => root.querySelector('.lyTab[data-p="' + id + '"]');
  const focusTab = (id) => { const b = tabOf(id); if (b) b.focus({ preventScroll: true }); };
  // Keyboard alternative to dragging: join the panel next to this one, or split away when there is none that way.
  function moveByKey(id, dir) {
    const b = tabOf(id), leaf = b && b.closest(".lyLeaf");
    if (!leaf || isNarrow()) return;
    const r = leaf.getBoundingClientRect(), across = dir === "l" || dir === "r";
    let best = null, bestGap = Infinity, bestOver = 0;
    for (const o of root.querySelectorAll(".lyLeaf")) {
      if (o === leaf) continue;
      const q = o.getBoundingClientRect();
      const gap = dir === "l" ? r.left - q.right : dir === "r" ? q.left - r.right : dir === "t" ? r.top - q.bottom : q.top - r.bottom;
      const over = across ? Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) : Math.min(r.right, q.right) - Math.max(r.left, q.left);
      if (gap < -2 || over <= 0) continue;
      if (gap < bestGap - 1 || (gap < bestGap + 1 && over > bestOver)) { best = o; bestGap = gap; bestOver = over; }
    }
    if (best) dock(id, best._n, "c");
    else if (leaf._n.p.length > 1) dock(id, leaf._n, dir);
    else return;
    st.preset = "custom"; render(); save(); focusTab(id);
  }
  function tabKeys(ev, id, n) {
    const arrow = { ArrowLeft: "l", ArrowRight: "r", ArrowUp: "t", ArrowDown: "b" }[ev.key];
    if (arrow && ev.altKey && ev.shiftKey) { ev.preventDefault(); ev.stopPropagation(); moveByKey(id, arrow); return; }
    if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    const v = visTabs(n), i = v.indexOf(id);
    const j = ev.key === "ArrowRight" ? i + 1 : ev.key === "ArrowLeft" ? i - 1 : ev.key === "Home" ? 0 : ev.key === "End" ? v.length - 1 : null;
    if (j === null) return;
    ev.preventDefault();
    n.a = v[(j + v.length) % v.length]; render(); save(); focusTab(n.a);
  }

  function buildEl(n) {
    if (n.t === "g") {
      const v = visTabs(n), a = activeOf(n);
      if (!a) return null;
      const el = mk("div", "lyLeaf");
      el._n = n; el.dataset.g = a;
      el.setAttribute("role", "region"); el.setAttribute("aria-label", t("panel.aria", "{name} panel", { name: PANELS[a].title }));
      const head = mk("div", "lyHead"), tabs = mk("div", "lyTabs");
      tabs.setAttribute("role", "tablist");
      for (const id of v) {
        const b = mk("button", "lyTab");
        b.type = "button"; b.dataset.p = id; b.textContent = PANELS[id].title;
        b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(id === a));
        b.id = "lyt-" + id; b.tabIndex = id === a ? 0 : -1;
        if (id === a) b.setAttribute("aria-controls", "lyp-" + id);
        b.title = t("panel.show_hint", "Click to show. Drag to dock it somewhere else.") + " " + t("panel.move_hint", "Keyboard: Alt+Shift+arrow keys move this panel.");
        b.addEventListener("keydown", (ev) => tabKeys(ev, id, n));
        wireTab(b, id, n);
        tabs.appendChild(b);
      }
      const title = mk("span", "lyTitle"); title.textContent = PANELS[a].title;
      const acts = mk("div", "lyActs");
      head.append(tabs, title, acts);
      if (closable(a)) {
        const x = mk("button", "lyX");
        x.type = "button"; x.textContent = "\u00d7"; x.title = t("panel.hide", "Hide {name}", { name: PANELS[a].title }); x.setAttribute("aria-label", x.title);
        x.addEventListener("click", () => hidePanel(a));
        head.appendChild(x);
      }
      const bd = mk("div", "lyBody");
      bd.id = "lyp-" + a; bd.setAttribute("role", "tabpanel"); bd.setAttribute("aria-labelledby", "lyt-" + a);
      bd.appendChild(PANELS[a].el);
      if (PANELS[a].btns) acts.append(...PANELS[a].btns);
      el.append(head, bd);
      return el;
    }
    const kids = [];
    n.c.forEach((c, i) => { const e = buildEl(c); if (e) kids.push({ e, i }); });
    if (!kids.length) return null;
    if (kids.length === 1) return kids[0].e;
    const el = mk("div", "lySplit");
    el.dataset.d = n.d; el._n = n;
    // Collapsing only makes sense for a panel stacked in a column: it shrinks to its header and the others take the room.
    if (n.d === "c") for (const k of kids) if (k.e._n && k.e._n.t === "g" && COLLAPSIBLE.includes(k.e.dataset.g)) k.min = addCollapse(k.e, k.e.dataset.g);
    kids.forEach((k, j) => {
      k.e.style.flex = k.min ? "0 0 auto" : n.w[k.i] * GROW + " 1 0px";
      k.e.style.minWidth = minOf(n.c[k.i], "r") + "px";
      k.e.style.minHeight = k.min ? "0px" : minOf(n.c[k.i], "c") + "px";
      if (j && !k.min && !kids[j - 1].min) el.appendChild(divider(n, kids[j - 1], k));
      el.appendChild(k.e);
    });
    return el;
  }

  /* ----- collapse the terminal or the input box to its header ----- */
  const GROW = 100;   // flex-grow below 1 in total would leave a gap once a panel stops growing
  function addCollapse(leaf, id) {
    const min = !!st.min[id];
    const b = mk("button", "lyMin");
    b.type = "button"; b.textContent = min ? "\u25b4" : "\u25be";
    b.title = min ? t("panel.expand", "Expand {name}", { name: PANELS[id].title }) : t("panel.collapse", "Collapse {name}", { name: PANELS[id].title });
    b.setAttribute("aria-label", b.title); b.setAttribute("aria-expanded", String(!min));
    b.addEventListener("click", () => {
      setMin(id, !min);
      const again = root.querySelector('.lyLeaf[data-g="' + id + '"] .lyMin');
      if (again) again.focus({ preventScroll: true });
    });
    // the input box has its own header, which phones show instead of the panel header
    if (id === "stdin") PANELS.stdin.el.querySelector(".stdinHead").appendChild(b);
    else leaf.querySelector(".lyActs").appendChild(b);
    leaf.classList.toggle("lyCollapsed", min);
    return min;
  }
  function setMin(id, on) {
    if (!!st.min[id] === on) return;
    if (on) st.min[id] = true; else delete st.min[id];
    render(); save();
  }

  /* ----- dividers: drag, double-click reset, arrow keys ----- */
  function divider(n, A, B) {
    const d = mk("div", "lyDiv"), horiz = n.d === "r";
    d.dataset.d = n.d; d.tabIndex = 0;
    d.setAttribute("role", "separator"); d.setAttribute("aria-orientation", horiz ? "vertical" : "horizontal");
    d.setAttribute("aria-label", t("panel.resize", "Resize panels. Arrow keys resize, double-click resets."));
    d.setAttribute("aria-valuemin", "0"); d.setAttribute("aria-valuemax", "100");
    const value = () => d.setAttribute("aria-valuenow", String(Math.round((100 * n.w[A.i]) / (n.w[A.i] + n.w[B.i]))));
    value();
    const size = (e) => { const r = e.getBoundingClientRect(); return horiz ? r.width : r.height; };
    let s0 = null;
    const setPair = (sa, sb, wa, wb, newA) => {
      const tot = sa + sb, minA = minOf(n.c[A.i], n.d), minB = minOf(n.c[B.i], n.d);
      if (minA + minB <= tot) newA = Math.max(minA, Math.min(tot - minB, newA));
      const W = wa + wb;
      n.w[A.i] = Math.max(0.001, W * newA / tot); n.w[B.i] = Math.max(0.001, W - n.w[A.i]);
      A.e.style.flexGrow = n.w[A.i] * GROW; B.e.style.flexGrow = n.w[B.i] * GROW;
      value(); kick();
    };
    d.addEventListener("pointerdown", (ev) => {
      if (ev.button) return;
      d.setPointerCapture(ev.pointerId);
      d.classList.add("drag"); root.classList.add("lyDragging");
      s0 = { p: horiz ? ev.clientX : ev.clientY, sa: size(A.e), sb: size(B.e), wa: n.w[A.i], wb: n.w[B.i] };
      ev.preventDefault();
    });
    d.addEventListener("pointermove", (ev) => {
      if (!s0 || !d.hasPointerCapture(ev.pointerId)) return;
      setPair(s0.sa, s0.sb, s0.wa, s0.wb, s0.sa + ((horiz ? ev.clientX : ev.clientY) - s0.p));
    });
    const end = (ev) => {
      if (!s0) return;
      s0 = null; d.classList.remove("drag"); root.classList.remove("lyDragging");
      if (d.hasPointerCapture(ev.pointerId)) d.releasePointerCapture(ev.pointerId);
      save(); kick();
    };
    d.addEventListener("pointerup", end); d.addEventListener("pointercancel", end);
    d.addEventListener("dblclick", () => {
      const W = n.w[A.i] + n.w[B.i], r = n.dw[A.i] / (n.dw[A.i] + n.dw[B.i]);
      n.w[A.i] = W * r; n.w[B.i] = W - W * r;
      A.e.style.flexGrow = n.w[A.i] * GROW; B.e.style.flexGrow = n.w[B.i] * GROW;
      value(); save(); kick();
    });
    d.addEventListener("keydown", (ev) => {
      const back = horiz ? "ArrowLeft" : "ArrowUp", fwd = horiz ? "ArrowRight" : "ArrowDown";
      if (ev.key !== back && ev.key !== fwd && ev.key !== "Home" && ev.key !== "End") return;
      ev.preventDefault();
      const sa = size(A.e), sb = size(B.e), step = (sa + sb) * 0.03;
      const to = ev.key === "Home" ? 0 : ev.key === "End" ? sa + sb : sa + (ev.key === fwd ? step : -step);
      setPair(sa, sb, n.w[A.i], n.w[B.i], to);
      save();
    });
    return d;
  }

  /* ----- docking: drag a panel header onto another panel ----- */
  let drag = null, ghost = null, drop = null, noClick = false;
  function zoneAt(x, y) {
    const e = document.elementFromPoint(x, y), leaf = e && e.closest && e.closest(".lyLeaf");
    if (!leaf || !root.contains(leaf)) return null;
    const r = leaf.getBoundingClientRect(), fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
    const m = Math.min(fx, 1 - fx, fy, 1 - fy);
    const z = m < 0.28 ? (m === fx ? "l" : m === 1 - fx ? "r" : m === fy ? "t" : "b") : "c";
    const tn = leaf._n;
    if (tn.p.length === 1 && tn.p[0] === drag.id) return null;
    if (z === "c" && tn.p.includes(drag.id)) return null;
    return { tn, z, r };
  }
  function showDrop(zn) {
    if (!zn) { drop.hidden = true; return; }
    const { r, z } = zn;
    let x = r.left, y = r.top, w = r.width, h = r.height;
    if (z === "l") w /= 2; else if (z === "r") { x += w / 2; w /= 2; } else if (z === "t") h /= 2; else if (z === "b") { y += h / 2; h /= 2; }
    Object.assign(drop.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    drop.hidden = false;
  }
  function endDrag(commit, ev) {
    if (!drag) return;
    const dd = drag; drag = null;
    document.removeEventListener("keydown", escDrag, true);
    if (dd.on) {
      noClick = true; setTimeout(() => { noClick = false; }, 0);
      const zn = commit && ev ? (drag = dd, zoneAt(ev.clientX, ev.clientY)) : null;
      drag = null;
      if (ghost) { ghost.remove(); ghost = null; }
      if (drop) { drop.remove(); drop = null; }
      body.classList.remove("lyDocking");
      if (zn) { dock(dd.id, zn.tn, zn.z); st.preset = "custom"; render(); save(); }
    }
    try { if (dd.b.hasPointerCapture(dd.pid)) dd.b.releasePointerCapture(dd.pid); } catch {}
  }
  const escDrag = (e) => { if (e.key === "Escape" && drag) { e.preventDefault(); e.stopPropagation(); endDrag(false); } };
  function wireTab(b, id, n) {
    b.addEventListener("click", () => {
      if (noClick) return;
      n.a = id; render(); save();
    });
    b.addEventListener("pointerdown", (ev) => {
      if (ev.button || isNarrow()) return;
      drag = { id, b, pid: ev.pointerId, x: ev.clientX, y: ev.clientY, on: false };
      b.setPointerCapture(ev.pointerId);
    });
    b.addEventListener("pointermove", (ev) => {
      if (!drag || drag.b !== b || ev.pointerId !== drag.pid) return;
      if (!drag.on) {
        if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 7) return;
        drag.on = true;
        ghost = mk("div", "lyGhost"); ghost.textContent = PANELS[id].title; body.appendChild(ghost);
        drop = mk("div", "lyDrop"); drop.hidden = true; body.appendChild(drop);
        body.classList.add("lyDocking");
        document.addEventListener("keydown", escDrag, true);
      }
      ghost.style.left = ev.clientX + 12 + "px"; ghost.style.top = ev.clientY + 12 + "px";
      showDrop(zoneAt(ev.clientX, ev.clientY));
    });
    b.addEventListener("pointerup", (ev) => { if (drag && drag.b === b) endDrag(true, ev); });
    b.addEventListener("pointercancel", () => { if (drag && drag.b === b) endDrag(false); });
  }

  /* ----- the phone bar ----- */
  const lowerGroup = () => groupOf(st.phTree, "terminal");
  const lowerActive = () => { const gr = lowerGroup(); return gr ? activeOf(gr) : null; };
  function updateBar() {
    if (!bar) return;
    const narrow = isNarrow();
    bar.hidden = !narrow;
    if (!narrow) return;
    const items = [["editor", PANELS.editor.title], ["terminal", PANELS.terminal.title], ["output", PANELS.output.title]];
    if (vis("debug")) items.push(["debug", PANELS.debug.title]);
    if (vis("history")) items.push(["history", PANELS.history.title]);
    const la = lowerActive();
    const btns = items.map(([id, label]) => {
      const b = mk("button");
      b.type = "button"; b.textContent = label; b.dataset.p = id;
      b.setAttribute("aria-pressed", String(id === "editor" ? st.ph === "focus" : st.ph === "stacked" && la === id));
      b.addEventListener("click", () => phoneShow(id));
      return b;
    });
    const f = mk("button");
    f.type = "button"; f.textContent = window.t("ui.files", "Files"); f.id = "lyBarFiles";
    f.setAttribute("aria-pressed", String(body.classList.contains("fs-open")));
    f.addEventListener("click", () => $("fsBtn").click());
    const had = bar.contains(document.activeElement) ? document.activeElement : null;
    bar.replaceChildren(...btns, f);
    if (had) { const again = had.id === "lyBarFiles" ? f : btns.find((x) => x.dataset.p === had.dataset.p); if (again) again.focus({ preventScroll: true }); }
  }
  function phoneShow(id) {
    delete st.min[id];
    if (id === "editor") st.ph = "focus";
    else { st.ph = "stacked"; const gr = groupOf(st.phTree, id); if (gr) gr.a = id; }
    render(); save();
  }
  function phoneToggle(id, forceFocus) {
    if (forceFocus || (st.ph === "stacked" && lowerActive() === id)) st.ph = "focus"; else phoneShow(id);
    render(); save();
  }

  /* ----- render ----- */
  const SCROLLERS = ".cm-scroller, #out, .dbgBody, #histList, .histMerge, #fsTree, #stdinBox, #pvWrap, #gfxWrap";
  function render(force) {
    const narrow = isNarrow();
    body.classList.toggle("narrow", narrow);
    const t = tree(), sg = (narrow ? "P" : "D") + Object.keys(st.min).join() + sig(t);
    if (force || sg !== lastSig) {
      lastSig = sg;
      const keep = document.activeElement;
      // tabs, close buttons and dividers are rebuilt below: remember which one had the focus
      let again = "", divAt = -1;
      if (keep && root.contains(keep)) {
        if (keep.classList.contains("lyTab")) again = '.lyTab[data-p="' + keep.dataset.p + '"]';
        else if (keep.classList.contains("lyDiv")) divAt = [...root.querySelectorAll(".lyDiv")].indexOf(keep);
        else if (keep.classList.contains("lyX")) again = '.lyTab[aria-selected="true"]';
      }
      const scr = [];
      for (const id of IDS) PANELS[id].el.querySelectorAll(SCROLLERS).forEach((e) => { if (e.scrollTop || e.scrollLeft) scr.push([e, e.scrollTop, e.scrollLeft]); });
      for (const id of IDS) { const p = PANELS[id]; if (p.btns) p.stash.append(...p.btns); }
      const oldMin = PANELS.stdin.el.querySelector(".lyMin");
      if (oldMin) oldMin.remove();
      for (const id of IDS) {
        if (id === "sidebar" && narrow) { $("fsShell").insertBefore(PANELS.sidebar.el, $("main")); continue; }
        park.appendChild(PANELS[id].el);
      }
      const el = buildEl(t);
      root.replaceChildren(el);
      for (const [e, top, left] of scr) { e.scrollTop = top; e.scrollLeft = left; }
      let to = keep && keep !== body && document.contains(keep) ? keep : null;
      if (!to && (again || divAt >= 0)) to = (divAt >= 0 ? root.querySelectorAll(".lyDiv")[divAt] : root.querySelector(again)) || root.querySelector('.lyTab[aria-selected="true"]');
      if (to && to.focus) { try { to.focus({ preventScroll: true }); } catch {} }
      kick();
    }
    updateBar();
    const sel = $("layPreset");
    if (sel) {
      for (const o of sel.options) o.disabled = narrow && o.value !== "focus" && o.value !== "stacked" && o.value !== "custom";
      sel.value = narrow ? st.ph : st.preset;
      $("layHint").textContent = narrow
        ? window.t("layout.hint_phone", "Phone: choose Focus (editor only) or Stacked (editor on top, tabs below). Free docking is for bigger screens.")
        : window.t("layout.hint_desktop", "Drag a panel title onto another panel to dock it. Drag a divider to resize, double-click it to reset.");
    }
  }

  /* ----- presets, reset, toggles ----- */
  function preset(name) {
    if (!PRESETS.includes(name)) return;
    st.min = {};
    if (isNarrow()) {
      if (name === "focus") st.ph = "focus";
      else if (name === "stacked") { st.ph = "stacked"; st.phTree = build("stacked", true); }
      else return;
    } else { st.tree = build(name); st.preset = name; st.pin = false; autoDbg = false; }
    render(true); save();
  }
  function reset() {
    st.tree = build("default"); st.preset = "default"; st.ph = "stacked"; st.phTree = build("stacked", true); st.pin = false; st.min = {}; autoDbg = false;
    render(true); save();
  }
  function showPanel(id) {
    delete st.min[id];
    if (isNarrow()) { phoneShow(id); return; }
    if (!groupOf(st.tree, id)) { insertDefault(id); st.preset = "custom"; }
    groupOf(st.tree, id).a = id;
    if (id === "output") st.pin = true;
    render(); save();
  }
  const isShown = (id) => (isNarrow() ? (st.ph === "stacked" && lowerActive() === id) : !!groupOf(st.tree, id) && vis(id));
  function toggle(id) {
    if (id === "sidebar") { $("fsBtn").click(); return; }
    if (id === "stdin" && !vis("stdin") && groupOf(T(), "stdin")) return;   // this language has no stdin box
    if (isNarrow()) { if (id === "terminal" || id === "output") phoneToggle(id); return; }
    if (isShown(id)) hidePanel(id); else showPanel(id);
  }
  // Phase 4 compatibility: where is the console, and move it to the other side of the editor.
  function dockOf() {
    const t = PANELS.terminal.el, e = PANELS.editor.el;
    if (!root.contains(t) || !root.contains(e)) return "bottom";
    const a = t.getBoundingClientRect(), b = e.getBoundingClientRect();
    return a.left >= b.right - 4 ? "right" : "bottom";
  }
  function toggleDock() {
    if (isNarrow()) return;
    const right = dockOf() === "right";
    const edLeaf = groupOf(st.tree, "editor"), par = parentOf(st.tree, edLeaf);
    const region = par && par.d === "c" && par.c.every((c) => c.t === "g" && c.p.every((p) => p === "editor" || p === "stdin")) ? par : edLeaf;
    if (!groupOf(st.tree, "terminal")) insertDefault("terminal");
    dock("terminal", region, right ? "b" : "r");
    if (groupOf(st.tree, "output")) dock("output", groupOf(st.tree, "terminal"), "t");
    st.preset = "custom"; render(true); save();
  }

  /* ----- History panel: #histDlg keeps its dialog API (open, showModal, close, "close" event) ----- */
  function adoptHistory(el) {
    Object.defineProperty(el, "open", { get: () => el.hasAttribute("open") });
    let opener = null;
    el.showModal = () => {
      if (!el.hasAttribute("open")) opener = document.activeElement;
      el.setAttribute("open", ""); showPanel("history");
    };
    el.show = el.showModal;
    el.close = () => {
      if (!el.hasAttribute("open")) return;
      const had = el.contains(document.activeElement);
      el.removeAttribute("open");
      render();
      if (had) {   // back to where History was opened from
        const to = [opener, tabOf("editor"), bar.querySelector('[data-p="editor"]')].find((x) => x && x !== body && x.isConnected && x.offsetParent);
        if (to) to.focus({ preventScroll: true });
      }
      el.dispatchEvent(new Event("close"));
    };
    return el;
  }

  /* ----- auto-reveal: the debugger, a program asking for input, a preview ----- */
  let autoDbg = false, prevPh = null, lastDbg = false, lastViz = false, lastInput = false;
  function onBody() {
    const dbg = body.classList.contains("debugging"), open = body.classList.contains("fs-open");
    if (dbg !== lastDbg) {
      lastDbg = dbg;
      if (isNarrow()) {
        if (dbg) { prevPh = st.ph; st.ph = "stacked"; const gr = groupOf(st.phTree, "debug"); if (gr) gr.a = "debug"; }
        else if (prevPh) { st.ph = prevPh; prevPh = null; const gr = lowerGroup(); if (gr) gr.a = "terminal"; }
      } else if (dbg) {
        const gr = groupOf(st.tree, "debug");
        if (!gr) { insertDefault("debug"); autoDbg = true; } else gr.a = "debug";
      } else {
        if (autoDbg) { removePanel("debug"); autoDbg = false; }
        const gr = groupOf(st.tree, "terminal");
        if (gr && gr.p.includes("debug")) gr.a = "terminal";
      }
    }
    if (open && !isNarrow() && !groupOf(st.tree, "sidebar")) insertDefault("sidebar");
    render(); save();
  }
  function onInput() {
    const on = $("inputRow").classList.contains("show");
    if (on === lastInput) return;
    lastInput = on;
    if (!on) return;
    delete st.min.terminal;
    if (isNarrow()) { st.ph = "stacked"; const gr = lowerGroup(); if (gr) gr.a = "terminal"; }
    else { if (!groupOf(st.tree, "terminal")) insertDefault("terminal"); groupOf(st.tree, "terminal").a = "terminal"; }
    render();
  }
  function onViz() {
    const v = hasViz();
    if (v === lastViz) return;
    lastViz = v;
    if (v) {
      if (isNarrow()) { /* the bar shows Output; the person taps it */ }
      else {
        if (!groupOf(st.tree, "output") && groupOf(st.tree, "terminal")) insertDefault("output");
        const gr = groupOf(st.tree, "output"); if (gr && gr.p.length > 1) gr.a = "output";
      }
    }
    render();
  }
  const mo = (el, opts, fn) => new MutationObserver(fn).observe(el, opts);
  mo(body, { attributes: true, attributeFilter: ["class"] }, onBody);
  mo(PANELS.stdin.el, { attributes: true, attributeFilter: ["hidden"] }, () => render());
  mo(PANELS.history.el, { attributes: true, attributeFilter: ["open"] }, () => render());
  // new output opens a collapsed terminal, so a run never looks like it did nothing
  mo($("out"), { childList: true }, () => { if ($("out").textContent) setMin("terminal", false); });
  mo($("inputRow"), { attributes: true, attributeFilter: ["class"] }, onInput);
  mo($("pvWrap"), { attributes: true, attributeFilter: ["style"] }, onViz);
  mo($("gfxWrap"), { attributes: true, attributeFilter: ["style"] }, onViz);
  narrowMq.addEventListener("change", () => render(true));

  /* ----- Settings controls ----- */
  const sel = $("layPreset");
  if (sel) sel.addEventListener("change", () => { if (sel.value !== "custom") preset(sel.value); });
  const rb = $("layReset");
  if (rb) rb.addEventListener("click", reset);

  /* ----- first draw, before the first paint ----- */
  lastDbg = body.classList.contains("debugging"); lastViz = hasViz(); lastInput = $("inputRow").classList.contains("show");
  if (!isNarrow() && body.classList.contains("fs-open") && !groupOf(st.tree, "sidebar")) insertDefault("sidebar");
  render(true);
  const ready = () => document.documentElement.classList.add("lyReady");
  document.addEventListener("DOMContentLoaded", () => requestAnimationFrame(() => { render(true); ready(); }));
  setTimeout(ready, 3000);

  window.addEventListener("cronoff-lang", () => render(true));

  window.CronoffLayout = {
    preset, reset, toggle, show: showPanel, hide: hidePanel, dockOf, toggleDock, adoptHistory,
    isNarrow, vis, state: () => JSON.parse(JSON.stringify(st)), render: () => render(true),
    canFree: () => !isNarrow(),
  };
})();
