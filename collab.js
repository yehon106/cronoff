/* Cronoff Phase 6: live pair coding (made by yehon106)
   Share a room link and edit ONE tab together, with both cursors visible.
   - The text is a Yjs document that goes straight between the devices over WebRTC. No Cronoff server, no account, nothing paid.
   - The devices find each other through free public relays (Nostr, MQTT and BitTorrent trackers, all at once) using Trystero.
     The relays only see a hashed room name and an encrypted handshake, never your code.
   - Nothing ever runs by itself: every person presses Run on their own device.
   - Everything the page needs from this file is in window.CronoffLiveHost (index.html); the libraries are in /collab-lib.js,
     loaded only when a live session starts. */
(function () {
  "use strict";
  const H = window.CronoffLiveHost;
  if (!H) return;
  const $ = (id) => document.getElementById(id);
  const APP_ID = "cronoff-live-v1";
  const LIB_URL = "/collab-lib.js";
  const NAME_KEY = "cronoff-live-name";      // the name others see
  const SIGNAL_KEY = "cronoff-live-signal";  // advanced: {"strategy":"mqtt","urls":["wss://my-broker/mqtt"]} (also used by the tests)
  const MAX_CHARS = 400000;                  // the shared text may not grow past this
  const MAX_MSG = 8 * 1024 * 1024;           // one message may not be bigger than this (the full shared text is well under it)
  const HARD_CHARS = MAX_CHARS * 10;         // only a hostile peer gets this far: protect this device
  const MAX_USERS = 8;
  const NORELAY_MS = 12000;                  // no relay answered after this long: say so
  const ALPHA = "abcdefghijklmnopqrstuvwxyz234567";
  const COLORS = ["#e6194b", "#3b8c3a", "#3a6fe0", "#d9730d", "#9b2fb5", "#0a8a8a", "#a8651f", "#c2185b", "#5c6bc0", "#00838f"];
  const LINK_RE = /#live=([a-z2-7]{16})\.([a-z2-7]{16})/i;
  const MSG_SV = 0, MSG_UPDATE = 1, MSG_AWARE = 2;

  let S = null;            // the one live session (one tab at a time), or null
  let libPromise = null;
  let pendingJoin = null;  // a link waiting for the person to press Join

  const rnd = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); let s = ""; for (let i = 0; i < n; i++) s += ALPHA[a[i] & 31]; return s; };
  const cleanName = (s) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
  const validColor = (c) => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : "");
  const myName = () => { try { return cleanName(localStorage.getItem(NAME_KEY)); } catch { return ""; } };
  const saveName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch {} };
  const signalOverride = () => {
    try {
      const o = JSON.parse(localStorage.getItem(SIGNAL_KEY) || "null");
      if (o && ["nostr", "mqtt", "torrent"].includes(o.strategy) && Array.isArray(o.urls) && o.urls.length && o.urls.every((u) => typeof u === "string" && /^wss?:\/\//i.test(u))) return { strategy: o.strategy, urls: o.urls.slice(0, 5) };
    } catch {}
    return null;
  };
  const linkOf = (s) => H.baseUrl() + "#live=" + s.roomId + "." + s.pass;
  const T = () => H.S();

  /* ---------- the libraries (Yjs, y-protocols, Trystero), loaded when first needed ---------- */
  function loadLib() {
    if (window.CronoffCollabLib) return Promise.resolve(window.CronoffCollabLib);
    if (libPromise) return libPromise;
    libPromise = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = LIB_URL;
      el.onload = () => (window.CronoffCollabLib ? resolve(window.CronoffCollabLib) : reject(new Error("collab-lib.js did not define CronoffCollabLib")));
      el.onerror = () => reject(new Error("collab-lib.js could not be loaded"));
      document.head.appendChild(el);
    }).catch((e) => { libPromise = null; throw e; });
    return libPromise;
  }

  /* ---------- messages ---------- */
  const pack = (type, payload) => { const m = new Uint8Array(1 + payload.length); m[0] = type; m.set(payload, 1); return m; };
  // send to everybody, or to everybody except the peer the news came from (so a device that can only reach one other device still gets everything)
  function broadcast(type, payload, exceptKey) {
    if (!S) return;
    const msg = pack(type, payload);
    if (msg.length > MAX_MSG) { H.toast(T().msg_big); return; }
    for (const r of S.rooms) {
      const targets = [...r.peers].filter((id) => r.name + ":" + id !== exceptKey);
      if (!targets.length) continue;
      try { r.act.send(msg, { target: targets }).catch(() => {}); } catch {}
    }
  }
  function sendTo(r, peerId, type, payload) { if (payload.length >= MAX_MSG) { H.toast(T().msg_big); return; } try { r.act.send(pack(type, payload), { target: peerId }).catch(() => {}); } catch {} }

  function onData(r, peerId, raw) {
    if (!S) return;
    let d;
    try { d = raw instanceof Uint8Array ? raw : new Uint8Array(raw); } catch { return; }
    if (d.length < 1) return;
    if (d.length > MAX_MSG) { H.toast(T().msg_big_in); return; }
    const type = d[0], body = d.subarray(1), key = r.name + ":" + peerId, L = S.lib;
    try {
      if (type === MSG_SV) {
        sendTo(r, peerId, MSG_UPDATE, L.Y.encodeStateAsUpdate(S.ydoc, body));
      } else if (type === MSG_UPDATE) {
        L.Y.applyUpdate(S.ydoc, body, { remote: true, key });
        S.synced = true;
        if (S.ytext.length > HARD_CHARS) fail(T().err_big);
      } else if (type === MSG_AWARE) {
        L.awareness.applyAwarenessUpdate(S.aw, body, { remote: true, key });
      }
    } catch (e) { console.warn("live: ignored a bad message", e); }
  }

  /* ---------- the editor side: our text <-> the Yjs text ---------- */
  function editorsOfTab() { return H.editors().filter((e) => S && e.id === S.fid); }

  // Stops typing / paste / drop that would pass the cap BEFORE it reaches the editor, so nothing is ever sent.
  function capFilter(tr) {
    if (!S || !tr.docChanged || tr.annotation(S.REMOTE) || !tr.isUserEvent("input")) return tr;
    const len = tr.newDoc.length;
    if (len <= MAX_CHARS || len <= tr.startState.doc.length || tr.startState.doc.toString() !== S.ytext.toString()) return tr;
    H.toast(T().paste_big(MAX_CHARS));
    return [];
  }

  function localChanges(changes) {   // a CodeMirror ChangeSet made by this person -> the shared text
    let grow = 0;
    changes.iterChanges((fromA, toA, fromB, toB, ins) => { grow += ins.length - (toA - fromA); });
    if (grow > 0 && S.ytext.length + grow > MAX_CHARS) return;   // tick() keeps the full text in a new tab
    S.ydoc.transact(() => {
      let off = 0;
      changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        const del = toA - fromA;
        if (del) S.ytext.delete(fromA + off, del);
        if (inserted.length) S.ytext.insert(fromA + off, inserted.toString());
        off += inserted.length - del;
      });
    }, S.LOCAL);
  }

  function onViewUpdate(u) {
    if (!S) return;
    const hit = H.editors().find((e) => e.ed.view === u.view);
    if (!hit || hit.id !== S.fid) return;
    if (u.docChanged) for (const tr of u.transactions) if (tr.docChanged && !tr.annotation(S.REMOTE)) localChanges(tr.changes);
    if ((u.docChanged || u.selectionSet || u.focusChanged) && u.view.hasFocus) sendCursor(u.view);
  }

  function sendCursor(view) {
    clearTimeout(S.curT);
    S.curT = setTimeout(() => {
      if (!S) return;
      try {
        const Y = S.lib.Y, m = view.state.selection.main, rel = (i) => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(S.ytext, Math.min(i, S.ytext.length)));
        S.aw.setLocalStateField("cursor", { a: rel(m.anchor), h: rel(m.head) });
      } catch {}
    }, 40);
  }

  function applyRemoteDelta(delta) {   // the shared text changed because of someone else: change our editors the same way
    const changes = [];
    let pos = 0;
    for (const op of delta) {
      if (op.retain) pos += op.retain;
      else if (op.delete) { changes.push({ from: pos, to: pos + op.delete }); pos += op.delete; }
      else if (typeof op.insert === "string") changes.push({ from: pos, insert: op.insert });
    }
    const text = S.ytext.toString();
    for (const { ed } of editorsOfTab()) {
      const view = ed.view;
      try {
        if (changes.length) ed.liveApply(changes, S.REMOTE);
        if (view.state.doc.length !== text.length || view.state.doc.toString() !== text) ed.liveApply([{ from: 0, to: view.state.doc.length, insert: text }], S.REMOTE);   // never let the two drift apart
      } catch (e) {
        try { ed.liveApply([{ from: 0, to: view.state.doc.length, insert: text }], S.REMOTE); } catch (e2) { console.error(e2); }
      }
    }
    H.setCode(S.fid, text);
    paintCursors();
  }

  function paintCursors() {
    if (!S) return;
    const C = window.CM, Y = S.lib.Y, ranges = [];
    const eds = editorsOfTab();
    S.aw.getStates().forEach((st, cid) => {
      if (cid === S.aw.clientID || !st || !st.cursor) return;
      const u = peerInfo(cid, st);
      const absOf = (j) => { try { const a = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(j), S.ydoc); return a && a.type === S.ytext ? a.index : null; } catch { return null; } };
      const head = absOf(st.cursor.h), anchor = absOf(st.cursor.a);
      if (head == null) return;
      ranges.push({ head, anchor: anchor == null ? head : anchor, u });
    });
    for (const { ed } of eds) {
      const doc = ed.view.state.doc, len = doc.length, list = [];
      for (const r of ranges) {
        const attrs = { style: "--rc:" + r.u.color, "data-name": r.u.name };
        const head = Math.min(r.head, len), anchor = Math.min(r.anchor, len);
        if (anchor !== head) list.push(C.Decoration.mark({ class: "cm-rsel", attributes: { style: "--rc:" + r.u.color } }).range(Math.min(anchor, head), Math.max(anchor, head)));
        const hi = (p) => { const c = doc.sliceString(p, p + 1).charCodeAt(0); return c >= 0xd800 && c <= 0xdbff ? p + 2 : p + 1; };   // do not cut an emoji in half
        const lo = (p) => { const c = doc.sliceString(p - 1, p).charCodeAt(0); return c >= 0xdc00 && c <= 0xdfff && p >= 2 ? p - 2 : p - 1; };
        const after = head < len ? doc.sliceString(head, head + 1) : "\n", before = head > 0 ? doc.sliceString(head - 1, head) : "\n";
        if (after !== "\n") list.push(C.Decoration.mark({ class: "cm-rc", attributes: attrs }).range(head, Math.min(hi(head), len)));
        else if (before !== "\n") list.push(C.Decoration.mark({ class: "cm-rc cm-rc-end", attributes: attrs }).range(Math.max(lo(head), 0), head));
        else list.push(C.Decoration.line({ class: "cm-rcl", attributes: attrs }).range(doc.lineAt(head).from));
      }
      try { ed.view.dispatch({ effects: S.eff.of(C.Decoration.set(list, true)) }); } catch (e) { console.warn("live: could not draw cursors", e); }
    }
  }

  /* ---------- people ---------- */
  function peerInfo(cid, st) {
    const u = st && st.user && typeof st.user === "object" ? st.user : {};
    return { id: cid, name: cleanName(u.name) || T().guest(cid % 100), color: validColor(u.color) || COLORS[cid % COLORS.length] };
  }
  function people() {
    const out = [];
    S.aw.getStates().forEach((st, cid) => { if (st && st.user) out.push(Object.assign(peerInfo(cid, st), { me: cid === S.aw.clientID })); });
    out.sort((a, b) => (a.me ? -1 : b.me ? 1 : a.id - b.id));
    return out;
  }
  const remoteCount = () => people().filter((p) => !p.me).length;

  /* ---------- the session ---------- */
  async function begin(role, roomId, pass, name, silentDlg) {
    const t = T();
    if (S) return say(t.err_busy, true);
    if (!navigator.onLine) return say(t.err_offline_start, true);
    if (typeof RTCPeerConnection !== "function" || !window.crypto || !crypto.subtle) return say(t.err_nowebrtc, true);
    let L;
    say(t.connecting, false);
    try { L = await loadLib(); } catch (e) { console.warn(e); return say(t.err_lib, true); }
    if (S) return say(t.err_busy, true);
    const C = window.CM, Y = L.Y;
    let fid, code = "", tabName = "";
    if (role === "host") {
      const f = H.active();
      if (!f) return;
      if (f.ro) return say(t.err_ro, true);
      if (f.code.length > MAX_CHARS) return say(t.err_big, true);
      fid = f.id; code = f.code; tabName = f.name;
    } else {
      fid = H.newTab("live.py", "");
      if (!fid) return say(t.err_tabs, true);
    }
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText("code"), ymeta = ydoc.getMap("meta");
    const LOCAL = { local: true };
    if (role === "host") ydoc.transact(() => { if (code) ytext.insert(0, code); ymeta.set("name", tabName); }, LOCAL);
    const aw = new L.awareness.Awareness(ydoc);
    const REMOTE = C.Annotation.define(), eff = C.StateEffect.define();
    const field = C.StateField.define({
      create: () => C.Decoration.none,
      update(v, tr) { v = v.map(tr.changes); for (const e of tr.effects) if (e.is(eff)) v = e.value; return v; },
      provide: (f) => C.EditorView.decorations.from(f),
    });
    const ext = [field, C.EditorState.transactionFilter.of(capFilter), C.EditorView.updateListener.of(onViewUpdate)];
    const nm = cleanName(name) || myName() || t.guest(aw.clientID % 100);
    aw.setLocalStateField("user", { name: nm, color: COLORS[aw.clientID % COLORS.length] });
    S = { role, roomId, pass, fid, lib: L, ydoc, ytext, ymeta, aw, LOCAL, REMOTE, eff, ext, rooms: [], state: "connecting", t0: Date.now(), synced: role === "host", mis: 0, relays: { open: 0, total: 0 }, peerFail: false, known: new Map(), curT: 0, err: "" };
    const me = S;

    ytext.observe((ev, tr) => {
      if (!S || S !== me || tr.origin === LOCAL) return;
      applyRemoteDelta(ev.delta);
    });
    ymeta.observe(() => { if (S === me && role === "guest" && !me.named) { const n = ymeta.get("name"); if (typeof n === "string" && n) { me.named = true; H.renameTab(fid, n); } } });
    ydoc.on("update", (u, origin) => { if (S !== me) return; if (origin && origin.remote) broadcast(MSG_UPDATE, u, origin.key); else broadcast(MSG_UPDATE, u); });
    aw.on("update", ({ added, updated, removed }, origin) => {
      if (S !== me) return;
      const ids = added.concat(updated, removed);
      if (!ids.length) return;
      const bytes = L.awareness.encodeAwarenessUpdate(aw, ids);
      if (origin && origin.remote) broadcast(MSG_AWARE, bytes, origin.key); else broadcast(MSG_AWARE, bytes);
    });
    aw.on("change", ({ added, removed }) => {
      if (S !== me) return;
      const st = aw.getStates();
      for (const id of added) if (id !== aw.clientID) { const p = peerInfo(id, st.get(id)); me.known.set(id, p.name); if (me.announced) H.toast(T().joined(p.name)); }
      for (const id of removed) if (me.known.has(id)) { H.toast(T().left(me.known.get(id))); me.known.delete(id); }
      me.announced = true;
      paintCursors(); render();
    });
    me.announced = true;

    H.setLiveExt(ext);   // the editors now send our edits to the shared text and draw the other cursors
    if (role === "guest") { H.renderTabs(); }

    if (!joinRooms(me)) { fail(t.err_relays); return; }

    me.timer = setInterval(tick, 1000);
    tick();
    if (role === "host") { H.renderTabs(); }
    paintCursors();
    if (role === "host") openDlg("run"); else if ($("liveDlg").open) $("liveDlg").close();   // the host sees the link; the guest goes straight to the code
    render();
  }

  // Join the free relays: all strategies at once, so both sides always find a common one (no need to agree on which).
  function joinRooms(me) {
    const L = me.lib, Y = L.Y, ydoc = me.ydoc, aw = me.aw;
    const ov = signalOverride(), names = ov ? [ov.strategy] : ["nostr", "mqtt", "torrent"];
    for (const name2 of names) {
      try {
        const lib = L.strategies[name2];
        const cfg = { appId: APP_ID, password: me.pass, identity: "none", maxUsers: MAX_USERS, relayConfig: { warnOnRelayFailure: false } };
        if (ov) cfg.relayConfig.urls = ov.urls;
        const room = lib.joinRoom(cfg, me.roomId);
        const act = room.makeAction("y");
        const r = { name: name2, lib, room, act, peers: new Set() };
        act.onMessage((d, ctx) => onData(r, ctx.peerId, d));
        room.onPeerJoin(({ peerId }) => {
          if (S !== me) return;
          r.peers.add(peerId);
          me.peerFail = false;
          sendTo(r, peerId, MSG_SV, Y.encodeStateVector(ydoc));
          sendTo(r, peerId, MSG_AWARE, L.awareness.encodeAwarenessUpdate(aw, [aw.clientID]));
        });
        room.onPeerLeave(({ peerId }) => { r.peers.delete(peerId); });
        room.onError((e) => {
          if (S !== me || !e) return;
          if (e.code === "peer-connect-failed") { me.peerFail = true; render(); }
          else if (e.code === "room-full") fail(T().err_full);
        });
        me.rooms.push(r);
      } catch (e) { console.warn("live: relay strategy " + name2 + " did not start", e); }
    }
    return me.rooms.length;
  }
  // The connection to the relays can go stale (phone asleep, network change). Start the relay part again; the text and the people stay.
  function rejoin() {
    if (!S) return;
    const me = S;
    for (const r of me.rooms) { try { r.room.leave(); } catch {} }
    me.rooms = [];
    me.lastRejoin = Date.now();
    if (!joinRooms(me)) fail(T().err_relays);
  }

  function tick() {
    if (!S) return;
    const f = H.find(S.fid);
    if (!f) { leave({ silent: true }); return; }
    // keep the shared text equal to what is on screen, even after changes that do not come from typing (History restore, Format, replace in all tabs)
    const eds = editorsOfTab(), cur = eds.length ? eds[0].ed.value : f.code, y = S.ytext.toString();
    if (cur !== y) {
      if (++S.mis >= 2) {
        S.mis = 0;
        if (cur.length > MAX_CHARS && cur.length > y.length) { keepOver(y, cur); return; }
        pushDiff(y, cur);
      }
    } else {
      S.mis = 0;
      if (f.code !== y) H.setCode(S.fid, y);
    }
    if (!eds.length && !S.away) { S.away = true; try { S.aw.setLocalStateField("cursor", null); } catch {} }
    if (eds.length) S.away = false;
    let open = 0, total = 0;
    for (const r of S.rooms) { try { for (const ws of Object.values(r.lib.getRelaySockets())) { total++; if (ws.readyState === 1) open++; } } catch {} }
    S.relays = { open, total };
    if (navigator.onLine && remoteCount() === 0 && Date.now() - (S.lastRejoin || S.t0) > 30000) rejoin();
    render();
  }

  // The text grew past the cap without typing (Format, History, replace all): keep it in its own tab, show the shared text again.
  function keepOver(shared, full) {
    const me = S;
    if (!H.newTab("too_big.txt", full)) { leave({ silent: true }); H.toast(T().err_tabs); return; }
    H.setCode(me.fid, shared);
    H.toast(T().over_copy(MAX_CHARS));
  }

  function pushDiff(oldT, newT) {
    let a = 0;
    const max = Math.min(oldT.length, newT.length);
    while (a < max && oldT.charCodeAt(a) === newT.charCodeAt(a)) a++;
    let b = 0;
    while (b < max - a && oldT.charCodeAt(oldT.length - 1 - b) === newT.charCodeAt(newT.length - 1 - b)) b++;
    S.ydoc.transact(() => {
      if (oldT.length - a - b > 0) S.ytext.delete(a, oldT.length - a - b);
      if (newT.length - a - b > 0) S.ytext.insert(a, newT.slice(a, newT.length - b));
    }, S.LOCAL);
  }

  function fail(msg) {   // the session cannot go on: stop, keep the text in the tab, say why
    const had = !!S;
    leave({ silent: true });
    say(msg, true);
    if (had) H.toast(msg);
  }

  function leave(opts) {
    if (!S) return;
    const s = S;
    S = null;
    clearInterval(s.timer); clearTimeout(s.curT);
    try { H.setLiveExt([]); } catch {}
    for (const r of s.rooms) { try { r.room.leave(); } catch {} }
    try { s.aw.destroy(); } catch {}
    try { s.ydoc.destroy(); } catch {}
    H.renderTabs();
    render();
    if (!(opts && opts.silent)) H.toast(T().left_you);
  }

  /* ---------- the bar above the tabs and the dialog ---------- */
  function stateText() {
    const t = T();
    if (!S) return { kind: "", text: "" };
    if (!navigator.onLine) return { kind: "warn", text: t.s_offline };
    const n = remoteCount();
    if (n > 0) return { kind: "ok", text: t.s_people(n + 1) };
    if (S.relays.open === 0 && Date.now() - S.t0 > NORELAY_MS) return { kind: "err", text: t.err_relays };
    if (S.peerFail) return { kind: "warn", text: t.err_peer };
    if (S.relays.open === 0) return { kind: "", text: t.connecting };
    return { kind: "", text: S.role === "host" ? t.s_waiting_host : t.s_waiting_guest };
  }
  let sig = "";
  function render() {
    const bar = $("liveBar");
    if (!bar) return;
    const t = T(), st = stateText();
    const list = S ? people() : [];
    const key = [!!S, st.kind, st.text, list.map((p) => p.id + p.name + p.color).join(","), S && S.relays.open, S && S.relays.total, S && S.fid].join("|");
    if (key === sig) return;
    sig = key;
    bar.hidden = !S;
    bar.dataset.kind = st.kind;
    $("liveMsg").textContent = st.text;
    const box = $("livePeople");
    box.textContent = "";
    for (const p of list) {
      const chip = document.createElement("span");
      chip.className = "liveChip";
      chip.style.setProperty("--rc", p.color);
      chip.title = p.me ? t.you : p.name;
      const dot = document.createElement("i"); dot.setAttribute("aria-hidden", "true");
      chip.appendChild(dot);
      chip.appendChild(document.createTextNode(p.me ? t.you + " (" + p.name + ")" : p.name));
      box.appendChild(chip);
    }
    // the dialog's running view
    if ($("lvRun")) {
      $("lvLink").value = S ? linkOf(S) : "";
      $("lvRelays").textContent = S ? t.relays(S.relays.open) : "";
      $("lvStatus").textContent = S ? st.text : $("lvStatus").textContent;
    }
    H.renderTabs();
  }

  let dlgMsg = "", dlgErr = false;
  function say(text, isErr) {   // a line of status inside the dialog (and a toast when the dialog is closed)
    dlgMsg = text; dlgErr = !!isErr;
    const el = $("lvStatus");
    if (el) { el.textContent = text; el.dataset.kind = isErr ? "err" : ""; }
    const dlg = $("liveDlg");
    if (isErr && dlg && !dlg.open) H.toast(text);
  }

  function openDlg(view) {
    const dlg = $("liveDlg");
    if (!dlg) return;
    const v = S ? "run" : view === "join" && pendingJoin ? "join" : "start";
    $("lvStart").hidden = v !== "start";
    $("lvJoin").hidden = v !== "join";
    $("lvRun").hidden = v !== "run";
    for (const id of ["lvName", "lvName2"]) $(id).value = myName();
    if (v !== "run") { $("lvStatus").textContent = ""; $("lvStatus").dataset.kind = ""; }
    if (S) { $("lvLink").value = linkOf(S); $("lvStatus").textContent = stateText().text; }
    if (!dlg.open) dlg.showModal();
    sig = ""; render();
  }

  async function copyText(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch {}
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    ($("liveDlg").open ? $("liveDlg") : document.body).appendChild(ta);
    ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    ta.remove();
    return ok;
  }
  async function copyLink() {
    if (!S) return;
    const link = linkOf(S);
    if (await copyText(link)) { H.toast(T().copied); return; }
    const dlg = $("liveDlg");
    if (!dlg.open) openDlg("run");
    const u = $("lvLink"); u.focus(); u.select();
    say(T().copy_blocked, false);
  }

  function parseLink(text) {
    const m = LINK_RE.exec(String(text || ""));
    return m ? { roomId: m[1].toLowerCase(), pass: m[2].toLowerCase() } : null;
  }
  function clearHash() { if (LINK_RE.test(location.hash)) { try { history.replaceState(null, "", location.pathname + location.search); } catch {} } }
  function fromHash() {
    const p = parseLink(location.hash);
    if (!p) { if (/^#live=/i.test(location.hash)) { say(T().err_link, true); clearHash(); } return; }
    clearHash();
    if (S) { if (S.roomId === p.roomId) { openDlg("run"); return; } H.toast(T().err_busy); return; }
    pendingJoin = p;
    openDlg("join");
  }

  function wire() {
    $("lvClose").addEventListener("click", () => $("liveDlg").close());
    $("lvClose3").addEventListener("click", () => $("liveDlg").close());
    $("lvGo").addEventListener("click", () => { const n = cleanName($("lvName").value); saveName(n); begin("host", rnd(16), rnd(16), n); });
    $("lvJoinGo").addEventListener("click", () => {
      const p = pendingJoin;
      if (!p) return;
      const n = cleanName($("lvName2").value); saveName(n);
      pendingJoin = null;
      begin("guest", p.roomId, p.pass, n);
    });
    $("lvJoinCancel").addEventListener("click", () => { pendingJoin = null; $("liveDlg").close(); });
    $("lvPasteGo").addEventListener("click", () => {
      const p = parseLink($("lvPaste").value);
      if (!p) { say(T().err_link, true); return; }
      pendingJoin = p; $("lvPaste").value = "";
      openDlg("join");
    });
    $("lvCopy").addEventListener("click", copyLink);
    $("lvLeave").addEventListener("click", () => { $("liveDlg").close(); leave(); });
    $("liveCopy").addEventListener("click", copyLink);
    $("liveLeave").addEventListener("click", () => leave());
    $("liveDlg").addEventListener("click", (e) => { const r = $("liveDlg").getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $("liveDlg").close(); });
    $("liveDlg").addEventListener("close", () => { if (!S) pendingJoin = null; });
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("online", () => { sig = ""; render(); if (S && remoteCount() === 0) rejoin(); });
    window.addEventListener("offline", () => { sig = ""; render(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && S && remoteCount() === 0 && navigator.onLine) rejoin(); });
    setTimeout(fromHash, 0);
  }

  window.CronoffLive = {
    open: () => openDlg("start"),
    leave: () => leave(),
    isLive: (id) => !!S && S.fid === id,
    active: () => !!S,
    tabClosing: (id) => { if (S && S.fid === id) leave({ silent: true }); },
    _t: { state: () => S && { id: S.roomId + "." + S.pass, rooms: S.rooms.map((r) => [r.name, r.peers.size]), state: stateText(), people: people().map((p) => p.name), synced: S.synced, relays: S.relays, text: S.ytext.toString() } },
  };
  wire();
})();
