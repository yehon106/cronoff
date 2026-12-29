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
  const LIB_URL = new URL("collab-lib.js", (document.currentScript && document.currentScript.src) || location.href).href;
  const LIB_VERSION = "1";                   // must match window.CronoffCollabLib.version (vendor/collab/entry.src.js)
  const LIB_WAIT_MS = 30000;
  const NAME_KEY = "cronoff-live-name";      // the name others see
  const SIGNAL_KEY = "cronoff-live-signal";  // advanced: {"strategy":"mqtt","urls":["wss://my-broker/mqtt"]} (also used by the tests)
  const MAX_CHARS = 400000;                  // the shared text may not grow past this
  const MAX_MSG = 8 * 1024 * 1024;           // one message may not be bigger than this (the full shared text is well under it)
  const HARD_CHARS = MAX_CHARS * 10;         // only a hostile peer gets this far: protect this device
  const MAX_USERS = 8;
  const NORELAY_MS = 12000;                  // no relay answered after this long: say so
  // a number a test can set in localStorage (milliseconds or a count); ignored unless it is a positive whole number
  const knob = (k, d) => { try { const n = +localStorage.getItem(k); return Number.isInteger(n) && n > 0 ? n : d; } catch { return d; } };
  const JOIN_MS = () => knob("cronoff-live-timeout", 30000);       // a guest who reaches nobody for this long is told why
  const MAX_PEOPLE = () => Math.min(MAX_USERS, knob("cronoff-live-max", MAX_USERS));
  // free STUN only (no TURN): these replace the library's default list, so its servers are kept here too
  const ICE = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun.cloudflare.com:3478", "stun:stun.nextcloud.com:443", "stun:global.stun.twilio.com:3478"].map((urls) => ({ urls }));
  // flood limit per connection: a burst, then a steady rate
  const MSG_BURST = 600, MSG_RATE = 120, BYTE_BURST = 4 * MAX_MSG, BYTE_RATE = 2 * 1024 * 1024, FLOOD_DROPS = 3000;
  const ALPHA = "abcdefghijklmnopqrstuvwxyz234567";
  const COLORS = ["#e6194b", "#3b8c3a", "#3a6fe0", "#d9730d", "#9b2fb5", "#0a8a8a", "#a8651f", "#c2185b", "#5c6bc0", "#00838f"];
  const LINK_RE = /^#live=([a-z2-7]{16})\.([a-z2-7]{16})\.([a-z2-7]{26})$/i;   // room, password, host key fingerprint
  const MSG_SV = 0, MSG_UPDATE = 1, MSG_AWARE = 2, MSG_HELLO = 3, MSG_FULL = 4, MSG_ROOM = 5, MSG_SIGNED = 6;
  const SIG = { name: "ECDSA", hash: "SHA-256" }, CURVE = { name: "ECDSA", namedCurve: "P-256" };
  const HOST_KEY = "cronoff-live-host";        // the hosted session, kept so a reload can rejoin it
  const REJOIN_MS = 12 * 60 * 60 * 1000;

  let S = null;            // the one live session (one tab at a time), or null
  let libPromise = null;
  let pendingJoin = null;  // a link waiting for the person to press Join
  let waiting = null;      // set while the library loads, so it can be cancelled

  const rnd = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); let s = ""; for (let i = 0; i < n; i++) s += ALPHA[a[i] & 31]; return s; };
  // no control, bidi-override or invisible characters (they can make one name look like another); cut by whole characters
  const cleanName = (s) => Array.from(String(s == null ? "" : s).normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f<>\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim()).slice(0, 24).join("").trim();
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
  const linkOf = (s) => H.baseUrl() + "#live=" + s.roomId + "." + s.pass + "." + s.fp;
  const T = () => H.S();

  /* ---------- room rules (view only, end time) and host rejoin ---------- */
  const locked = () => !!S && S.role === "guest" && S.ro;
  const roomInfo = (closed) => new TextEncoder().encode(JSON.stringify({ ro: S.ro, left: S.end ? Math.max(1, S.end - Date.now()) : 0, closed: !!closed }));
  const forgetHost = () => { try { localStorage.removeItem(HOST_KEY); } catch {} };
  function savedHost() {
    try {
      const o = JSON.parse(localStorage.getItem(HOST_KEY) || "null");
      if (o && Date.now() - o.at < REJOIN_MS && (!o.end || Date.now() < o.end) && H.find(o.fid) && o.key && parseLink("#live=" + o.roomId + "." + o.pass + "." + o.fp)) return o;
      if (o) forgetHost();
    } catch {}
    return null;
  }
  // the whole Yjs state is kept, not only the text: a fresh document would double the text for guests who stayed
  function saveHost() {
    if (!S || S.role !== "host") return;
    const text = S.ytext.toString();
    if (text === S.savedText && Date.now() - S.savedAt < 60000) return;
    try {
      const u = S.lib.Y.encodeStateAsUpdate(S.ydoc);
      let bin = "";
      for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
      localStorage.setItem(HOST_KEY, JSON.stringify({ roomId: S.roomId, pass: S.pass, fp: S.fp, key: S.jwk, fid: S.fid, ro: S.ro, end: S.end, at: Date.now(), doc: btoa(bin) }));
      S.savedText = text; S.savedAt = Date.now();
    } catch { forgetHost(); }   // storage full: no rejoin, never an old copy
  }
  function endSession(key) {   // closed by the host or out of time: the text stays in the tab
    if (!S) return;
    if (S.role === "host") broadcast(MSG_ROOM, roomInfo(true));
    leave({ silent: true });
    if ($("liveDlg").open) $("liveDlg").close();
    H.toast(note(key));
  }
  // another browser tab of this app may still be hosting it
  async function hostedElsewhere() {
    try { return (await navigator.locks.query()).held.some((l) => l.name === HOST_KEY); } catch { return false; }
  }
  async function resumeHost() {
    const o = savedHost();
    if (!o || (await hostedElsewhere())) { forgetBox(); return say(note("gone"), true); }
    await begin("host", o.roomId, o.pass, myName(), { resume: o });
  }
  function forgetBox() { $("lvBackRow").style.display = "none"; }

  /* ---------- the libraries (Yjs, y-protocols, Trystero), loaded when first needed ---------- */
  function loadLib() {
    if (libPromise) return libPromise;
    const ok = (l) => l && l.version === LIB_VERSION && l.Y && l.awareness && l.strategies;
    libPromise = new Promise((resolve, reject) => {
      if (ok(window.CronoffCollabLib)) return resolve(window.CronoffCollabLib);
      const el = document.createElement("script");
      const bad = (why) => { clearTimeout(timer); el.remove(); delete window.CronoffCollabLib; reject(new Error(why)); };
      const timer = setTimeout(() => bad("collab-lib.js took too long"), LIB_WAIT_MS);
      el.src = LIB_URL;
      el.onload = () => { clearTimeout(timer); ok(window.CronoffCollabLib) ? resolve(window.CronoffCollabLib) : bad("collab-lib.js is the wrong version"); };
      el.onerror = () => bad("collab-lib.js could not be loaded");
      document.head.appendChild(el);
    }).catch((e) => { libPromise = null; throw e; });
    return libPromise;
  }

  /* ---------- proof of the host ----------
     Everyone in a room knows the room name and password, so neither can prove who the host is. The host has a key pair
     of its own; the link carries the fingerprint of the public key, and every host order is signed with the private one. */
  const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
  async function fingerprint(pub) { const h = new Uint8Array(await crypto.subtle.digest("SHA-256", pub)); let s = ""; for (let i = 0; i < 26; i++) s += ALPHA[h[i] & 31]; return s; }
  async function hostKeys(saved) {
    const k = saved || (await crypto.subtle.exportKey("jwk", (await crypto.subtle.generateKey(CURVE, true, ["sign", "verify"])).privateKey));
    const priv = await crypto.subtle.importKey("jwk", k, CURVE, false, ["sign"]);
    const pub = new Uint8Array(await crypto.subtle.exportKey("raw", await crypto.subtle.importKey("jwk", { kty: k.kty, crv: k.crv, x: k.x, y: k.y }, CURVE, true, ["verify"])));
    return { jwk: k, priv, pub, fp: await fingerprint(pub) };
  }
  // public key (65) | signature (64) | counter (8) | type (1) | payload
  async function seal(s, type, payload, seq) {
    const head = new Uint8Array(9); new DataView(head.buffer).setFloat64(0, seq); head[8] = type;
    const body = join(head, payload);
    const sig = new Uint8Array(await crypto.subtle.sign(SIG, s.keys.priv, join(new TextEncoder().encode(s.roomId), body)));
    return pack(MSG_SIGNED, join(s.keys.pub, sig, body));
  }
  async function unseal(s, m) {
    if (m.length < 138) return null;
    const pub = m.slice(0, 65), sig = m.slice(65, 129), body = m.slice(129);
    if ((await fingerprint(pub)) !== s.fp) return null;
    const key = await crypto.subtle.importKey("raw", pub, CURVE, false, ["verify"]);
    if (!(await crypto.subtle.verify(SIG, key, sig, join(new TextEncoder().encode(s.roomId), body)))) return null;
    return { seq: new DataView(body.buffer).getFloat64(0), type: body[8], payload: body.subarray(9) };
  }
  // Sends one message. The host's messages leave through one queue, so signing never changes their order.
  function post(type, payload, send) {
    const s = S;
    if (s.role !== "host") return send(pack(type, payload));
    const signed = type === MSG_ROOM || type === MSG_FULL || (type === MSG_UPDATE && s.ro);
    const seq = signed ? (s.seq = Math.max(Date.now(), s.seq + 1)) : 0;
    const copy = payload.slice();
    s.out = s.out.then(async () => send(signed ? await seal(s, type, copy, seq) : pack(type, copy))).catch((e) => console.warn(e));
  }

  /* ---------- messages ---------- */
  const pack = (type, payload) => { const m = new Uint8Array(1 + payload.length); m[0] = type; m.set(payload, 1); return m; };
  /* One person can be reachable over all three relay kinds. Every connection says hello with that device's secret nonce,
     so each message goes to each PERSON once, and nobody can speak as somebody else. */
  const linkKey = (r, peerId) => r.name + ":" + peerId;
  function eachLink() { const out = []; for (const r of S.rooms) for (const id of r.peers) out.push({ r, id, key: linkKey(r, id) }); return out; }
  // send to every person once, except the person the news came from (so a device that can only reach one other device still gets the text)
  function broadcast(type, payload, exceptKey) {
    if (!S) return;
    if (payload.length + 139 > MAX_MSG) { H.toast(T().msg_big); return; }
    const except = exceptKey && S.links.get(exceptKey), done = new Set(), byRoom = new Map();
    for (const l of eachLink()) {
      const p = S.links.get(l.key), who = (p && p.nonce) || l.key;
      if (l.key === exceptKey || (except && except.nonce === who) || S.refused.has(who) || done.has(who)) continue;
      done.add(who);
      if (!byRoom.has(l.r)) byRoom.set(l.r, []);
      byRoom.get(l.r).push(l.id);
    }
    post(type, payload, (msg) => { for (const [r, target] of byRoom) { try { r.act.send(msg, { target }).catch(() => {}); } catch {} } });
  }
  function sendTo(r, peerId, type, payload) { if (payload.length + 139 > MAX_MSG) { H.toast(T().msg_big); return; } post(type, payload, (msg) => { try { r.act.send(msg, { target: peerId }).catch(() => {}); } catch {} }); }
  const ownAware = () => S.lib.awareness.encodeAwarenessUpdate(S.aw, [S.aw.clientID]);
  function hello(r, peerId) { sendTo(r, peerId, MSG_HELLO, new TextEncoder().encode(JSON.stringify({ n: S.nonce, c: S.aw.clientID, h: S.role === "host" }))); }
  function greet(r, peerId) { S.aw.setLocalState(S.aw.getLocalState()); sendTo(r, peerId, MSG_SV, S.lib.Y.encodeStateVector(S.ydoc)); sendTo(r, peerId, MSG_AWARE, ownAware()); }

  // a connection tells who it is. Returns false when that person may not join this device.
  function claim(r, peerId, nonce, cid, isHost) {
    const key = linkKey(r, peerId);
    if (S.links.has(key)) return !S.refused.has(S.links.get(key).nonce);
    if (cid === S.aw.clientID) return false;
    let known = false;
    for (const p of S.links.values()) { if (p.nonce === nonce) known = true; else if (p.cid === cid) return false; }
    if (!known && !S.refused.has(nonce)) {
      const people = new Set([...S.links.values()].map((p) => p.nonce).filter((n) => !S.refused.has(n)));
      if (people.size >= MAX_PEOPLE() - 1) S.refused.add(nonce);
    }
    S.links.set(key, { nonce, cid, host: !!isHost });
    if (S.refused.has(nonce)) { if (S.role === "host") sendTo(r, peerId, MSG_FULL, new TextEncoder().encode(nonce)); return false; }
    if (S.role === "host") sendTo(r, peerId, MSG_ROOM, roomInfo());   // before any text
    if (!known) greet(r, peerId);
    return true;
  }

  function dropLink(r, peerId) {
    if (!S) return;
    const key = linkKey(r, peerId), p = S.links.get(key);
    r.peers.delete(peerId); S.links.delete(key); S.buckets.delete(key);
    if (!p) return;
    const other = eachLink().find((l) => (S.links.get(l.key) || {}).nonce === p.nonce);
    if (other) greet(other.r, other.id);   // the same person is still here over another relay: catch up on anything lost
    else { S.refused.delete(p.nonce); S.lib.awareness.removeAwarenessStates(S.aw, [p.cid], "gone"); }   // gone at once, no ghost cursor
  }

  // flood protection: false = drop this message. What was dropped is asked for again later (tick).
  function allowed(key, size) {
    const now = Date.now();
    let b = S.buckets.get(key);
    if (!b) S.buckets.set(key, (b = { n: MSG_BURST, bytes: BYTE_BURST, t: now, drops: 0 }));
    const dt = (now - b.t) / 1000;
    b.t = now; b.n = Math.min(MSG_BURST, b.n + dt * MSG_RATE); b.bytes = Math.min(BYTE_BURST, b.bytes + dt * BYTE_RATE);
    if (b.n >= 1 && b.bytes >= size) { b.n -= 1; b.bytes -= size; return true; }
    S.resync = true;
    if (++b.drops === FLOOD_DROPS) { const p = S.links.get(key); if (p) { S.refused.add(p.nonce); S.lib.awareness.removeAwarenessStates(S.aw, [p.cid], "gone"); H.toast(T().err_flood); } }
    return false;
  }

  // awareness is taken only from its owner, one person per connection: no invented people
  function awarenessOwner(body) {
    const dec = S.lib.decoding.createDecoder(body);
    if (S.lib.decoding.readVarUint(dec) !== 1) return null;
    return S.lib.decoding.readVarUint(dec);
  }

  function onData(r, peerId, raw) {
    if (!S) return;
    let d;
    try { d = raw instanceof Uint8Array ? raw : new Uint8Array(raw); } catch { return; }
    if (d.length < 1) return;
    if (d.length > MAX_MSG) { H.toast(T().msg_big_in); return; }
    const me = S, key = linkKey(r, peerId);
    if (!allowed(key, d.length)) return;
    // one at a time, in the order they came: checking a signature takes a moment
    me.in = me.in.then(async () => {
      if (S !== me) return;
      const p = me.links.get(key);
      const refused = !!p && me.refused.has(p.nonce);
      // A guest can learn about the other guests first and count the host as one person too many. Its "room is full" order is signed, so it still counts.
      if (refused && !(me.role === "guest" && d[0] === MSG_SIGNED)) return;
      if (d[0] !== MSG_SIGNED) return handle(r, peerId, d[0], d.subarray(1), false);
      if (me.role !== "guest") return;
      const m = await unseal(me, d.subarray(1));
      if (!m || S !== me || (refused && m.type !== MSG_FULL)) return;
      if (m.type === MSG_ROOM) {
        if (m.seq <= me.lastSeq) return;   // an old order sent again
        me.lastSeq = m.seq;
      }
      handle(r, peerId, m.type, m.payload, true);
    }).catch((e) => console.warn("live: ignored a bad message", e));
  }

  // fromHost: the signature was checked. Room rules are taken only then, and nothing else changes the text before a hello.
  function handle(r, peerId, type, body, fromHost) {
    const key = linkKey(r, peerId), L = S.lib, p = S.links.get(key);
    try {
      if (type === MSG_HELLO) {
        const h = JSON.parse(new TextDecoder().decode(body.subarray(0, 200)));
        if (typeof h.n === "string" && h.n.length === 16 && Number.isInteger(h.c)) claim(r, peerId, h.n, h.c, h.h);
      } else if (type === MSG_FULL) {
        if (fromHost && new TextDecoder().decode(body) === S.nonce) fail(T().err_full, true);
      } else if (type === MSG_ROOM) {
        if (!fromHost) return;
        const o = JSON.parse(new TextDecoder().decode(body.subarray(0, 200)));
        if (o.closed) return endSession("closed");
        S.ro = !!o.ro; S.end = o.left > 0 ? Date.now() + o.left : 0;
        if (!S.verified) { S.verified = true; S.resync = true; }
        render();
      } else if (type === MSG_SV) {
        if (p && !locked()) sendTo(r, peerId, MSG_UPDATE, L.Y.encodeStateAsUpdate(S.ydoc, body));
      } else if (type === MSG_UPDATE) {
        if (!p && !fromHost) return;
        if (S.role === "guest" && !S.verified) { S.resync = true; return; }   // nothing before the host has proved itself
        if (S.ro && !fromHost) return;   // view only: the text comes from the host alone
        S.synced = true;
        L.Y.applyUpdate(S.ydoc, body, { remote: true, key });
        if (S.ytext.length > HARD_CHARS) fail(T().err_big);
      } else if (type === MSG_AWARE) {
        const cid = awarenessOwner(body);
        if (cid !== null && p && p.cid === cid) L.awareness.applyAwarenessUpdate(S.aw, body, { remote: true, key });
      }
    } catch (e) { console.warn("live: ignored a bad message", e); }
  }

  /* ---------- the editor side: our text <-> the Yjs text ---------- */
  function editorsOfTab() { return H.editors().filter((e) => S && e.id === S.fid); }

  // Stops typing / paste / drop that would pass the cap BEFORE it reaches the editor, so nothing is ever sent.
  function capFilter(tr) {
    if (!S || !tr.docChanged || tr.annotation(S.REMOTE)) return tr;
    // a guest may not edit the shared tab until the host's text has arrived
    if ((!S.synced || locked()) && editorsOfTab().some((e) => e.ed.view.state === tr.startState) && (tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("undo") || tr.isUserEvent("redo") || tr.isUserEvent("move"))) { H.toast(note(locked() ? "ro" : "wait")); return []; }
    if (!tr.isUserEvent("input")) return tr;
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
    if (u.docChanged && !locked()) for (const tr of u.transactions) if (tr.docChanged && !tr.annotation(S.REMOTE)) localChanges(tr.changes);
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
    const me = S, len = S.ytext.length;
    const whole = (view) => [{ from: 0, to: view.state.doc.length, insert: me.ytext.toString() }];
    for (const { ed } of editorsOfTab()) {
      try {
        if (changes.length) ed.liveApply(changes, S.REMOTE);
        if (ed.view.state.doc.length !== len) ed.liveApply(whole(ed.view), S.REMOTE);   // never let the two drift apart
      } catch (e) {
        try { ed.liveApply(whole(ed.view), S.REMOTE); } catch (e2) { console.error(e2); }
      }
    }
    // comparing and saving the whole text costs too much to do for every remote key
    if (!me.saveT) me.saveT = setTimeout(() => flushRemote(me), 300);
    paintCursors();
  }
  function flushRemote(me) {
    clearTimeout(me.saveT); me.saveT = 0;
    const text = me.ytext.toString();
    if (S === me) for (const { ed } of editorsOfTab()) if (ed.view.state.doc.toString() !== text) ed.liveApply([{ from: 0, to: ed.view.state.doc.length, insert: text }], me.REMOTE);
    H.setCode(me.fid, text);
  }

  function paintCursors() {
    if (!S) return;
    const C = window.CM, Y = S.lib.Y, ranges = [];
    const eds = editorsOfTab(), shownPeople = people();
    S.aw.getStates().forEach((st, cid) => {
      if (cid === S.aw.clientID || !st || !st.cursor) return;
      const u = shownPeople.find((p) => p.id === cid) || peerInfo(cid, st);
      const absOf = (j) => { try { const a = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(j), S.ydoc); return a && a.type === S.ytext ? a.index : null; } catch { return null; } };
      const head = absOf(st.cursor.h), anchor = absOf(st.cursor.a);
      if (head == null) return;
      ranges.push({ head, anchor: anchor == null ? head : anchor, u });
    });
    for (const { ed, id } of H.editors()) if (id !== S.fid) { try { ed.view.dispatch({ effects: S.eff.of(window.CM.Decoration.none) }); } catch {} }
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
    out.sort((a, b) => a.id - b.id);
    const names = new Set(), colors = new Set();
    for (const p of out) {
      const base = p.name;
      for (let n = 2; names.has(p.name.toLowerCase()); n++) p.name = base + " " + n;
      if (colors.has(p.color)) p.color = COLORS.find((c) => !colors.has(c)) || p.color;
      names.add(p.name.toLowerCase()); colors.add(p.color);
    }
    out.sort((a, b) => (a.me ? -1 : b.me ? 1 : a.id - b.id));
    return out;
  }
  const remoteCount = () => people().filter((p) => !p.me).length;

  /* ---------- the session ---------- */
  async function begin(role, roomId, pass, name, opts) {
    const o = opts || {}, back = o.resume;
    const t = T();
    if (S || waiting) return say(t.err_busy, true);
    if (!navigator.onLine) return say(t.err_offline_start, true);
    if (typeof RTCPeerConnection !== "function" || !window.crypto || !crypto.subtle) return say(t.err_nowebrtc, true);
    let L;
    const ticket = (waiting = {});
    setWaiting(true);
    say(t.connecting, false);
    try { L = await loadLib(); } catch (e) {
      console.warn(e);
      if (waiting !== ticket) return;
      waiting = null; setWaiting(false);
      if (role === "guest") pendingJoin = { roomId, pass, fp: o.fp };   // Join can be pressed again
      return say(t.err_lib, true);
    }
    if (waiting !== ticket) return;   // cancelled
    let keys = null;
    if (role === "host") { try { keys = await hostKeys(back && back.key); } catch (e) { console.warn(e); waiting = null; setWaiting(false); return say(t.err_nowebrtc, true); } }
    if (waiting !== ticket) return;
    waiting = null; setWaiting(false);
    if (S) return say(t.err_busy, true);
    const C = window.CM, Y = L.Y;
    let fid, code = "", tabName = "";
    if (role === "host") {
      const f = back ? H.find(back.fid) : H.active();
      if (!f) return say(t.err_tabs, true);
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
    if (back) {
      try { Y.applyUpdate(ydoc, Uint8Array.from(atob(back.doc), (c) => c.charCodeAt(0)), LOCAL); }
      catch (e) { console.warn(e); forgetHost(); ydoc.destroy(); return say(note("gone"), true); }
    } else if (role === "host") ydoc.transact(() => { if (code) ytext.insert(0, code); ymeta.set("name", tabName); }, LOCAL);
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
    S = { role, roomId, pass, keys, fp: keys ? keys.fp : o.fp, jwk: keys && keys.jwk, seq: 0, lastSeq: 0, verified: role === "host", out: Promise.resolve(), in: Promise.resolve(), fid, lib: L, ydoc, ytext, ymeta, aw, LOCAL, REMOTE, eff, ext, rooms: [], state: "connecting", t0: Date.now(), synced: role === "host", mis: 0, relays: { open: 0, total: 0 }, peerFail: false, nonce: rnd(16), links: new Map(), refused: new Set(), buckets: new Map(), resync: false, saveT: 0, shownKey: "", known: new Map(), curT: 0, err: "", ro: role === "host" && !!(back ? back.ro : o.ro), end: back ? back.end : o.mins > 0 ? Date.now() + o.mins * 60000 : 0, savedText: null, savedAt: 0, unlock: null };
    const me = S;
    if (back && code !== ytext.toString()) pushDiff(ytext.toString(), code);   // the tab was edited since: the tab wins
    if (role === "host" && navigator.locks) navigator.locks.request(HOST_KEY, () => (S === me ? new Promise((res) => { me.unlock = res; }) : null)).catch(() => {});

    ytext.observe((ev, tr) => {
      if (!S || S !== me || tr.origin === LOCAL) return;
      H.guard(fid);
      applyRemoteDelta(ev.delta);
    });
    ymeta.observe(() => { if (S === me && role === "guest" && !me.named) { const n = ymeta.get("name"); if (typeof n === "string" && n) { me.named = true; H.renameTab(fid, n); } } });
    ydoc.on("update", (u, origin) => { if (S !== me) return; if (origin && origin.remote) { if (!me.ro) broadcast(MSG_UPDATE, u, origin.key); } else broadcast(MSG_UPDATE, u); });
    aw.on("update", ({ added, updated, removed }, origin) => {
      if (S !== me) return;
      if (added.concat(updated, removed).includes(aw.clientID)) broadcast(MSG_AWARE, L.awareness.encodeAwarenessUpdate(aw, [aw.clientID]));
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
    const L = me.lib;
    const ov = signalOverride(), names = ov ? [ov.strategy] : ["nostr", "mqtt", "torrent"];
    for (const name2 of names) {
      try {
        const lib = L.strategies[name2];
        const cfg = { appId: APP_ID, password: me.pass, identity: "none", maxUsers: MAX_USERS, rtcConfig: { iceServers: ICE }, relayConfig: { warnOnRelayFailure: false } };
        if (ov) cfg.relayConfig.urls = ov.urls;
        const room = lib.joinRoom(cfg, me.roomId);
        const act = room.makeAction("y");
        const r = { name: name2, lib, room, act, peers: new Set() };
        act.onMessage((d, ctx) => onData(r, ctx.peerId, d));
        room.onPeerJoin(({ peerId }) => {
          if (S !== me) return;
          r.peers.add(peerId);
          me.peerFail = false;
          hello(r, peerId);
        });
        room.onPeerLeave(({ peerId }) => { if (S === me) dropLink(r, peerId); });
        room.onError((e) => {
          if (S !== me || !e) return;
          if (e.code === "peer-connect-failed") { me.peerFail = true; render(); }
          else if (e.code === "room-full") fail(T().err_full, true);
        });
        me.rooms.push(r);
      } catch (e) { console.warn("live: relay strategy " + name2 + " did not start", e); }
    }
    return me.rooms.length;
  }
  // The connection to the relays can go stale (phone asleep, network change). Start the relay part again; the text and the people stay.
  async function rejoin() {
    if (!S || S.rejoining) return;
    const me = S, old = me.rooms;
    me.rejoining = true;
    me.rooms = []; me.links.clear(); me.buckets.clear(); me.peerFail = false;
    me.lastRejoin = Date.now();
    // joining a room that is still closing hands back the dead one, so wait (but not for ever)
    await Promise.race([Promise.allSettled(old.map((r) => r.room.leave())), new Promise((res) => setTimeout(res, 2000))]);
    if (S !== me) return;
    me.rejoining = false;
    if (!joinRooms(me)) fail(T().err_relays);
  }
  // the Retry button: start the clock again and reconnect
  function retry() { if (!S) return; S.t0 = Date.now(); S.lastRejoin = 0; rejoin(); render(); }

  function tick() {
    if (!S) return;
    const f = H.find(S.fid);
    if (!f) { leave({ silent: true }); return; }
    if (S.end && Date.now() >= S.end) return endSession("expired");
    // keep the shared text equal to what is on screen, even after changes that do not come from typing (History restore, Format, replace in all tabs)
    if (S.resync) { S.resync = false; for (const l of eachLink()) sendTo(l.r, l.id, MSG_SV, S.lib.Y.encodeStateVector(S.ydoc)); }
    const shownKey = H.editors().map((e) => e.id).join();
    if (shownKey !== S.shownKey) { S.shownKey = shownKey; paintCursors(); }
    if (S.saveT) flushRemote(S);
    const eds = editorsOfTab(), cur = eds.length ? eds[0].ed.value : f.code, y = S.ytext.toString();
    if (locked()) {   // view only: anything changed here (Format, History) goes back to the host's text
      if (S.synced && cur !== y) { flushRemote(S); H.toast(note("ro")); }
    } else if (cur !== y) {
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
    saveHost();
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

  function fail(msg, canRetry) {   // the session cannot go on: stop, keep the text in the tab, say why
    const had = !!S, again = canRetry && S && S.role === "guest" ? { roomId: S.roomId, pass: S.pass, fp: S.fp } : null;
    leave({ silent: true, keep: true });
    if (again) pendingJoin = again;
    if (again) openDlg("join");
    say(msg, true);
    if (had) H.toast(msg);
  }

  function leave(opts) {
    if (!S) return;
    const s = S;
    if (s.saveT) flushRemote(s);
    try { s.aw.setLocalState(null); } catch {}   // tell the others at once, so no cursor stays behind
    S = null;
    if (s.unlock) s.unlock();
    if (s.role === "host" && !(opts && opts.keep)) forgetHost();
    clearInterval(s.timer); clearTimeout(s.curT);
    try { H.setLiveExt([]); } catch {}
    setTimeout(() => { for (const r of s.rooms) { try { r.room.leave(); } catch {} } }, 150);   // give the goodbye time to leave
    try { s.aw.destroy(); } catch {}
    try { s.ydoc.destroy(); } catch {}
    const never = s.role === "guest" && !s.synced;
    if (never) H.dropEmptyTab(s.fid);
    H.renderTabs();
    say("", false);
    render();
    if (!(opts && opts.silent)) H.toast(never ? T().stopped : T().left_you);
  }
  function cancelWaiting() { if (!waiting) return; waiting = null; setWaiting(false); say("", false); }
  function setWaiting(on) {
    const c = $("lvCancelWait");
    if (c) c.hidden = !on;
    for (const id of ["lvGo", "lvJoinGo", "lvPasteGo"]) $(id).disabled = on;
  }

  /* ---------- the bar above the tabs and the dialog ---------- */
  // each text is asked for when it is shown, so a language change applies at once
  const NOTES = {
    wait: () => window.t("collab.wait", "Wait: the shared text has not arrived yet."),
    synced: () => window.t("collab.synced", "Synced"),
    syncing: () => window.t("collab.syncing", "Syncing, typing is locked"),
    relay: () => window.t("collab.relay", "Custom connection server: "),
    ro: () => window.t("collab.ro", "View only: only the host can change this code."),
    roTag: () => window.t("collab.ro_tag", "View only"),
    roBox: () => window.t("collab.ro_box", "Guests can only view"),
    endLbl: () => window.t("collab.end_label", "End the session after"),
    never: () => window.t("collab.never", "No limit"),
    hour: () => window.t("collab.hour", "1 hour"),
    hours4: () => window.t("collab.hours4", "4 hours"),
    hours8: () => window.t("collab.hours8", "8 hours"),
    left: () => window.t("collab.minutes_left", "Minutes left: "),
    endAll: () => window.t("collab.end_all", "Close for everyone"),
    closed: () => window.t("collab.closed", "The host closed the live session. The code stays in this tab."),
    expired: () => window.t("collab.expired", "The live session reached its time limit. The code stays in this tab."),
    back: () => window.t("collab.rejoin", "Rejoin your live session"),
    ended: () => window.t("collab.ended", "You closed the live session for everyone."),
    forget: () => window.t("collab.forget", "Forget it"),
    gone: () => window.t("collab.gone", "That session cannot be rejoined. Start a new one."),
  };
  const note = (k) => NOTES[k]();
  function extras() {
    const out = [], ov = signalOverride();
    if (!S.synced) out.push(note("syncing")); else if (remoteCount() > 0) out.push(note("synced"));
    if (S.ro) out.push(note("roTag"));
    if (S.end) out.push(note("left") + Math.max(1, Math.ceil((S.end - Date.now()) / 60000)));
    if (ov) out.push(note("relay") + ov.urls.join(", "));
    return out.map((x) => " · " + x).join("");
  }
  function stateText() {
    const t = T();
    if (!S) return { kind: "", text: "" };
    if (!navigator.onLine) return { kind: "warn", text: t.s_offline };
    const n = remoteCount();
    if (n > 0) return { kind: "ok", text: t.s_people(n + 1) };
    if (S.role === "guest" && !S.synced && Date.now() - S.t0 > JOIN_MS()) return { kind: "err", text: S.peerFail ? t.err_peer : t.err_nobody, retry: true };
    if (S.relays.open === 0 && Date.now() - S.t0 > NORELAY_MS) return { kind: "err", text: t.err_relays, retry: true };
    if (S.peerFail) return { kind: "warn", text: t.err_peer, retry: true };
    if (S.relays.open === 0) return { kind: "", text: t.connecting };
    return { kind: "", text: S.role === "host" ? t.s_waiting_host : t.s_waiting_guest };
  }
  let sig = "";
  function render() {
    const bar = $("liveBar");
    if (!bar) return;
    const t = T(), st = stateText();
    if (S) st.text += extras();
    const list = S ? people() : [];
    const key = [!!S, st.kind, st.text, list.map((p) => p.id + p.name + p.color).join(","), !!st.retry, S && S.relays.open, S && S.relays.total, S && S.fid].join("|");
    if (key === sig) return;
    sig = key;
    bar.hidden = !S;
    bar.dataset.kind = st.kind;
    if ($("liveMsg").textContent !== st.text) $("liveMsg").textContent = st.text;
    $("liveRetry").hidden = !st.retry;
    const box = $("livePeople");
    box.textContent = "";
    for (const p of list) {
      const chip = document.createElement("span");
      chip.className = "liveChip";
      chip.style.setProperty("--rc", p.color);
      chip.title = p.me ? t.you : p.name;
      const dot = document.createElement("i"); dot.setAttribute("aria-hidden", "true");
      chip.appendChild(dot);
      const nameEl = document.createElement("bdi"); nameEl.textContent = p.name;
      if (p.me) chip.append(t.you + " (", nameEl, ")"); else chip.appendChild(nameEl);
      box.appendChild(chip);
    }
    // the dialog's running view
    if ($("lvRun")) {
      $("lvLink").value = S ? linkOf(S) : "";
      $("lvRelays").textContent = S ? t.relays(S.relays.open) : "";
      if (S) $("lvStatus").textContent = st.text;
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
    for (const [id, k] of [["lvRoT", "roBox"], ["lvEndT", "endLbl"], ["lvBack", "back"], ["lvForget", "forget"], ["lvEndAll", "endAll"]]) $(id).textContent = note(k);
    ["never", "hour", "hours4", "hours8"].forEach((k, i) => { $("lvEnd").options[i].textContent = note(k); });
    $("lvBackRow").style.display = !S && savedHost() ? "" : "none";
    $("lvEndAll").style.display = S && S.role === "host" ? "" : "none";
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
    const str = String(text || ""), at = str.indexOf("#");   // a whole link, maybe with punctuation a chat app added
    const m = at < 0 ? null : LINK_RE.exec(str.slice(at).replace(/[\s.,;:!?)\]>"']+$/, ""));
    return m ? { roomId: m[1].toLowerCase(), pass: m[2].toLowerCase(), fp: m[3].toLowerCase() } : null;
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

  // the Phase 7i controls are added here so index.html stays as it is
  function addControls() {
    $("lvGo").parentNode.insertAdjacentHTML("beforebegin", '<label class="shLbl"><input id="lvRo" type="checkbox"> <span id="lvRoT"></span></label><label id="lvEndT" class="shLbl" for="lvEnd"></label><select id="lvEnd"><option value="0"></option><option value="60"></option><option value="240"></option><option value="480"></option></select>');
    $("lvStart").insertAdjacentHTML("afterbegin", '<div id="lvBackRow" class="row" style="display:none"><button id="lvForget" type="button"></button><button id="lvBack" type="button" class="primary"></button></div>');
    $("lvCopy").insertAdjacentHTML("beforebegin", '<button id="lvEndAll" type="button"></button>');
    $("lvBack").addEventListener("click", resumeHost);
    $("lvForget").addEventListener("click", () => { forgetHost(); forgetBox(); });
    $("lvEndAll").addEventListener("click", () => endSession("ended"));
  }

  function wire() {
    addControls();
    $("lvClose").addEventListener("click", () => $("liveDlg").close());
    $("lvClose3").addEventListener("click", () => $("liveDlg").close());
    $("lvGo").addEventListener("click", () => { const n = cleanName($("lvName").value); saveName(n); begin("host", rnd(16), rnd(16), n, { ro: $("lvRo").checked, mins: +$("lvEnd").value }); });
    $("lvJoinGo").addEventListener("click", () => {
      const p = pendingJoin;
      if (!p) return;
      const n = cleanName($("lvName2").value); saveName(n);
      pendingJoin = null;
      begin("guest", p.roomId, p.pass, n, { fp: p.fp }).then(() => { if (!S && pendingJoin && $("liveDlg").open) openDlg("join"); });
    });
    $("liveRetry").addEventListener("click", retry);
    $("lvCancelWait").addEventListener("click", () => { cancelWaiting(); $("liveDlg").close(); });
    window.addEventListener("pagehide", (e) => { if (S && !e.persisted) { if (S.saveT) flushRemote(S); S.savedText = null; saveHost(); try { S.aw.setLocalState(null); } catch {} for (const r of S.rooms) { try { r.room.leave(); } catch {} } } });
    $("lvJoinCancel").addEventListener("click", () => { cancelWaiting(); pendingJoin = null; $("liveDlg").close(); });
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
    $("liveDlg").addEventListener("close", () => { cancelWaiting(); if (!S) pendingJoin = null; });
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("online", () => { sig = ""; render(); if (S && remoteCount() === 0) rejoin(); });
    window.addEventListener("offline", () => { sig = ""; render(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && S && remoteCount() === 0 && navigator.onLine) rejoin(); });
    setTimeout(async () => {
      fromHash();
      if (!S && !pendingJoin && savedHost() && !(await hostedElsewhere())) openDlg("start");   // after a reload: offer to rejoin
    }, 0);
  }

  window.CronoffLive = {
    open: () => openDlg("start"),
    leave: () => leave(),
    isLive: (id) => !!S && S.fid === id,
    active: () => !!S,
    tabClosing: (id) => { if (S && S.fid === id) leave({ silent: true }); },
    _t: { state: () => S && { id: S.roomId + "." + S.pass + "." + S.fp, rooms: S.rooms.map((r) => [r.name, r.peers.size]), state: stateText(), people: people().map((p) => p.name), synced: S.synced, ro: S.ro, end: S.end, relays: S.relays, text: S.ytext.toString() } },
  };
  wire();
  if (window.CronoffI18n) window.CronoffI18n.onChange(() => { sig = ""; render(); });   // Phase 7c: redraw the bar in the new language
})();
