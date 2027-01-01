/* Cronoff worker sources, Python/Lua/Ruby helpers and the example game (made by yehon106). Loaded by index.html.
   Each block is added to the page as <script type="text/plain">, and app.js reads its textContent.
   The blocks are String.raw: backslashes are written normally. Inside a block write ${B} for a backtick and ${D}{ for "dollar brace". */
(function () {
"use strict";
const B = "`", D = "$", here = document.currentScript;
function add(name, value, text) {
  const s = document.createElement("script");
  s.type = "text/plain";
  s.setAttribute(name, value);
  s.textContent = text;
  here.before(s);
}

add("id", "w-safe", String.raw`
// 7d-4b: runs first in a runner that executes code from a share link. It takes away this browser's saved data
// (IndexedDB, caches, private files), this site's API and servers on your own network. There is no way back inside the worker.
(() => {
  "use strict";
  const g = self, apply = Reflect.apply, define = Object.defineProperty, desc = Object.getOwnPropertyDescriptor, getProto = Object.getPrototypeOf;
  const exec = RegExp.prototype.exec, has = (re, s) => apply(exec, re, [s]) !== null;
  const Url = URL, ORIGIN = g.location.origin, part = (k) => desc(Url.prototype, k).get;
  const uOrigin = part("origin"), uPath = part("pathname"), uHost = part("hostname"), uProto = part("protocol"), uHref = part("href");
  const reqUrl = desc(Request.prototype, "url").get;
  const RUNTIME = /^\/(vendor\/|(ts|jscpp|scheme|prolog)\.js$)/, DOTS = /%(2e|2f|5c)/i;
  // One egress rule for shared code (the same as egressOk in app.js): https or wss to a public host NAME only. No IP numbers,
  // no one-word or local names. A name that is re-pointed at your network (DNS rebinding) fails there: no valid certificate.
  const PRIVATE = /^\[|^[\d.]+$|^[^.]+\.?$|\.(localhost|local|localdomain|internal|lan|home|intranet|home\.arpa)\.?$|(^|\.)(nip\.io|sslip\.io|xip\.io|traefik\.me|localtest\.me|lvh\.me|vcap\.me|lacolhost\.com|localhost\.direct|local\.gd)\.?$/i;
  const uUser = part("username"), uPass = part("password");
  const check = (s) => {
    const u = new Url(s, ORIGIN + "/"), proto = apply(uProto, u, []), href = apply(uHref, u, []);
    if (proto === "blob:" || proto === "data:") return href;
    const path = apply(uPath, u, []);
    if (apply(uOrigin, u, []) === ORIGIN ? !has(RUNTIME, path) || has(DOTS, path)
      : (proto !== "https:" && proto !== "wss:") || has(PRIVATE, apply(uHost, u, [])) || apply(uUser, u, []) || apply(uPass, u, []))
      throw new TypeError("Blocked: shared code cannot reach this address (safe mode).");
    return href;
  };
  const wipe = (obj, name) => { for (let o = obj; o; o = getProto(o)) if (desc(o, name)) delete o[name]; };
  const put = (obj, name, value, writable) => { wipe(obj, name); define(obj, name, { value, writable: !!writable, configurable: false }); };

  for (const n of ["indexedDB", "caches", "Worker", "SharedWorker", "BroadcastChannel", "EventSource", "WebTransport", "FontFace", "fonts", "WebSocketStream",
    "webkitRequestFileSystem", "webkitRequestFileSystemSync", "webkitResolveLocalFileSystemURL", "webkitResolveLocalFileSystemSyncURL"]) put(g, n, undefined);
  if (g.navigator.storage) put(g.navigator.storage, "getDirectory", undefined);
  put(g.navigator, "storageBuckets", undefined);
  put(g.navigator, "sendBeacon", undefined);

  const realFetch = g.fetch;
  put(g, "fetch", function fetch(input, init) {
    let target;
    try {
      let url = null;
      try { url = apply(reqUrl, input, []); } catch (e) {}   // not a Request
      if (url === null) target = check(${B}${D}{input}${B}); else { check(url); target = input; }
    } catch (e) { return Promise.reject(e); }
    return apply(realFetch, g, [target, init]);
  }, true);   // writable: the JavaScript runner wraps it once more
  const realImport = g.importScripts;
  put(g, "importScripts", function importScripts() { for (let i = 0; i < arguments.length; i++) apply(realImport, g, [check(${B}${D}{arguments[i]}${B})]); });
  if (g.XMLHttpRequest) {
    const open = XMLHttpRequest.prototype.open;
    put(XMLHttpRequest.prototype, "open", function (method, url, async, user, password) {
      const to = check(${B}${D}{url}${B});
      return apply(open, this, arguments.length < 3 ? [method, to] : [method, to, async, user, password]);
    });
  }
  const WS = g.WebSocket;
  if (WS) {
    const Safe = function WebSocket(url, protocols) { const to = check(${B}${D}{url}${B}); return protocols === undefined ? new WS(to) : new WS(to, protocols); };
    Safe.prototype = WS.prototype;
    for (const k of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"]) define(Safe, k, { value: WS[k] });
    put(WS.prototype, "constructor", Safe);
    put(g, "WebSocket", Safe);
  }
  if (g.indexedDB || g.caches || g.Worker) throw new Error("Safe mode could not start in this browser.");
})();
`);

add("id", "w-common", String.raw`
// Make sure every console method exists (some browsers or extensions remove some).
for (const m of ["log", "info", "debug", "warn", "error", "trace", "group", "groupEnd", "groupCollapsed", "count", "countReset", "dir", "dirxml", "table", "time", "timeLog", "timeEnd", "assert", "clear"]) {
  if (typeof console[m] !== "function") console[m] = () => {};
}
let i32, bytes;
// Runtime files (Python, SQL, Lua, Ruby) are tried from this site first, then from the public CDN. BASES comes from the page.
let RUNTIME_SRC = "";
// Runtime files from the CDN are checked against pinned hashes, here too, because the first visit has no service worker yet.
// The same list is in sw.js (tests/audit-low-3.mjs compares them). Update both when a version changes.
const CDN_SRI = {
  "https://cdn.jsdelivr.net/npm/sql.js@1.14.2/dist/sql-wasm.js": "sha384-7Zym2PlgXfg8ap8cqJUwlZrLl+VEwt0NVbzYfhH28IWLnSpAgQOnSCY2+EXo5MtM",
  "https://cdn.jsdelivr.net/npm/sql.js@1.14.2/dist/sql-wasm.wasm": "sha384-x0YkuPkDHnKTZcB1JO4eb6j5+eU36aka+jBA6tOKTFaTz98b9V7fPT0QgZ9qyQW2",
  "https://cdn.jsdelivr.net/npm/wasmoon@1.16.0/dist/index.js": "sha384-5L/cu3YcvA5cVntTMFaEw24CrZg2ka3UYPm+hXLjp3jKXUSROddLvOhoBky9PtwG",
  "https://cdn.jsdelivr.net/npm/wasmoon@1.16.0/dist/glue.wasm": "sha384-txHgNrBRsW+tcBOWQ42NC3sHL0NyMefsw2VSSB2jZUnQ02jMHmPAxS0cPzDbEjQ/",
  "https://cdn.jsdelivr.net/npm/@ruby/3.4-wasm-wasi@2.8.1/dist/browser.umd.js": "sha384-LBf+VE14CMkeDIrg4tNKy8PQyxeRelJ1kSZdrd7Tbl/5BoytQNjEZxXOTofU4lJh",
  "https://cdn.jsdelivr.net/npm/@ruby/3.4-wasm-wasi@2.8.1/dist/ruby+stdlib.wasm": "sha384-vaY+jdhDu8/WtV8oCFHPTwXhG+Ubk+OyplnuYKe8KoyULO8bydngNzZGH2eEcxGP",
  "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js": "sha384-i3R37b3tF+HWudsUf1VSEOY2YxwSNMqY8DQa9Z0O3xh+NkJ9o+yjcGyIi5huj+nB",
  "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.asm.js": "sha384-yZKhBBiP0ZceJh1RKKbMUfptsNLc0SyfFA4nZmJysRCsIJg0eYjy5Bonr0NN9U3X",
  "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.asm.wasm": "sha384-UPLqVXovAmYvDGP3QsAICvyhkugIB8nhuGo3wgsxZD7DlcFDUSpYlRUfpwfq87uX",
  "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/python_stdlib.zip": "sha384-PawoekFvzx+5AUUlZ8VtwwUSpml23vie0wrGq/euGJEkRjl0FXWCXytybeVgbK5c",
  "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide-lock.json": "sha384-N3VHChchW0Cig+dw+pboPe9oVagcHuwzNGe4VFUqwaMPrEe/ewVorZ58G5lGQxHc",
  "https://cdn.jsdelivr.net/pyodide/v0.28.0/full/pyodide.js": "sha384-aD6ek5pFVnSSMGK0qubk9ZJdMYGjPs8F6jdJaDJiyZbTcH9jLWR4LJNJ7yY430qI",
  "https://cdn.jsdelivr.net/pyodide/v0.28.0/full/pyodide.asm.js": "sha384-RfvYZpzCf9SYKIZNBuw21RuXYZNMBD6Ii2mPEzEKzYc2JmITmyCcpyW/EswXw0de",
  "https://cdn.jsdelivr.net/pyodide/v0.28.0/full/pyodide.asm.wasm": "sha384-nmltu7flheCw5NzKFX44e8BEt8XM61Av/mLIbzbS4aOf2COxsQxE2u75buNoSrVg",
  "https://cdn.jsdelivr.net/pyodide/v0.28.0/full/python_stdlib.zip": "sha384-4I7VS5rLifhHXDjV2LgkRuzn0jm/4huPn85wbVzDDQsgiVO7MPcb4mBdsehIhBHx",
  "https://cdn.jsdelivr.net/pyodide/v0.28.0/full/pyodide-lock.json": "sha384-2t7FpZqshEP49Av2AHAvKgiBBKi4lIjL2MqLocHFbE+bqa7/KYAhcqVPtO37bir1",
};
const cdnHash = (u) => { const k = String(u).split("?")[0]; return Object.prototype.hasOwnProperty.call(CDN_SRI, k) ? CDN_SRI[k] : ""; };
{
  const plainFetch = self.fetch;
  self.fetch = function fetch(input, init) {
    const url = typeof input === "string" ? input : (input && (input.url || input.href)) || "";
    const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    const h = method === "GET" ? cdnHash(url) : "";   // a HEAD answer has no body to check
    return plainFetch.call(self, input, h ? Object.assign({}, init, { integrity: h }) : init);
  };
}
// importScripts() cannot check a hash, so a pinned CDN script is downloaded with one and then run.
async function loadScript(url) {
  if (!cdnHash(url)) return importScripts(url);
  const r = await fetch(url);
  if (!r.ok) throw new Error("HTTP " + r.status + " for " + url);
  (0, eval)(await r.text() + "\n//# sourceURL=" + url);
}
async function withBases(fn, probe) {
  const notes = [];
  for (const b of (typeof BASES !== "undefined" ? BASES : [BASE])) {
    const local = b.indexOf("/vendor/") >= 0;
    try { const r = await fn(b); RUNTIME_SRC = local ? "this site" : "the internet (CDN)"; return r; }
    catch (e) {
      // find out WHY: is the file missing (404), blocked or offline, or there but broken?
      let why = String((e && e.message) || e).split("\n")[0];
      if (probe) { try { const r = await fetch(b + probe, { method: "HEAD", cache: "no-store" }); why = r.ok ? "found, but would not start (" + why + ")" : "HTTP " + r.status; } catch (x) { why = "unreachable (blocked or offline)"; } }
      notes.push((local ? "this site" : "the internet (CDN)") + ": " + why + "  [" + b + "]");
    }
  }
  const miss = /HTTP 404/.test(notes[0] || ""), down = /unreachable/.test(notes[notes.length - 1] || "");
  const head = miss && down ? "this site has no copy of the files (404) and the internet copy is blocked or offline"
    : miss ? "this site has no copy of the files (404) and the internet copy did not work"
    : down ? "this site's copy did not work and the internet copy is blocked or offline"
    : "no copy of the files could be loaded";
  throw new Error(head + "\n" + notes.join("\n") + "\nIf you run this site: GitHub > Actions > \"Fetch language files\" > Run workflow (see SETUP-RUNTIMES.md).");
}
let TAB = null;
let PKGS = [];            // Python packages to have installed before the program starts
let STDIN_FIXED = false;  // true when the Input box had text: the program reads exactly that, then gets end-of-input
let PROJECT = [];   // every tab as {name, code}, when "Tabs work together" is on. Phase 6: also the opened folder's files as {name: "pkg/mod.py", data: Uint8Array}
let FSINFO = null;  // Phase 6: { sync, dir } when a folder is mounted for this Python run
   // id of the tab whose program this worker is running; stamped on every message
function post(m) {
  m.tabId = TAB;
  if (m.type === "out" && m.text.length > 400000) { m.cut = m.text.length - 400000; m.text = m.text.slice(-400000); }   // one huge chunk never crosses to the page
  postMessage(m);
}
const dec = new TextDecoder();
function mk(err) {
  const b = [];
  const d = new TextDecoder();
  const flush = () => {
    if (b.length) post({ type: "out", err, text: d.decode(new Uint8Array(b.splice(0)), { stream: true }) });
  };
  return { flush, handle: (c) => { b.push(c & 255); if ((c & 255) === 10 || b.length >= 8192) flush(); } };
}
const O = mk(false), E = mk(true);

// Text output for runtimes that give us strings (JavaScript, SQL, Lua). Batched so big loops stay fast.
let obuf = "", oerr = false, otimer = 0;
function flushOut() {
  if (otimer) { clearTimeout(otimer); otimer = 0; }
  if (obuf) { post({ type: "out", err: oerr, text: obuf }); obuf = ""; }
}
function emit(text, err) {
  err = !!err;
  if (obuf && oerr !== err) flushOut();
  oerr = err;
  obuf += text;
  if (obuf.length > 4096) flushOut();
  else if (!otimer) otimer = setTimeout(flushOut, 16);
}

// ---- Graphics window: drawing commands are batched and sent to the page's canvas. ----
let gi32 = null, gkeys = null, gq = [], gW = 640, gH = 480, gPoly = 0;
let gBeat = 0;
function gfxBeat() { const t = Date.now(); if (t - gBeat > 500) { gBeat = t; post({ type: "gfx", cmds: [], beat: true }); } }
function snd(cmd) { post({ type: "snd", cmd }); }
function gfxPush(c) { gq.push(c); if (gq.length > 4000) gfxFlush(); }
function gfxFlush() { if (gq.length) { post({ type: "gfx", cmds: gq }); gq = []; } }
const GKEYS = { left: 37, up: 38, right: 39, down: 40, space: 32, enter: 13, escape: 27, esc: 27, shift: 16, ctrl: 17, tab: 9, backspace: 8 };
// gfx.* works the same from Python, Lua and Ruby (positional arguments only).
const gfxApi = {
  window(w, h) { gW = Math.min(4096, Math.max(1, w | 0 || 640)); gH = Math.min(4096, Math.max(1, h | 0 || 480)); gfxPush(["size", gW, gH]); },
  clear(c) { gfxPush(["set", "fillStyle", c || "#000"]); gfxPush(["ctx", "fillRect", [0, 0, gW, gH]]); },
  color(c, g, b) {
    if (g !== undefined) c = "rgb(" + c + "," + g + "," + b + ")";
    gfxPush(["set", "fillStyle", c]); gfxPush(["set", "strokeStyle", c]);
  },
  line_width(n) { gfxPush(["set", "lineWidth", n]); },
  line(x1, y1, x2, y2) {
    gfxPush(["ctx", "beginPath", []]); gfxPush(["ctx", "moveTo", [x1, y1]]);
    gfxPush(["ctx", "lineTo", [x2, y2]]); gfxPush(["ctx", "stroke", []]);
  },
  rect(x, y, w, h, fill) { gfxPush(["ctx", fill === false ? "strokeRect" : "fillRect", [x, y, w, h]]); },
  circle(x, y, r, fill) {
    gfxPush(["ctx", "beginPath", []]); gfxPush(["ctx", "arc", [x, y, r, 0, Math.PI * 2]]);
    gfxPush(["ctx", fill === false ? "stroke" : "fill", []]);
  },
  text(s, x, y, size) {
    gfxPush(["set", "font", (size || 16) + "px sans-serif"]);
    gfxPush(["set", "textBaseline", "top"]);
    gfxPush(["ctx", "fillText", [String(s), x, y]]);
  },
  ellipse(x, y, rx, ry, fill) {
    gfxPush(["ctx", "beginPath", []]); gfxPush(["ctx", "ellipse", [x, y, rx, ry, 0, 0, Math.PI * 2]]);
    gfxPush(["ctx", fill === false ? "stroke" : "fill", []]);
  },
  poly_begin() { gfxPush(["ctx", "beginPath", []]); gPoly = 0; },
  poly_point(x, y) { gfxPush(["ctx", gPoly++ ? "lineTo" : "moveTo", [x, y]]); },
  poly_end(fill) { gfxPush(["ctx", "closePath", []]); gfxPush(["ctx", fill === false ? "stroke" : "fill", []]); },
  gradient(x1, y1, x2, y2, c1, c2) { gfxPush(["grad", x1, y1, x2, y2, c1, c2]); },   // next fills/lines use it
  picture(url) { gfxPush(["pic", String(url)]); },                                    // shows a picture (matplotlib uses this)
  image(url, x, y, w, h) { gfxPush(["img", String(url), x, y, w, h]); },              // draws once the picture has loaded
  beep(freq, ms, vol, wave) { snd(["beep", freq || 440, ms || 150, vol === undefined ? 0.2 : vol, wave || "square"]); },
  keycode(n) { return !!(gkeys && Atomics.load(gkeys, n & 255)); },
  mouse_buttons() { return gi32 ? Atomics.load(gi32, 2) : 0; },
  flip() { gfxFlush(); },
  sleep(sec) {   // in pieces, telling the page that this graphics program is still alive
    gfxFlush();
    let ms = Math.max(0, (sec || 0) * 1000);
    do {
      gfxBeat();
      const step = Math.min(1000, ms);
      Atomics.wait(gi32, 3, 0, step);
      ms -= step;
    } while (ms > 0);
  },
  key(name) {
    const n = String(name).toLowerCase();
    const k = GKEYS[n] !== undefined ? GKEYS[n] : n.toUpperCase().charCodeAt(0);
    return !!(gkeys && Atomics.load(gkeys, k & 255));
  },
  mouse_x() { return gi32 ? Atomics.load(gi32, 0) : 0; },
  mouse_y() { return gi32 ? Atomics.load(gi32, 1) : 0; },
  mouse_down() { return !!(gi32 && (Atomics.load(gi32, 2) & 1)); },
};

// Blocks until the page sends a line of input (SharedArrayBuffer + Atomics).
function readLine() {
  O.flush(); E.flush(); flushOut(); gfxFlush();
  post({ type: "input" });
  const parts = [];
  for (;;) {      // a line longer than the shared buffer arrives in pieces (flag 2 = more follows)
    Atomics.wait(i32, 0, 0);
    const flag = Atomics.load(i32, 0), n = i32[1];
    if (n < 0) { Atomics.store(i32, 0, 0); return null; }   // the Input box has no more lines. null = end of input.
    parts.push(bytes.slice(0, n));
    Atomics.store(i32, 0, 0);
    if (flag !== 2) break;
    post({ type: "inputmore" });
  }
  const all = new Uint8Array(parts.reduce((t, x) => t + x.length, 0));
  parts.reduce((at, x) => { all.set(x, at); return at + x.length; }, 0);
  return dec.decode(all);                     // decoded once, so a character is never split
}

// ---- Phase 11: step debugger. The page talks to the worker through a command box in shared memory (dsab), so the worker hears it even
// while it sleeps or is busy. Without shared memory (fallback) commands arrive as messages and the program waits with ${B}await${B}.
let dflag = null, dbytes = null, DBGBASE = "", DBGRUN = null;
const DBG = { sab: false, cmds: [], waiter: null, inRes: null };
function dbgPost(m) { postMessage(Object.assign({ type: "dbg", tabId: TAB }, m)); }
function dbgFlush() { try { O.flush(); E.flush(); flushOut(); gfxFlush(); } catch (e) {} }
function dbgTake() {                         // the next command from the page, or null (never waits)
  if (DBG.sab) {
    if (Atomics.load(dflag, 0) !== 1) return null;
    let c = null;
    try { c = JSON.parse(dec.decode(dbytes.slice(0, dflag[1]))); } catch (e) {}
    Atomics.store(dflag, 0, 0);
    postMessage({ type: "dbgack" });         // the page may send the next one
    return c || { cmd: "none" };
  }
  return DBG.cmds.length ? DBG.cmds.shift() : null;
}
function dbgWait() { for (;;) { const c = dbgTake(); if (c) return c; Atomics.wait(dflag, 0, 0, 1000); } }       // shared memory: sleeps until a command comes
async function dbgNextAsync() { for (;;) { const c = dbgTake(); if (c) return c; await new Promise((r) => { DBG.waiter = r; }); } }   // fallback
function dbgReadLineAsync() { dbgFlush(); post({ type: "input" }); return new Promise((r) => { DBG.inRes = r; }); }

// Each language file below defines LANG = { init(): label, run(code) }.
onmessage = async (ev) => {
  const m = ev.data;
  if (m.type === "init") {
    if (m.sab) { i32 = new Int32Array(m.sab); bytes = new Uint8Array(m.sab, 8); }   // no shared memory: only the debugger's fallback mode can run
    DBGBASE = m.dbgBase || "";
    if (m.dsab) { dflag = new Int32Array(m.dsab, 0, 4); dbytes = new Uint8Array(m.dsab, 16); DBG.sab = true; }
    if (m.gsab) { gi32 = new Int32Array(m.gsab, 0, 4); gkeys = new Uint8Array(m.gsab, 16, 256); }
    try {
      const label = await LANG.init();
      post({ type: "ready", version: label, src: RUNTIME_SRC });
    } catch (e) {
      post({ type: "fail", text: String(e) });
    }
  } else if (m.type === "dbgcmd") {
    DBG.cmds.push(m.cmd);
    if (DBG.waiter) { const w = DBG.waiter; DBG.waiter = null; w(); }
  } else if (m.type === "dbgin") {
    if (DBG.inRes) { const r = DBG.inRes; DBG.inRes = null; r(m.line); }
  } else if (m.type === "ev") {
    if (self.__gfxEvent) self.__gfxEvent(m.ev);
  } else if (m.type === "check") {
    // Syntax check of the code as typed (never runs it). Answers [{line, col, msg}]; any trouble means "no problems found".
    let problems = [];
    try { if (LANG.check) problems = (await LANG.check(m.code)) || []; } catch (e) { problems = []; }
    postMessage({ type: "check", tabId: m.tabId, seq: m.seq, problems });
  } else if (m.type === "ide") {
    // Phase 10: smart completion / hover / signature help. Only the Python runner answers (Jedi); never runs the user's code.
    let r;
    try { r = LANG.ide ? await LANG.ide(m) : { none: true }; }
    catch (e) { r = { error: String((e && e.message) || e).split("\n")[0].slice(0, 200) }; }
    postMessage(Object.assign({ type: "ide", id: m.id, op: m.op }, r));
  } else if (m.type === "pkg") {
    // Package manager request from the Packages window (only the Python runner answers with a list).
    let r;
    try { r = LANG.pkg ? await LANG.pkg(m) : { error: "This language has no package manager." }; }
    catch (e) { r = { error: String((e && e.message) || e) }; }
    postMessage(Object.assign({ type: "pkgres", id: m.id }, r));
  } else if (m.type === "run") {
    TAB = m.tabId === undefined ? null : m.tabId;
    PROJECT = m.project || [];
    FSINFO = m.fs || null;
    PKGS = m.pkgs || [];
    STDIN_FIXED = !!m.stdinFixed;
    DBGRUN = m.dbg || null;
    if (DBGRUN) { DBG.cmds.length = 0; if (DBG.sab) Atomics.store(dflag, 0, 0); }
    try {
      await LANG.run(m.code, m.canvas);
    } catch (e) {
      O.flush(); flushOut();
      if (typeof errLineOf === "function") { const n = errLineOf(e); if (n) post({ type: "errline", line: n, file: self.__errFile || "" }); }
      post({ type: "out", err: true, text: String((e && e.message) || e) + "\n" });
    } finally {
      O.flush(); E.flush(); flushOut(); gfxFlush();
      post({ type: "done" });
      DBGRUN = null;
    }
  }
};
`);

add("id", "w-py", String.raw`
// Phase 6: files mounted from the opened folder and when they were written, so only files the program changed or created go back to the folder
let MOUNTED = new Set();
const SNAP = new Map();
function syncBack() {
  const FS = pyodide.FS, base = "/home/pyodide", out = [], skip = new Set(["__pycache__", "node_modules", ".git"]);
  let total = 0, over = 0;
  const walk = (dir, rel) => {
    let names;
    try { names = FS.readdir(dir); } catch (e) { return; }
    for (const n of names) {
      if (n === "." || n === ".." || skip.has(n) || /\.pyc$/.test(n)) continue;
      const p = dir + "/" + n, r = rel ? rel + "/" + n : n;
      let st;
      try { st = FS.stat(p); } catch (e) { continue; }
      if (FS.isDir(st.mode)) { walk(p, r); continue; }
      if (!FS.isFile(st.mode)) continue;
      if (SNAP.get(r) === new Date(st.mtime).getTime()) continue;
      if (st.size > 2097152 || out.length >= 100 || total + st.size > 16777216) { over++; continue; }
      let data;
      try { data = FS.readFile(p); } catch (e) { continue; }
      total += data.length; out.push({ name: r, data });
    }
  };
  walk(base, "");
  if (out.length || over) post({ type: "fsync", changes: out, skipped: over });
}
/* friendly errors: turns Python's long traceback into the line, the error and a hint */
function friendlyPy(raw) {
  const lines = String(raw).replace(/\s+$/, "").split("\n");
  const last = lines[lines.length - 1].trim();
  const em = /^([A-Za-z_][\w.]*(?:Error|Exception|Exit|Interrupt|Warning)|StopIteration)\b:?\s*(.*)$/.exec(last);
  if (!em) return String(raw);
  const frames = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*File "<(?:exec|cronoff-main)>", line (\d+)(?:, in (.+))?$/.exec(lines[i]);
    if (!m) continue;
    let src = "";
    const nx = lines[i + 1];
    if (nx !== undefined && /^\s{4}\S/.test(nx) && !/^\s*File "/.test(nx) && !/^\s*[\^~]+\s*$/.test(nx)) src = nx.trim();
    frames.push({ line: m[1], fn: m[2] && m[2] !== "<module>" ? m[2] : "", src });
  }
  const name = em[1], text = em[2], where = frames[frames.length - 1];
  const hints = [
    [/expected an indented block/, "After a line that ends with a colon (if, for, def, else...) the next line must be indented. Press Tab at the start of that line."],
    [/unexpected indent/, "This line is indented, but nothing above asks for it. Remove the extra spaces at the start."],
    [/unindent does not match|inconsistent use of tabs/, "The spaces at the start of this line do not line up with the lines above it."],
    [/unterminated string literal|unterminated triple/, "A quote is missing its closing partner. Check this line for a missing \" or '."],
    [/was never closed/, "A bracket was opened but never closed. Look for a missing ) ] or }."],
    [/unmatched '/, "There is a closing bracket with no opening one. Check the brackets on this line."],
    [/expected ':'/, "Add a colon (:) at the end of this line."],
    [/^SyntaxError/, "Python cannot read this line. Look for a missing colon, quote or bracket on this line or the one just above it."],
    [/^NameError/, "Python does not know this name. Check the spelling (capital letters count), or create it before using it."],
    [/^UnboundLocalError/, "This name is used before it gets a value inside the function."],
    [/^ZeroDivisionError/, "You divided by zero."],
    [/^IndexError/, "That position does not exist in the list. The first item is number 0."],
    [/^KeyError/, "That key is not in the dictionary."],
    [/^ValueError/, "The value is the right kind but the wrong content, for example int(\"abc\")."],
    [/^TypeError/, "A value is the wrong kind for this, for example adding a number to text. Convert with str() or int()."],
    [/^AttributeError/, "That thing has no such name or method. Check the spelling."],
    [/^RecursionError/, "A function keeps calling itself and never stops."],
    [/^FileNotFoundError/, "That file does not exist here. Files do not carry over between runs in the browser."],
    [/^EOFError/, "The program asked for more input than the Input box holds. Add lines to the Input box (under the editor) and run again."],
  ];
  const key = name + ": " + text;
  const hint = (hints.find((h) => h[0].test(key)) || [])[1];
  let out = "";
  if (where) {
    out += "Error on line " + where.line + (where.fn ? " (inside " + where.fn + ")" : "") + "\n";
    if (where.src) out += "    " + where.src + "\n";
  }
  out += name + (text ? ": " + text : "") + "\n";
  if (frames.length > 1) {
    const f = frames[frames.length - 2];
    out += "It was called from line " + f.line + (f.src ? ":  " + f.src : "") + "\n";
  }
  if (hint) out += "\nHint: " + hint + "\n";
  return out.replace(/\n+$/, "");
}

let pyodide;
const JEDI = { p: null, fn: null };   // Phase 10: the smart-completion engine, loaded on first use
// ---- Pyodide start-up: ONE pinned version (PYO_VERSION), files checked BEFORE loadPyodide, same version from the CDN as fallback.
const PYO_NEEDED = ["pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
// "" when every needed file under base b exists and is not a web page, else a short reason.
async function pyoCheck(b) {
  for (const f of PYO_NEEDED) {
    let r;
    try { r = await fetch(b + f, { method: "HEAD", cache: "no-store" }); }
    catch (e) {
      // A HEAD request never reaches the service worker, so offline it always fails. Try a normal GET: the saved copy answers it.
      try { r = await fetch(b + f, { cache: "no-store" }); if (r.body) r.body.cancel(); } catch (e2) { return f + ": unreachable (blocked or offline)"; }
    }
    if (!r.ok) return f + ": HTTP " + r.status;
    const ct = (r.headers.get("content-type") || "").toLowerCase();
    if (ct.indexOf("text/html") >= 0) return f + ": got a web page instead of the file";
  }
  try {
    const r = await fetch(b + "pyodide-lock.json", { cache: "no-store" });
    const v = (await r.json()).info.version;
    if (v !== PYO_VERSION) return "pyodide-lock.json is version " + v + ", need " + PYO_VERSION;
  } catch (e) { return "pyodide-lock.json: not valid JSON"; }
  return "";
}
// Fetches python_stdlib.zip ourselves and checks it really is the standard library. Pyodide swallows a bad stdlib
// (it only logs it) and then dies with exit(1), so a bad copy is found here, with a reason, before Pyodide starts.
// First the normal way; if that copy is bad, once more straight from the network (?nosw=1 skips the service worker).
async function pyoStdlib(b) {
  const why = [];
  for (const q of ["", "?nosw=1"]) {
    try {
      const r = await fetch(b + "python_stdlib.zip" + q, { cache: "no-store" });
      if (!r.ok) { why.push((q ? "network " : "") + "HTTP " + r.status); continue; }
      const buf = await r.arrayBuffer(), u8 = new Uint8Array(buf);
      if (u8.length < 1000000) { why.push((q ? "network " : "") + "only " + u8.length + " bytes"); continue; }
      if (u8[0] !== 0x50 || u8[1] !== 0x4b || u8[2] !== 3 || u8[3] !== 4) { why.push((q ? "network " : "") + "not a zip file (" + u8.length + " bytes)"); continue; }
      if (new TextDecoder("latin1").decode(u8).indexOf("encodings/__init__.py") < 0) { why.push((q ? "network " : "") + "zip has no standard library inside"); continue; }
      if (q) { await pyoReset(); }   // the saved copy was bad: drop it
      return { url: URL.createObjectURL(new Blob([buf], { type: "application/zip" })), bytes: u8.length };
    } catch (e) { why.push((q ? "network " : "") + "fetch failed: " + String((e && e.message) || e).slice(0, 80)); }
  }
  throw new Error("python_stdlib.zip is bad (" + why.join("; ") + ")");
}
// Loads from base b. Any asset failure (Emscripten exit(1) / abort) becomes a normal Error that includes what Python / Pyodide reported.
async function pyoLoad(b, mode) {   // mode 0 normal, 1 plain, 2 Pyodide fetches its own standard library, 3 standard library straight from the network
  const said = [], std = await pyoStdlib(b);
  self.loadPyodide = undefined; self._createPyodideModule = undefined;   // a failed earlier attempt must not leak into this one
  await loadScript(b + "pyodide.js");
  if (cdnHash(b + "pyodide.asm.js")) await loadScript(b + "pyodide.asm.js");   // pyodide.js would fetch it without a check
  if (typeof self.loadPyodide !== "function") throw new Error("pyodide.js loaded but loadPyodide is missing");
  const o = mode === 1 ? { indexURL: b, stdLibURL: std.url }
    : mode === 2 ? { indexURL: b, lockFileURL: b + "pyodide-lock.json" }
    : mode === 3 ? { indexURL: b, stdLibURL: b + "python_stdlib.zip?nosw=1" }
    : { indexURL: b, lockFileURL: b + "pyodide-lock.json", stdLibURL: std.url, checkAPIVersion: true };
  const note = (t) => { t = String(t).replace(/\s+/g, " ").trim(); if (t && said.length < 30 && said.indexOf(t) < 0) said.push(t.slice(0, 300)); };
  o.stderr = note;
  const ce = console.error;
  console.error = (...a) => { note(a.map((x) => (x && x.message) || x).join(" ")); try { ce.apply(console, a); } catch (e) {} };   // Pyodide logs a failed stdlib install here
  try {
    return await self.loadPyodide(o);
  } catch (e) {
    const m = String((e && e.message) || e).split("\n")[0];
    const exited = (e && e.name === "ExitStatus") || /exit\(\d+\)|Program terminated|abort/i.test(m);
    const fatal = said.filter((x) => /error|fatal|cannot|no module|unable|failed/i.test(x));
    throw new Error((exited ? "Python " + PYO_VERSION + " files could not be loaded (" + m + ")" : m) + (fatal.length ? " | Python said: " + fatal.slice(0, 4).join(" / ") : said.length ? " | Python said: " + said.slice(-3).join(" / ") : ""));
  } finally { console.error = ce; }
}
function pyoEnv() {
  const n = self.navigator || {};
  return "isolated=" + self.crossOriginIsolated + ", wasm=" + (typeof WebAssembly === "object") + ", mem=" + (n.deviceMemory || "?") + "GB, cores=" + (n.hardwareConcurrency || "?") + ", " + String(n.userAgent || "").slice(0, 120);
}
// Saved copies (service worker caches, browser cache) can be stale or broken from an older deploy. Drop them all.
async function pyoReset() {
  try { for (const k of await caches.keys()) if (/^cronoff-(vendor|pyodide|libs)/.test(k)) await caches.delete(k); } catch (e) {}
}
async function pyoStart() {
  try { return await pyoStartOnce(); }
  catch (e1) {
    await pyoReset();   // last resort: forget every saved runtime file and fetch them again from the network
    try { return await pyoStartOnce(); }
    catch (e2) { e2.message += "\n(retried once after clearing saved runtime files)"; throw e2; }
  }
}
async function pyoStartOnce() {
  const notes = [];
  for (const b of BASES) {
    const where = b.indexOf("/vendor/") >= 0 ? "this site" : "CDN";
    const bad = await pyoCheck(b);
    if (bad) { notes.push(where + ": " + bad); continue; }
    for (const mode of [0, 1, 2, 3]) {   // other tries: plainest options, then Pyodide loading its own standard library, then straight from the network
      try { const py = await pyoLoad(b, mode); RUNTIME_SRC = where === "CDN" ? "the internet (CDN)" : "this site"; return py; }
      catch (e) {
        const msg = String((e && e.message) || e);
        notes.push(where + ["", " (plain)", " (own stdlib)", " (network)"][mode] + ": " + msg.split("\n")[0].slice(0, 190));
        if (mode === 0 && msg.indexOf("init_fs_encoding") >= 0) break;   // files are fine but this Python build cannot start on this device: other options will not help
      }
    }
  }
  // Last resort: a newer Pyodide (different Python build) from the CDN. Some devices cannot start the pinned build at all.
  if (typeof PYO_FALLBACK === "string" && PYO_FALLBACK) {
    try {
      self.loadPyodide = undefined; self._createPyodideModule = undefined;
      await loadScript(PYO_FALLBACK + "pyodide.js");
      await loadScript(PYO_FALLBACK + "pyodide.asm.js");
      const py = await self.loadPyodide({ indexURL: PYO_FALLBACK });
      RUNTIME_SRC = "the internet (CDN, newer Python build)";
      return py;
    } catch (e) { notes.push("newer Python from CDN: " + String((e && e.message) || e).split("\n")[0].slice(0, 190)); }
  }
  throw new Error("Python " + PYO_VERSION + " not available\nEnv: " + pyoEnv() + "\n" + notes.map((x) => "- " + x).join("\n") + "\nIf you run this site: GitHub > Actions > Cronoff tasks > fetch-language-files (see SETUP-RUNTIMES.md).");
}
// ---- Packages: micropip (pure-Python wheels from PyPI) + Pyodide's own packages. Files are saved by the service worker for offline use.
let micropipP = null;
function getMicropip() {
  if (!micropipP) { micropipP = pyodide.loadPackage("micropip").then(() => { pyodide.runPython("import warnings\nwarnings.filterwarnings('ignore', module='micropip')"); return pyodide.pyimport("micropip"); }); micropipP.catch(() => { micropipP = null; }); }
  return micropipP;
}
function pipWhy(e, spec) {
  const raw = String((e && e.message) || e).trim();
  const last = (raw.split("\n").filter((x) => x.trim()).pop() || raw).trim();
  if (/Unsupported content type|find metadata|Not Found|404/i.test(raw) && !/pure Python 3 wheel/i.test(raw)) return "Cannot find \"" + spec + "\" on PyPI. Check the spelling on pypi.org.";
  if (/pure Python 3 wheel|No matching distribution|find a pure/i.test(raw)) return "Cannot install \"" + spec + "\": it is not a pure-Python package (it needs compiled C or Rust code, which browsers cannot run), or that name or version does not exist. Check the spelling on pypi.org.";
  if ((self.navigator && navigator.onLine === false) || /Failed to fetch|NetworkError|Load failed|ERR_INTERNET/i.test(last)) return "Cannot download \"" + spec + "\": no connection, and it was not saved for offline use yet. Connect to the internet once to install it.";
  return "Cannot install \"" + spec + "\": " + last.slice(0, 300);
}
async function pipList() {
  await getMicropip();
  const j = pyodide.runPython("import json, micropip\njson.dumps([[p.name, p.version, str(p.source)] for p in micropip.list().values()])");
  return JSON.parse(j).map((a) => ({ name: a[0], version: a[1], source: a[2] }));
}
const pipNorm = (s) => String(s).toLowerCase().replace(/[-_.]+/g, "-");
// Before a run: install any saved package that is not loaded yet in this runner.
async function ensurePkgs(specs) {
  let have = null;
  for (const spec of specs) {
    const nm = pipNorm(String(spec).split(/[\[<>=!~;\s]/)[0]);
    if (have === null) { try { have = new Set((await pipList()).map((p) => pipNorm(p.name))); } catch (e) { have = new Set(); } }
    if (have.has(nm)) continue;
    emit("[packages] installing " + spec + " ...\n");
    try { const mp = await getMicropip(); await mp.install(spec); have.add(nm); }
    catch (e) { emit("[packages] " + pipWhy(e, spec) + "\n", true); }
  }
}
const LANG = {
  async init() {
    pyodide = await pyoStart();
    pyodide.setStdout({ raw: O.handle });
    pyodide.setStderr({ raw: E.handle });
    // one line per read: the "stdin" option with autoEOF off kept asking until its buffer was full, so a correct program was
    // told it ran out of input. A long line is handed over in pieces, so nothing is cut.
    this._stdin = () => {
      let left = null;
      pyodide.setStdin({ read: (buf) => {
        if (!left) { const s = readLine(); if (s === null) return 0; left = new TextEncoder().encode(s + "\n"); }
        const n = Math.min(left.length, buf.length);
        buf.set(left.subarray(0, n));
        left = n < left.length ? left.subarray(n) : null;
        return n;
      } });
    };
    this._stdin();
    pyodide.registerJsModule("gfx", gfxApi);   // import gfx
    // each look-alike gets its own namespace so their helpers do not clash
    pyodide.runPython(PYGAME, { globals: pyodide.globals.get("dict")() });   // import pygame
    pyodide.runPython(TURTLE, { globals: pyodide.globals.get("dict")() });   // import turtle
    pyodide.runPython(PREP);                   // time.sleep, requests, matplotlib, asyncio.run helpers
    // remembers the clean state; called before every run so one program cannot break the next
    this._reset = pyodide.runPython([
      "def _make():",
      "    import sys, os, builtins, types, importlib",
      "    std = (sys.stdin, sys.stdout, sys.stderr)",
      "    names = dict(builtins.__dict__)",
      "    env, cwd, argv, depth = dict(os.environ), os.getcwd(), list(sys.argv), sys.getrecursionlimit()",
      "    funcs = (types.FunctionType, types.BuiltinFunctionType, types.MethodType, type, types.ModuleType)",
      "    plain = (int, float, complex, str, bytes, bool, tuple)",
      "    members = (types.FunctionType, staticmethod, classmethod, property)",
      "    skip = ('sys', '__main__', 'builtins', 'js', 'micropip', 'pyodide', 'pyodide_js')",
      "    gone = object()",
      "    saved = []",
      "    def remember(imports):",
      "        # import what the program uses first, so its own changes to those modules can be undone",
      "        for n in imports:",
      "            if n not in ('this', 'antigravity'):",
      "                try:",
      "                    importlib.import_module(n)",
      "                except BaseException:",
      "                    pass",
      "        table = dict(sys.modules)",
      "        mods, classes = [], []",
      "        for name, m in table.items():",
      "            d = getattr(m, '__dict__', None)",
      "            if name.startswith('_') or name.split('.')[0] in skip or not isinstance(d, dict):",
      "                continue",
      "            old = dict(d)",
      "            mods.append((d, old))",
      "            for k, v in old.items():",
      "                if not k.startswith('_') and isinstance(v, type) and v.__module__ == name:",
      "                    classes.append((v, dict(v.__dict__)))",
      "        saved[:] = [(table, mods, classes, list(sys.path))]",
      "    def restore():",
      "        if not saved:",
      "            return",
      "        table, mods, classes, path = saved.pop()",
      "        for n, m in table.items():",
      "            if sys.modules.get(n) is not m:",
      "                sys.modules[n] = m",
      "        for d, old in mods:",
      "            for k, v in old.items():",
      "                if k.startswith('_'):",
      "                    continue",
      "                now = d.get(k, gone)",
      "                if now is not v and (isinstance(v, funcs) or (isinstance(v, plain) and (now is gone or isinstance(now, plain)))):",
      "                    d[k] = v",
      "        for cls, old in classes:",
      "            now = cls.__dict__",
      "            try:",
      "                for k, v in old.items():",
      "                    if isinstance(v, members) and now.get(k) is not v:",
      "                        setattr(cls, k, v)",
      "                for k in list(now):",
      "                    if k not in old and not k.startswith('_') and isinstance(now[k], members):",
      "                        delattr(cls, k)",
      "            except BaseException:",
      "                pass",
      "        sys.path[:] = path",
      "    def reset():",
      "        # builtins first, with methods only: a program may have replaced any name the rest of this needs",
      "        d = builtins.__dict__",
      "        d.update(names)",
      "        for k in [*d]:",
      "            if k not in names:",
      "                del d[k]",
      "        restore()",
      "        sys.stdin, sys.stdout, sys.stderr = std",
      "        os.environ.clear()",
      "        os.environ.update(env)",
      "        os.chdir(cwd)",
      "        sys.argv[:] = argv",
      "        sys.setrecursionlimit(depth)",
      "        if 'random' in sys.modules:",
      "            sys.modules['random'].seed()",
      "    reset.remember = remember",
      "    return reset",
      "_make()",
    ].join("\n"), { globals: pyodide.globals.get("dict")() });
    return "Python " + pyodide.runPython("import platform\nplatform.python_version()");
  },
  check(code) {
    if (typeof pyodide === "undefined" || !pyodide) return [];
    if (!this._chk) {
      pyodide.runPython("def _cronoff_check(code):\n    import ast\n    try:\n        compile(code, '<exec>', 'exec', flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)\n    except SyntaxError as e:\n        return [e.lineno or 1, e.offset or 0, e.msg or 'invalid syntax']\n    return None");
      this._chk = pyodide.globals.get("_cronoff_check");
    }
    const r = this._chk(code);
    if (!r) return [];
    const a = r.toJs(); r.destroy();
    return [{ line: a[0], col: a[1], msg: String(a[2]) }];
  },
  // Phase 10: Jedi (pure Python, from /vendor/jedi/) runs here, in the Python worker, so typing never waits for it. Loaded on the first request only.
  async ide(m) {
    if (!JEDI.fn) {
      if (!JEDI.p) {
        JEDI.p = (async () => {
          for (const f of ["parso-0.8.7-py2.py3-none-any.whl", "jedi-0.20.1-py2.py3-none-any.whl"]) {
            const r = await fetch(m.base + f);
            if (!r.ok) throw new Error(f + ": HTTP " + r.status);
            if ((r.headers.get("content-type") || "").toLowerCase().indexOf("text/html") >= 0) throw new Error(f + ": got a web page instead of the file");
            pyodide.unpackArchive(await r.arrayBuffer(), "wheel");
          }
          pyodide.runPython(IDE_PY);
          JEDI.fn = pyodide.globals.get("_cronoff_ide");
          JEDI.fn("complete", "import os\nos.", 2, 3);   // warm-up: the first call reads the standard-library stubs
        })();
        JEDI.p.catch(() => { JEDI.p = null; });
      }
      await JEDI.p;
    }
    if (m.op === "load") return { ok: true };
    return { data: JSON.parse(JEDI.fn(m.op, m.code, m.line, m.col, m.word || "")) };
  },
  async pkg(m) {
    const log = (t) => postMessage({ type: "pkglog", id: m.id, text: t });
    try {
      if (m.action === "list") return { list: await pipList() };
      log("Loading micropip ...");
      const mp = await getMicropip();
      if (m.action === "install") {
        log("Installing " + m.spec + " ...");
        await mp.install(m.spec);
      } else if (m.action === "remove") {
        try { if (typeof mp.uninstall === "function") await mp.uninstall(String(m.spec).split(/[\[<>=!~;\s]/)[0]); } catch (e) {}
      }
      return { ok: true, list: await pipList() };
    } catch (e) { return { error: pipWhy(e, m.spec || "micropip") }; }
  },
  async run(code) {
    this._reset();
    this._stdin();   // nothing unread from the previous run
    const g = pyodide.globals.get("dict")();
    g.set("__name__", "__main__");             // so ${B}if __name__ == "__main__":${B} runs
    try {
      // pygame, turtle and gfx are built in here; do not download the real ones
      let found = [];
      const own = new Set();
      if (PROJECT.length) {      // tabs work together + Phase 6 folder: every file is written next to the program (folders keep their paths), so ${B}import utils${B} and ${B}import pkg.mod${B} work
        const mods = new Set(), FS = pyodide.FS, base = "/home/pyodide", now = new Set();
        const okName = (n) => typeof n === "string" && n && n.length < 400 && n.indexOf("\0") < 0 && n[0] !== "/" && n.split("/").every((x) => x && x !== "." && x !== "..");
        for (const f of PROJECT) if (okName(f.name)) now.add(f.name);
        for (const n of MOUNTED) if (!now.has(n)) { try { FS.unlink(base + "/" + n); } catch (e) {} SNAP.delete(n); }   // a file that is no longer in the project must not stay importable
        MOUNTED = now;
        for (const f of PROJECT) {
          if (!okName(f.name)) continue;
          const parts = f.name.split("/");
          try {
            let d = base;
            for (let i = 0; i < parts.length - 1; i++) { d += "/" + parts[i]; try { FS.mkdir(d); } catch (e) {} }
            FS.writeFile(base + "/" + f.name, f.data || f.code || "");
            SNAP.set(f.name, new Date(FS.stat(base + "/" + f.name).mtime).getTime());
          } catch (e) {}
          const mm = parts.length === 1 ? /^([A-Za-z_]\w*)\.py$/.exec(parts[0]) : /^([A-Za-z_]\w*)$/.exec(parts[0]);
          if (mm) { mods.add(mm[1]); own.add(mm[1]); }
        }
        let extra = "";
        if (FSINFO && FSINFO.dir) extra = "\n_d = " + JSON.stringify(base + "/" + FSINFO.dir) + "\nif _d not in sys.path:\n    sys.path.insert(0, _d)";
        pyodide.runPython("import sys, importlib\nsys.dont_write_bytecode = True\nfor _n in " + JSON.stringify(Array.from(mods)) + ":\n    for _k in [k for k in list(sys.modules) if k == _n or k.startswith(_n + '.')]:\n        sys.modules.pop(_k, None)\nif '/home/pyodide' not in sys.path:\n    sys.path.insert(0, '/home/pyodide')" + extra + "\nimportlib.invalidate_caches()");
      }
      post({ type: "clock", on: false });
      if (PKGS.length) await ensurePkgs(PKGS);
      try { found = pyodide.pyodide_py.code.find_imports(code).toJs(); } catch (e) {}
      const need = found.filter((n) => !["pygame", "turtle", "gfx"].includes(n) && !own.has(n));
      if (need.length) await pyodide.loadPackagesFromImports(need.map((n) => "import " + n).join("\n"));
      code = await pyodide.globals.get("_cronoff_prep")(code);
      this._reset.remember(found.filter((n) => !own.has(n)));   // undone before the next run
      post({ type: "clock", on: true });
      if (DBGRUN) {      // Phase 11: the same program, run under the step debugger
        if (!self.__dbgPy) { pyodide.globals.set("_cronoff_dbg_src", DBG_PY); pyodide.runPython("exec(compile(_cronoff_dbg_src, '<cronoff-debug>', 'exec'))"); self.__dbgPy = true; }
        const host = {
          post: (t) => dbgPost(JSON.parse(t)),
          take: () => { const c = dbgTake(); return c ? JSON.stringify(c) : ""; },
          wait: () => JSON.stringify(dbgWait()),
          flush: dbgFlush,
          waitAsync: async () => JSON.stringify(await dbgNextAsync()),
          readLine: () => dbgReadLineAsync(),
        };
        const dfiles = { "<cronoff-main>": DBGRUN.name };
        for (const f of PROJECT) if (typeof f.name === "string" && /\.py$/.test(f.name) && f.name !== DBGRUN.name) dfiles["/home/pyodide/" + f.name] = f.name;
        const dfn = pyodide.globals.get(DBG.sab ? "_cronoff_dbg_run" : "_cronoff_dbg_run_gen");
        try { await dfn(code, g, host, JSON.stringify({ entry: !!DBGRUN.entry, bps: DBGRUN.bps || {}, watches: DBGRUN.watches || [], files: dfiles })); }
        finally { try { dfn.destroy(); } catch (e) {} }
      } else await pyodide.runPythonAsync(code, { globals: g });
    } catch (e) {
      const rawMsg = String((e && e.message) || e);
      const last = rawMsg.trim().split("\n").pop();
      if (/^SystemExit/.test(last)) return;    // sys.exit() / exit() end the program quietly
      const msg = friendlyPy(rawMsg);
      if (/No module named 'tkinter'/.test(last)) throw new Error(msg + "\n\ntkinter does not work in the browser. For windows use turtle, pygame or gfx instead.");
      if (/^ModuleNotFoundError/.test(last)) throw new Error(msg + "\n\nTip: for a package from PyPI press Packages (top bar) and install it there. It then loads in every run, and works offline. In code you can also run:\nimport micropip\nawait micropip.install('package-name')");
      throw new Error(msg);
    } finally {
      g.destroy();
      if (FSINFO && FSINFO.sync) { try { syncBack(); } catch (e) {} }
    }
  },
};
`);

add("id", "w-js", String.raw`
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

// Prints values roughly the way Node does: strings raw at the top level, objects expanded.
const INS_ITEMS = 100, INS_STR = 10000, INS_CHARS = 100000;   // cut while collecting, not after
function ins(v, d, seen, left) {
  left = left || { n: INS_CHARS };
  if (typeof v === "string") return !d ? v : v.length > INS_STR ? "'" + v.slice(0, INS_STR) + "'... " + (v.length - INS_STR) + " more characters" : "'" + v + "'";
  if (v === null || v === undefined) return String(v);
  if (typeof v === "bigint") return v + "n";
  if (typeof v === "function") return "[Function" + (v.name ? ": " + v.name : " (anonymous)") + "]";
  if (typeof v === "symbol") return v.toString();
  if (typeof v !== "object") return String(v);
  if (v instanceof Error) return d ? "[" + v.name + ": " + v.message + "]" : v.name + ": " + v.message;
  if (v instanceof Date) return isNaN(v) ? "Invalid Date" : v.toISOString();
  if (seen.indexOf(v) >= 0) return "[Circular]";
  if (d > 3) return Array.isArray(v) ? "[Array]" : "[Object]";
  seen = seen.concat([v]);
  const q = (x) => {
    if (left.n <= 0) return "...";
    const t = ins(x, d + 1, seen, left);
    if (x === null || typeof x !== "object") left.n -= t.length + 2;
    return t;
  };
  const head = (it) => { const o = []; for (const x of it) { if (o.length >= INS_ITEMS) break; o.push(x); } return o; };
  let items, total = 0, pre = "", open = "{", close = "}";
  if (Array.isArray(v)) { total = v.length; items = v.slice(0, INS_ITEMS).map(q); open = "["; close = "]"; }
  else if (ArrayBuffer.isView(v) && typeof v.subarray === "function") { total = v.length; pre = v.constructor.name + "(" + v.length + ") "; items = Array.from(v.subarray(0, INS_ITEMS), q); open = "["; close = "]"; }
  else if (v instanceof Map) { total = v.size; pre = "Map(" + v.size + ") "; items = head(v).map((e) => q(e[0]) + " => " + q(e[1])); }
  else if (v instanceof Set) { total = v.size; pre = "Set(" + v.size + ") "; items = head(v).map(q); }
  else {
    const keys = Object.keys(v);
    total = keys.length;
    items = keys.slice(0, INS_ITEMS).map((k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : "'" + k + "'") + ": " + q(v[k]));
    const cn = v.constructor && v.constructor.name;
    if (cn && cn !== "Object") pre = cn + " ";
  }
  if (total > INS_ITEMS) items.push("... " + (total - INS_ITEMS) + " more items");
  if (!items.length) return pre + open + close;
  const one = pre + open + " " + items.join(", ") + " " + close;
  if (one.length <= 72 && one.indexOf("\n") < 0) return one;
  const pad = "  ".repeat(d + 1);
  return pre + open + "\n" + items.map((s) => pad + s).join(",\n") + "\n" + "  ".repeat(d) + close;
}
// Line of the user's code that a runtime error came from (the code runs inside a function that adds 2 lines on top).
// self.__errFile = the tab the error is in when it is not the one that was run ("" = the run one).
function errLineOf(e) {
  self.__errFile = "";
  if (e && e.cronoffAt) { self.__errFile = e.cronoffAt.file; return e.cronoffAt.line; }
  const st = String((e && e.stack) || "");
  const a = /<anonymous>:(\d+):\d+/.exec(st), b = /cronoff-mod:([^\s:()]+):(\d+):\d+/.exec(st);
  if (b && (!a || b.index < a.index)) { self.__errFile = b[1]; return Math.max(0, +b[2] - 2); }
  return a ? Math.max(0, +a[1] - 2) : 0;
}
// Syntax check with the sucrase parser (the same file that removes TypeScript types). Loaded on first use.
let sucraseBad = false;
function sucraseCheck(code, transforms) {
  if (typeof sucrase === "undefined" && !sucraseBad) { try { importScripts(BASE + "ts.js"); } catch (e) { sucraseBad = true; } }
  if (typeof sucrase === "undefined") return [];
  try { sucrase.transform(code, { transforms }); return []; }
  catch (e) { return e && e.loc ? [{ line: e.loc.line, col: e.loc.column, msg: String(e.message).replace(/\s*\(\d+:\d+\)\s*$/, "") }] : []; }
}
// ---- npm packages: import _ from "lodash" / require("lodash") / await import("lodash") load from esm.sh (the service worker saves them for offline use).
const ESM = "https://esm.sh/";
const tabHasModule = (spec, proj) => { const want = String(spec).replace(/^\.?\//, ""); return proj.some((f) => [want, want + ".js", want + ".ts", want + ".json", want + "/index.js"].includes(f.name)); };
function scanNpm(sources, proj) {
  const found = new Set();
  const add = (sp) => {
    if (!sp || /^[./]/.test(sp)) return;
    if (!/^https:\/\//.test(sp) && !/^(@[\w.~-]+\/)?[\w.~-]+(@[^\s"'\/]+)?(\/[^\s"']*)?$/.test(sp)) return;   // must look like a package name or an https URL
    if (!/^https:/.test(sp) && sp.split("/").some((p) => p === "." || p === "..")) return;
    if (tabHasModule(sp, proj)) return;
    found.add(sp);
  };
  for (const src of sources) {
    let m;
    const a = /\b(?:import|export)\b[^'"${B};]*?\bfrom\s*["']([^"'\n]+)["']|\bimport\s*["']([^"'\n]+)["']/g;
    while ((m = a.exec(src))) add(m[1] || m[2]);
    const b = /\b(?:require|import)\s*\(\s*["']([^"'\n]+)["']\s*\)/g;
    while ((m = b.exec(src))) add(m[1]);
  }
  return Array.from(found).slice(0, 20);
}
// An ES module namespace made to work for both import x from "pkg" (default) and require("pkg") (the default export, callable if it is a function).
function wrapNs(ns) {
  const d = ns.default;
  const w = typeof d === "function" ? function (...a) { return d.apply(this, a); } : {};
  const put = (k, v) => { try { Object.defineProperty(w, k, { value: v, enumerable: true, configurable: true, writable: true }); } catch (e) {} };
  if (d && (typeof d === "object" || typeof d === "function")) for (const k of Object.keys(d)) put(k, d[k]);
  for (const k of Object.keys(ns)) if (k !== "default") put(k, ns[k]);
  put("default", d === undefined ? ns : d);
  Object.defineProperty(w, "__esModule", { value: true });
  return w;
}
async function loadNpm(spec, mods, errs) {
  if (Object.prototype.hasOwnProperty.call(mods, spec)) return;
  delete errs[spec];
  const url = /^https:\/\//.test(spec) ? spec : ESM + spec;
  const slow = setTimeout(() => emit("[npm] loading " + spec + " ...\n"), 1500);   // a saved copy loads silently
  try {
    mods[spec] = wrapNs(await import(url));
    post({ type: "npm", spec, ok: true });
  } catch (e) {
    const off = self.navigator && navigator.onLine === false;
    errs[spec] = new Error("Cannot load npm module \"" + spec + "\" from esm.sh: " + (off ? "you are offline and it was not saved yet. Open it once while online." : "check the name and version (" + String((e && e.message) || e).slice(0, 120) + ")"));
    post({ type: "npm", spec, ok: false });
  } finally { clearTimeout(slow); }
}
function report(e) {
  if (e && e.dbgStop) return;
  if (DBGRUN && !JD.async) { try { JD.postmortem(e); } catch (x) {} }   // Phase 11: an error nobody caught stops the debugger where it was thrown
  { const n = errLineOf(e); if (n) post({ type: "errline", line: n, file: self.__errFile || "" }); }
  emit((e && e.name ? e.name + ": " + e.message : ins(e, 0, [])) + "\n", true);
}

// ================= Phase 11: step debugger for JavaScript =================
// The code is parsed with acorn and a small hook is added before every statement (same lines, nothing moves). Each function also
// gets an enter / exit hook so the call stack is known. Variables are read with a direct eval from inside the hook, so they are the
// real ones. Shared-memory mode: the hook blocks the worker (Atomics.wait) while paused. Fallback mode: hooks in async code ${B}await${B}.
class DbgStop extends Error { constructor() { super("stopped"); this.dbgStop = true; } }
const JD = {
  on: false, async: false, meta: [], fns: [], bps: {}, lines: [], watches: [], mode: "run", stepF: null, top: null, lf: null, ll: 0, li: -9,
  stop: false, n: 0, refs: new Map(), nref: 0, frames: [], seen: new WeakMap(), file: "main", entry: false, entered: false,
  e(fid) {
    const f = { fid, name: this.fns[fid] ? this.fns[fid].name : "(main)", parent: this.top, dead: false, line: this.fns[fid] ? this.fns[fid].line : 1, id: 0, ev: null };
    this.top = f;
    return f;
  },
  x(f) {
    f.dead = true;
    if (this.top === f) this.top = f.parent;
    // stepping out of (or over the end of) a function: stop in the caller, on the line of the call, like other debuggers do
    if (this.on && !this.async && !this.stop && (this.mode === "out" || this.mode === "over") && f === this.stepF) {
      const p = f.parent;
      if (p && !p.dead && p.ev) { this.top = p; this.pauseSync(p, "step"); }
    }
  },
  c(err, f) {                                  // an error is passing through frame f: remember the stack the first time it is seen
    if (err === null || (typeof err !== "object" && typeof err !== "function") || this.seen.has(err)) return;
    const snap = []; let r = f;
    while (r && snap.length < 60) { snap.push({ name: r.name, line: r.line, id: r.id, ev: r.ev }); r = r.parent && !r.parent.dead ? r.parent : null; }
    this.seen.set(err, snap);
  },
  due(f) {                                     // should the program stop before this statement for a step?
    const m = this.mode;
    if (m === "in") return true;
    if (m === "over") return f === this.stepF || this.stepF.dead;
    if (m === "out") return this.stepF.dead;
    return false;
  },
  k(id, f, ev) {
    this.top = f; f.ev = ev; f.id = id;
    const mt = this.meta[id], line = mt.line;
    f.line = line;
    if (this.stop) throw new DbgStop();
    if (DBG.sab ? Atomics.load(dflag, 0) === 1 : DBG.cmds.length) this.poll();
    const same = f === this.lf && line === this.ll && id === this.li + 1;   // the next statement on the same line is not a new stop
    this.lf = f; this.ll = line; this.li = id;
    if (mt.dbg) return true;
    if (this.async && !(++this.n & 1023)) this.yieldNow = true;
    if (this.yieldNow) return true;
    if (same) return false;
    if (this.bps[line] !== undefined) return true;
    return this.due(f);
  },
  why(id, f) {                                 // null = carry on, else the reason to pause
    const line = this.meta[id].line;
    if (this.meta[id].dbg) return "debugger";
    if (this.bps[line] !== undefined) {
      const c = this.bps[line];
      let ok = true;
      if (c) { try { ok = !!f.ev(c); } catch (e) { this.note = "Condition error: " + (e && e.message); ok = true; } }
      if (ok) return "breakpoint";
    }
    if (this.due(f)) return this.entry && !this.entered ? "entry" : "step";
    return null;
  },
  s(id, f) {                                   // shared-memory pause
    const r = this.why(id, f);
    if (!r) return;
    this.pauseSync(f, r);
  },
  async sa(id, f) {                            // fallback pause
    if (this.yieldNow) { this.yieldNow = false; await new Promise((res) => setTimeout(res, 0)); if (this.stop) throw new DbgStop(); this.drain(); }
    const r = this.why(id, f);
    if (!r) return;
    await this.pauseAsync(f, r);
  },
  poll() { let c; while ((c = dbgTake())) this.answer(c); },
  drain() { this.poll(); },
  list(f, snap) {
    if (snap) return snap;
    const out = []; let r = f;
    while (r && out.length < 60) { out.push({ name: r.name, line: r.line, id: r.id, ev: r.ev }); r = r.parent && !r.parent.dead ? r.parent : null; }
    return out;
  },
  message(reason, exc) {
    this.refs.clear(); this.nref = 0;
    const m = { ev: "paused", reason, file: this.file, line: this.frames[0].line,
      frames: this.frames.map((x, i) => ({ i, name: x.name, file: this.file, line: x.line })), vars: this.frameVars(0), watches: this.evalAll(0) };
    if (exc) m.exc = { type: (exc && exc.name) || typeof exc, msg: String((exc && exc.message) !== undefined ? exc.message : exc).slice(0, 300) };
    if (this.note) { m.note = this.note; this.note = ""; }
    return m;
  },
  pauseSync(f, reason, snap, exc) {
    this.entered = true;
    this.frames = this.list(f, snap);
    if (!this.frames.length) return;
    dbgFlush();
    dbgPost(this.message(reason, exc));
    for (;;) {
      const op = this.answer(dbgWait());
      if (op) { this.resume(op); dbgPost({ ev: "running" }); return; }
    }
  },
  async pauseAsync(f, reason, snap, exc) {
    this.entered = true;
    this.frames = this.list(f, snap);
    if (!this.frames.length) return;
    dbgFlush();
    dbgPost(this.message(reason, exc));
    for (;;) {
      const op = this.answer(await dbgNextAsync());
      if (op) { this.resume(op); dbgPost({ ev: "running" }); return; }
    }
  },
  resume(op) {
    this.refs.clear(); this.nref = 0;
    this.mode = op === "continue" ? "run" : op;
    this.stepF = this.top;                      // the frame that was paused
    this.frames = [];
  },
  answer(c) {
    const op = c && c.cmd;
    if (op === "continue" || op === "over" || op === "in" || op === "out") return op;
    if (op === "stop") { this.stop = true; throw new DbgStop(); }
    if (op === "cfg") this.configure(c);
    else if (op === "frame") dbgPost(Object.assign({ ev: "frame" }, this.frameVars(c.i | 0)));
    else if (op === "expand") dbgPost({ ev: "children", ref: c.ref, items: this.children(c.ref, c.level | 0 || 1) });
    else if (op === "watch") dbgPost({ ev: "watches", i: c.i | 0, items: this.evalAll(c.i | 0) });
    return null;
  },
  configure(c) {
    if (c.watches) this.watches = c.watches.map(String).slice(0, 50);
    if (c.bps) {
      const lst = c.bps[this.file] || [], map = {}, bpm = {};
      this.bps = {};
      for (const it of lst) {
        const ln = it[0] | 0, cond = it[1] || null;
        const nxt = this.lines.find((v) => v >= ln);
        if (nxt === undefined) { map[ln] = 0; continue; }
        map[ln] = nxt;
        if (this.bps[nxt] === undefined || !cond) this.bps[nxt] = cond;
      }
      bpm[this.file] = map;
      dbgPost({ ev: "bpmap", map: bpm });
    }
  },
  // ----- values -----
  ref(v) { this.refs.set(++this.nref, v); return this.nref; },
  tname(v) {
    if (v === null) return "null";
    const t = typeof v;
    if (t !== "object") return t;
    try { if (Array.isArray(v)) return "Array"; const c = v.constructor; return c && c.name ? c.name : "Object"; } catch (e) { return "Object"; }
  },
  cut(s) { return s.length > 200 ? s.slice(0, 200) + "\u2026" : s; },
  prim(v) {
    const t = typeof v;
    if (v === undefined) return "undefined";
    if (v === null) return "null";
    if (t === "string") return JSON.stringify(v.length > 200 ? v.slice(0, 200) + "\u2026" : v);
    if (t === "number") return Object.is(v, -0) ? "-0" : String(v);
    if (t === "bigint") return v + "n";
    if (t === "symbol") return v.toString();
    if (t === "function") { let nm = ""; try { nm = v.name; } catch (e) {} return "\u0192 " + (nm || "(anonymous)") + "()"; }
    return String(v);
  },
  entries(v) {                                 // children as [[key, value]] (never runs getters)
    try {
      if (Array.isArray(v) || ArrayBuffer.isView(v)) { const n = Math.min(v.length, 100), o = []; for (let i = 0; i < n; i++) o.push([String(i), v[i]]); return [o, v.length]; }
      if (v instanceof Map) { const o = []; for (const e of v) { if (o.length >= 100) break; o.push([this.shortKey(e[0]), e[1]]); } return [o, v.size]; }
      if (v instanceof Set) { const o = []; for (const e of v) { if (o.length >= 100) break; o.push(["\u2022", e]); } return [o, v.size]; }
      const keys = Object.keys(v), o = [];
      for (const k of keys.slice(0, 100)) { const d = Object.getOwnPropertyDescriptor(v, k); o.push([k, d && "get" in d && d.get ? "(getter)" : d ? d.value : undefined]); }
      return [o, keys.length];
    } catch (e) { return [[], 0]; }
  },
  shortKey(k) { return typeof k === "object" && k !== null ? this.tname(k) : this.prim(k); },
  short(v, d) {
    if (v === null || typeof v !== "object") return this.prim(v);
    try {
      if (v instanceof Date) return isNaN(v) ? "Invalid Date" : v.toISOString();
      if (v instanceof RegExp) return String(v);
      if (v instanceof Error) return this.cut(v.name + ": " + v.message);
      if (typeof Promise !== "undefined" && v instanceof Promise) return "Promise";
      const [it, n] = this.entries(v), tn = this.tname(v);
      if (d > 0) return Array.isArray(v) ? "Array(" + n + ")" : tn === "Object" ? "{\u2026}" : tn;
      const show = it.slice(0, 6).map((p) => (Array.isArray(v) || ArrayBuffer.isView(v) ? "" : p[0] + ": ") + this.short(p[1], d + 1));
      const body = show.join(", ") + (n > 6 ? ", \u2026" : "");
      if (Array.isArray(v) || ArrayBuffer.isView(v)) return this.cut(tn + "(" + n + ") [" + body + "]");
      if (v instanceof Map) return this.cut("Map(" + n + ") {" + body + "}");
      if (v instanceof Set) return this.cut("Set(" + n + ") {" + body + "}");
      return this.cut((tn === "Object" ? "" : tn + " ") + "{" + body + "}");
    } catch (e) { return "<unreadable>"; }
  },
  entry_for(name, v, level) {
    const e = { n: String(name), t: this.tname(v), v: this.short(v, 0), r: 0, c: 0 };
    if (v !== null && (typeof v === "object") && level < 8 && !(v instanceof Date) && !(v instanceof RegExp)) {
      const n = this.entries(v)[1];
      if (n) { e.r = this.ref(v); e.c = n; }
    }
    return e;
  },
  children(ref, level) {
    const v = this.refs.get(ref);
    if (v === undefined) return [];
    const [it, n] = this.entries(v);
    const out = it.map((p) => this.entry_for(p[0], p[1], level));
    if (n > it.length) out.push({ n: "\u2026", t: "", v: (n - it.length) + " more not shown", r: 0, c: 0 });
    return out;
  },
  frameVars(i) {
    const fr = this.frames[i];
    if (!fr || !fr.ev) return { i, locals: [], globals: [], module: true };
    const nm = this.meta[fr.id] ? this.meta[fr.id].names : { local: [], closure: [], global: [] };
    const read = (names, hideFn) => {
      const out = [];
      for (const n of names) {
        let v;
        try { v = fr.ev(n); } catch (e) { out.push({ n, t: "", v: "<not initialised>", r: 0, c: 0 }); continue; }
        if (hideFn && typeof v === "function") continue;
        out.push(this.entry_for(n, v, 0));
      }
      return out;
    };
    return { i, locals: read(nm.local, false), closure: read(nm.closure, true), globals: read(nm.global, true), module: false };
  },
  evalAll(i) {
    const fr = this.frames[i];
    return this.watches.map((expr) => {
      if (!fr || !fr.ev) return { expr, ok: false, err: "no frame" };
      try { const v = fr.ev(expr); const e = this.entry_for(expr, v, 0); e.expr = expr; e.ok = true; return e; }
      catch (e) { return { expr, ok: false, err: ((e && e.name) || "Error") + ": " + String((e && e.message) || e).slice(0, 150) }; }
    });
  },
  // an error nobody caught: stop where it was thrown (the stack was saved when it first passed through a function)
  postmortem(err) {
    const snap = err && (typeof err === "object" || typeof err === "function") ? this.seen.get(err) : null;
    if (!snap || !snap.length || this.stop) return;
    this.seen.delete(err);
    this.frames = snap;
    try { dbgFlush(); dbgPost(this.message("exception", err)); } catch (e) { return; }
    if (this.async) return this.pmAsync();
    for (;;) { const op = this.answer(dbgWait()); if (op) { this.frames = []; return; } }
  },
  async pmAsync() {
    for (;;) { const op = this.answer(await dbgNextAsync()); if (op) { this.frames = []; return; } }
  },
};

function dbgInstrument(src, sab) {
  if (typeof acorn === "undefined") importScripts(DBGBASE + "acorn/acorn.js");
  const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "script", locations: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true });
  const ins = [], meta = [], fns = [], lines = new Set();
  let seq = 0;
  const put = (pos, text) => ins.push({ pos, text, seq: seq++ });
  const pat = (p, out) => {
    if (!p) return;
    if (p.type === "Identifier") out.push(p.name);
    else if (p.type === "ObjectPattern") p.properties.forEach((q) => pat(q.type === "RestElement" ? q.argument : q.value, out));
    else if (p.type === "ArrayPattern") p.elements.forEach((q) => pat(q, out));
    else if (p.type === "AssignmentPattern") pat(p.left, out);
    else if (p.type === "RestElement") pat(p.argument, out);
  };
  const isFn = (n) => n.type === "FunctionDeclaration" || n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression";
  const varNames = (n, out) => {                // ${B}var${B}s of one function (not the ones of nested functions)
    if (!n || typeof n.type !== "string" || isFn(n)) return;
    if (n.type === "VariableDeclaration" && n.kind === "var") n.declarations.forEach((d) => pat(d.id, out));
    if (n.type === "ClassDeclaration" || n.type === "ClassExpression") return;
    for (const k in n) {
      const v = n[k];
      if (k === "type" || k === "loc") continue;
      if (Array.isArray(v)) v.forEach((x) => x && typeof x.type === "string" && varNames(x, out));
      else if (v && typeof v.type === "string") varNames(v, out);
    }
  };
  const blockDecls = (stmts, out) => {
    for (const s of stmts) {
      if (s.type === "VariableDeclaration" && s.kind !== "var") s.declarations.forEach((d) => pat(d.id, out));
      else if ((s.type === "ClassDeclaration" || s.type === "FunctionDeclaration") && s.id) out.push(s.id.name);
    }
  };
  const namesOf = (chain) => {
    const loc = [], clo = [], glo = [], seen = new Set();
    const add = (arr, ns) => ns.forEach((n) => { if (!seen.has(n) && !/^__(d|f|e|x)$/.test(n)) { seen.add(n); arr.push(n); } });
    let i = chain.length - 1;
    while (i >= 0 && chain[i].kind !== "program") { add(loc, chain[i].names); if (chain[i].kind === "fn") { i--; break; } i--; }
    for (; i >= 0; i--) if (chain[i].kind === "program") add(glo, chain[i].names); else add(clo, chain[i].names);
    return { local: loc, closure: clo, global: glo };
  };
  const hookText = (id, ctx) => sab
    ? "if(__d.k(" + id + ",__f,(__e)=>eval(__e)))__d.s(" + id + ",__f);"
    : ctx.await ? "if(__d.k(" + id + ",__f,(__e)=>eval(__e)))await __d.sa(" + id + ",__f);"
    : "__d.k(" + id + ",__f,(__e)=>eval(__e));";
  const hook = (st, chain, ctx) => {
    const id = meta.length;
    meta.push({ line: st.loc.start.line, names: namesOf(chain), dbg: st.type === "DebuggerStatement" });
    lines.add(st.loc.start.line);
    return hookText(id, ctx);
  };
  const kids = (n, f) => {
    for (const k in n) {
      if (k === "type" || k === "loc" || k === "start" || k === "end") continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach((x) => x && typeof x.type === "string" && f(x, k));
      else if (v && typeof v.type === "string") f(v, k);
    }
  };
  // a statement that is the body of if / for / while: braces are added so the hook only runs with it
  const single = (st, chain, ctx) => {
    if (!st) return;
    if (st.type === "BlockStatement" || st.type === "EmptyStatement") return stmt(st, chain, ctx);
    put(st.start, "{" + hook(st, chain, ctx));
    stmt(st, chain, ctx, true);
    put(st.end, "}");
  };
  const stmts = (list, chain, ctx) => { for (const s of list) stmt(s, chain, ctx); };
  const expr = (n, chain, ctx, hint) => {
    if (isFn(n)) return func(n, chain, ctx, hint);
    if (n.type === "ClassExpression" || n.type === "ClassDeclaration") return cls(n, chain, ctx);
    if (n.type === "VariableDeclarator" && n.init) { expr(n.init, chain, ctx, n.id.type === "Identifier" ? n.id.name : ""); return; }
    if (n.type === "AssignmentExpression" && n.right && n.left.type === "Identifier") { expr(n.right, chain, ctx, n.left.name); return; }
    if (n.type === "Property" || n.type === "MethodDefinition" || n.type === "PropertyDefinition") {
      const nm = n.key && !n.computed ? (n.key.name || String(n.key.value)) : "";
      if (n.value) expr(n.value, chain, ctx, nm);
      return;
    }
    kids(n, (c) => expr(c, chain, ctx));
  };
  const cls = (n, chain, ctx) => {
    if (n.superClass) expr(n.superClass, chain, ctx);
    const sc = n.id ? [{ kind: "block", names: [n.id.name] }] : [];
    const c2 = chain.concat(sc);
    for (const m of n.body.body) {
      if (m.type === "StaticBlock") {
        const nm = []; blockDecls(m.body, nm);
        const c3 = c2.concat([{ kind: "block", names: nm }]);
        stmts(m.body, c3, ctx);
      } else expr(m, c2, ctx);
    }
  };
  const func = (fn, chain, ctx, hint) => {
    const params = []; fn.params.forEach((p) => pat(p, params));
    fn.params.forEach((p) => expr(p, chain, ctx));      // default values may hold functions
    if (fn.body.type !== "BlockStatement") { expr(fn.body, chain.concat([{ kind: "fn", names: params }]), { await: false }); return; }
    const names = params.slice();
    if (fn.type === "FunctionExpression" && fn.id) names.push(fn.id.name);
    varNames(fn.body, names); blockDecls(fn.body.body, names);
    const fid = fns.length;
    fns.push({ name: (fn.id && fn.id.name) || hint || "(anonymous)", line: fn.loc.start.line });
    const c2 = chain.concat([{ kind: "fn", names }]);
    const c3 = { await: !sab && !!fn.async };
    let at = fn.body.start + 1;
    for (const s of fn.body.body) { if (s.directive === undefined) break; at = s.end; }
    put(at, "const __f=__d.e(" + fid + ");try{");
    for (const s of fn.body.body) stmt(s, c2, c3);
    put(fn.body.end - 1, "\n}catch(__x){__d.c(__x,__f);throw __x}finally{__d.x(__f)}");
  };
  const stmt = (st, chain, ctx, noHook) => {
    if (!st) return;
    const t = st.type;
    const hooked = !noHook && t !== "FunctionDeclaration" && t !== "EmptyStatement" && t !== "BlockStatement" && st.directive === undefined;
    if (hooked) put(st.start, hook(st, chain, ctx));
    switch (t) {
      case "FunctionDeclaration": func(st, chain, ctx, ""); break;
      case "ClassDeclaration": cls(st, chain, ctx); break;
      case "BlockStatement": { const nm = []; blockDecls(st.body, nm); stmts(st.body, chain.concat([{ kind: "block", names: nm }]), ctx); break; }
      case "IfStatement": expr(st.test, chain, ctx); single(st.consequent, chain, ctx); single(st.alternate, chain, ctx); break;
      case "ForStatement": {
        const nm = []; if (st.init && st.init.type === "VariableDeclaration" && st.init.kind !== "var") st.init.declarations.forEach((d) => pat(d.id, nm));
        const c2 = chain.concat([{ kind: "block", names: nm }]);
        if (st.init) expr(st.init, c2, ctx); if (st.test) expr(st.test, c2, ctx); if (st.update) expr(st.update, c2, ctx);
        single(st.body, c2, ctx); break;
      }
      case "ForInStatement": case "ForOfStatement": {
        const nm = []; if (st.left.type === "VariableDeclaration" && st.left.kind !== "var") st.left.declarations.forEach((d) => pat(d.id, nm));
        const c2 = chain.concat([{ kind: "block", names: nm }]);
        expr(st.right, c2, ctx); single(st.body, c2, ctx); break;
      }
      case "WhileStatement": expr(st.test, chain, ctx); single(st.body, chain, ctx); break;
      case "DoWhileStatement": single(st.body, chain, ctx); expr(st.test, chain, ctx); break;
      case "LabeledStatement": stmt(st.body, chain, ctx, true); break;
      case "WithStatement": expr(st.object, chain, ctx); single(st.body, chain, ctx); break;
      case "TryStatement":
        stmt(st.block, chain, ctx);
        if (st.handler) { const nm = []; pat(st.handler.param, nm); stmt(st.handler.body, chain.concat([{ kind: "block", names: nm }]), ctx); }
        if (st.finalizer) stmt(st.finalizer, chain, ctx);
        break;
      case "SwitchStatement": {
        expr(st.discriminant, chain, ctx);
        const nm = []; st.cases.forEach((c) => blockDecls(c.consequent, nm));
        const c2 = chain.concat([{ kind: "block", names: nm }]);
        for (const c of st.cases) { if (c.test) expr(c.test, c2, ctx); stmts(c.consequent, c2, ctx); }
        break;
      }
      default: kids(st, (c) => expr(c, chain, ctx));
    }
  };
  // the whole program: directives first, then the frame for the top level
  const top = []; varNames(ast, top); blockDecls(ast.body, top);
  const chain0 = [{ kind: "program", names: top }];
  fns.push({ name: "(main)", line: 1 });
  let at = 0;
  for (const s of ast.body) { if (s.directive === undefined) break; at = s.end; }
  put(at, "const __f=__d.e(0);try{");
  stmts(ast.body, chain0, { await: !sab });
  put(src.length, "\n}catch(__x){__d.c(__x,__f);throw __x}finally{__d.x(__f)}");
  ins.sort((a, b) => a.pos - b.pos || a.seq - b.seq);
  let out = "", p = 0;
  for (const i of ins) { out += src.slice(p, i.pos) + i.text; p = i.pos; }
  out += src.slice(p);
  if (out.length > 4000000) throw new Error("This program is too big to debug.");
  return { code: out, meta, fns, lines: Array.from(lines).sort((a, b) => a - b) };
}

function dbgSetupJs(r, opts, sab) {
  JD.on = true; JD.async = !sab; JD.meta = r.meta; JD.fns = r.fns; JD.lines = r.lines; JD.file = opts.name || "main";
  JD.entry = !!opts.entry; JD.entered = false; JD.mode = JD.entry ? "in" : "run"; JD.stepF = null; JD.top = null; JD.lf = null; JD.ll = 0; JD.li = -9;
  JD.stop = false; JD.n = 0; JD.yieldNow = false; JD.frames = []; JD.refs.clear(); JD.nref = 0; JD.note = ""; JD.seen = new WeakMap();
  JD.watches = (opts.watches || []).map(String);
  JD.bps = {};
  JD.configure({ bps: opts.bps || {} });
}

const LANG = {
  async init() {
    self.addEventListener("unhandledrejection", (ev) => { ev.preventDefault(); report(ev.reason); });
    return "JavaScript";
  },
  check(code) { return sucraseCheck(code, []); },
  async run(code, off) {
    const say = (err) => (...a) => emit(a.map((x) => ins(x, 0, [])).join(" ") + "\n", err);
    const clocks = {};
    const con = {
      log: say(false), info: say(false), debug: say(false), dir: say(false), table: say(false),
      error: say(true), warn: say(true), clear() {},
      assert(ok, ...a) { if (!ok) emit("Assertion failed" + (a.length ? ": " + a.map((x) => ins(x, 0, [])).join(" ") : "") + "\n", true); },
      time(l = "default") { clocks[l] = performance.now(); },
      timeEnd(l = "default") { if (l in clocks) { emit(l + ": " + (performance.now() - clocks[l]).toFixed(3) + "ms\n", false); delete clocks[l]; } },
    };
    const inp = (p) => { if (p !== undefined) emit(String(p)); return readLine(); };
    const alertFn = (x) => emit(String(x) + "\n");

    // Timers are tracked so the run only "finishes" once nothing is left scheduled.
    const live = new Map();
    let nid = 1, waiter = null;
    const check = () => { if (!live.size && waiter) { const w = waiter; waiter = null; w(); } };
    const stopHandle = (h) => {
      if (h && h.raf !== undefined) self.cancelAnimationFrame(h.raf);
      else { clearTimeout(h); clearInterval(h); }
    };
    const st = (fn, ms, ...a) => {
      const id = nid++;
      live.set(id, setTimeout(async () => {
        live.delete(id);
        try { await fn(...a); } catch (e) { report(e); }
        gfxFlush();
        check();
      }, ms));
      return id;
    };
    const si = (fn, ms, ...a) => {
      const id = nid++;
      live.set(id, setInterval(() => {
        try { const r = fn(...a); if (r && r.catch) r.catch(report); } catch (e) { report(e); }
        gfxFlush();
      }, ms));
      return id;
    };
    const ct = (id) => {
      const h = live.get(id);
      if (h !== undefined) { stopHandle(h); live.delete(id); check(); }
    };

    // fetch() that nobody awaits still finishes (and prints) before the run does.
    const realFetch = self.__fetch || (self.__fetch = self.fetch.bind(self));
    const track = (p) => {
      const id = nid++;
      live.set(id, null);
      const end = () => setTimeout(() => { live.delete(id); check(); }, 20);   // room for .then() output, or its error, first
      return p.then((x) => { end(); return x; }, (e) => { end(); throw e; });
    };
    self.fetch = (...a) => track(realFetch(...a).then((r) => {
      for (const k of ["text", "json", "arrayBuffer", "blob"]) { const f = r[k].bind(r); r[k] = () => track(f()); }
      return r;
    }));

    // Windows and handlers: event listeners keep the run open until Stop, like an open window.
    const listeners = {};
    let hold = null;
    const addL = (t, f) => {
      (listeners[t] = listeners[t] || []).push(f);
      if (hold === null) { hold = nid++; live.set(hold, null); }
    };
    const rmL = (t, f) => { const a = listeners[t]; const i = a ? a.indexOf(f) : -1; if (i >= 0) a.splice(i, 1); };
    self.__gfxEvent = (e) => {
      const ev = Object.assign({ preventDefault() {}, stopPropagation() {} }, e);
      (listeners[e.type] || []).slice().forEach((f) => { try { f(ev); } catch (x) { report(x); } });
    };

    // Images and sounds (the worker has no Image / Audio, so these stand in for them).
    class Img {
      constructor(w, h) {
        this.width = w || 0; this.height = h || 0; this.naturalWidth = 0; this.naturalHeight = 0;
        this.complete = false; this.bitmap = null; this.onload = null; this.onerror = null; this._src = ""; this._l = {};
      }
      get src() { return this._src; }
      set src(u) {
        this._src = String(u); this.complete = false;
        const id = nid++; live.set(id, null);   // stay open while the picture loads
        fetch(this._src, { mode: "cors" })
          .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); })
          .then((b) => createImageBitmap(b))
          .then((bm) => {
            this.bitmap = bm; this.width = this.naturalWidth = bm.width; this.height = this.naturalHeight = bm.height;
            this.complete = true; this._fire("load");
          })
          .catch(() => this._fire("error"))
          .finally(() => { live.delete(id); check(); });
      }
      _fire(t) {
        const ev = { type: t, target: this };
        try { if (this["on" + t]) this["on" + t](ev); (this._l[t] || []).forEach((f) => f(ev)); } catch (e) { report(e); }
      }
      addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); }
      removeEventListener() {}
      decode() { return new Promise((res, rej) => { if (this.complete) res(); else { this.addEventListener("load", () => res()); this.addEventListener("error", () => rej(new Error("image failed to load"))); } }); }
    }
    let aid = 1;
    class Aud {
      constructor(url) {
        this._id = aid++; this._src = url === undefined ? "" : String(url);
        this._p = { volume: 1, loop: false, muted: false, currentTime: 0, playbackRate: 1 };
        snd(["new", this._id, this._src]);
      }
      get src() { return this._src; }
      set src(u) { this._src = String(u); snd(["src", this._id, this._src]); }
      play() { snd(["play", this._id]); return Promise.resolve(); }
      pause() { snd(["pause", this._id]); }
      load() {}
      cloneNode() { const a = new Aud(this._src); Object.assign(a, this._p); return a; }
      addEventListener() {}
      removeEventListener() {}
    }
    for (const k of ["volume", "loop", "muted", "currentTime", "playbackRate"]) {
      Object.defineProperty(Aud.prototype, k, { get() { return this._p[k]; }, set(v) { this._p[k] = v; snd(["set", this._id, k, v]); } });
    }
    const beep = (f, ms, vol, wave) => gfxApi.beep(f, ms, vol, wave);

    // Canvas. With OffscreenCanvas it is the real thing (gradients, getImageData, WebGL, ...).
    // Without it, drawing commands are sent to the page instead (a smaller set of features).
    let canvas, ctx, doc, raf;
    const wrapCtx = (c) => new Proxy(c, {
      get(t, k) {
        if (k === "drawImage" || k === "createPattern") return (img, ...a) => t[k](img && img.bitmap ? img.bitmap : img, ...a);
        const v = t[k];
        return typeof v === "function" ? v.bind(t) : v;
      },
      set(t, k, v) { t[k] = v; return true; },
    });
    const newCanvas = () => {
      const o = new OffscreenCanvas(300, 150);
      const og = o.getContext.bind(o);
      o.getContext = (t, x) => { const c = og(t, x); return t === "2d" && c ? wrapCtx(c) : c; };
      o.style = {}; o.focus = () => {};
      return o;
    };
    if (off) {
      let shown = false;
      const show = () => { if (!shown) { shown = true; post({ type: "gfxshow" }); } };
      canvas = off;
      const og = off.getContext.bind(off);
      let c2d = null;
      off.getContext = (t, x) => {
        show();
        const c = og(t, x);
        if (t !== "2d" || !c) return c;
        return c2d || (c2d = wrapCtx(c));
      };
      off.addEventListener = addL; off.removeEventListener = rmL; off.style = {}; off.focus = () => {};
      off.getBoundingClientRect = () => ({ left: 0, top: 0, width: off.width, height: off.height });
      ctx = new Proxy(function () {}, {
        get(_, k) { const c = canvas.getContext("2d"); const v = c[k]; return typeof v === "function" ? v.bind(c) : v; },
        set(_, k, v) { canvas.getContext("2d")[k] = v; return true; },
      });
      raf = (fn) => {
        if (!self.requestAnimationFrame) return st(() => fn(performance.now()), 16);
        const id = nid++;
        live.set(id, { raf: self.requestAnimationFrame(async (t) => {
          live.delete(id);
          try { await fn(t); } catch (e) { report(e); }
          check();
        }) });
        return id;
      };
      doc = {
        addEventListener: addL, removeEventListener: rmL, getElementById: () => canvas, querySelector: () => canvas, body: {},
        createElement(tag) {
          tag = String(tag).toLowerCase();
          if (tag === "canvas") return newCanvas();
          if (tag === "img") return new Img();
          if (tag === "audio") return new Aud();
          return { style: {}, addEventListener() {}, appendChild() {}, setAttribute() {} };
        },
      };
    } else {
      const GM = new Set("save restore scale rotate translate transform setTransform resetTransform beginPath closePath moveTo lineTo bezierCurveTo quadraticCurveTo arc arcTo ellipse rect roundRect fill stroke clip clearRect fillRect strokeRect fillText strokeText setLineDash".split(" "));
      const props = { fillStyle: "#000000", strokeStyle: "#000000", lineWidth: 1, font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic", globalAlpha: 1 };
      let cw = 640, ch = 480;
      ctx = new Proxy({}, {
        get(_, k) {
          if (k === "canvas") return canvas;
          if (k === "measureText") return (t) => ({ width: String(t).length * (parseFloat(props.font) || 10) * 0.55 });
          if (GM.has(k)) return (...a) => { gfxPush(["ctx", k, a]); };
          return props[k];
        },
        set(_, k, v) { props[k] = v; gfxPush(["set", k, v]); return true; },
      });
      canvas = {
        get width() { return cw; }, set width(v) { cw = v | 0; gfxPush(["size", cw, ch]); },
        get height() { return ch; }, set height(v) { ch = v | 0; gfxPush(["size", cw, ch]); },
        style: {}, focus() {}, getContext: () => ctx, addEventListener: addL, removeEventListener: rmL,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: cw, height: ch }),
      };
      raf = (fn) => st(() => fn(performance.now()), 16);
      doc = { addEventListener: addL, removeEventListener: rmL, getElementById: () => canvas, querySelector: () => canvas, body: {},
              createElement: (tag) => (String(tag).toLowerCase() === "audio" ? new Aud() : { style: {}, addEventListener() {}, appendChild() {}, setAttribute() {} }) };
    }
    const win = { addEventListener: addL, removeEventListener: rmL, requestAnimationFrame: raf, cancelAnimationFrame: ct, innerWidth: 640, innerHeight: 480, Image: Img, Audio: Aud };

    try {
      const gN = ["console", "input", "prompt", "alert", "setTimeout", "setInterval", "clearTimeout", "clearInterval", "canvas", "ctx", "document", "window", "requestAnimationFrame", "cancelAnimationFrame", "gfx", "Image", "Audio", "beep"];
      const gV = [con, inp, inp, alertFn, st, si, ct, ct, canvas, ctx, doc, win, raf, ct, gfxApi, Img, Aud, beep];
      // Tabs that work together: require("./other.js") and import / export between tabs.
      const proj = PROJECT, cache = {};
      const npmMods = self.__npmMods || (self.__npmMods = {}), npmErr = self.__npmErr || (self.__npmErr = {});
      const specs = scanNpm([code].concat(proj.filter((f) => /\.(m?js|ts)$/.test(f.name)).map((f) => f.code)), proj);
      if (specs.length) post({ type: "clock", on: false });
      await Promise.all(specs.map((sp) => loadNpm(sp, npmMods, npmErr)));
      if (specs.length) post({ type: "clock", on: true });
      const nameList = () => proj.map((f) => f.name).join(", ");
      const prep = (src, name) => {
        if (!proj.length && !specs.length) return src;
        const ts = /\.ts$/.test(name);
        if (!ts && !/^\s*(import|export)\b|\bimport\s*\(/m.test(src)) return src;       // a plain script stays as it is
        try {
          if (typeof sucrase === "undefined") importScripts(BASE + "ts.js");
          return sucrase.transform(src, { transforms: ts ? ["typescript", "imports"] : ["imports"] }).code;
        } catch (e) {
          const err = new Error((name ? name + ": " : "") + String((e && e.message) || e));
          if (e && e.loc) err.cronoffAt = { file: name === "main" ? "" : name, line: e.loc.line };
          throw err;
        }
      };
      const req = (spec) => {
        const want = String(spec).replace(/^\.?\//, "");
        const f = proj.find((x) => [want, want + ".js", want + ".ts", want + ".json", want + "/index.js"].includes(x.name));
        if (!f) {
          const own = (o) => Object.prototype.hasOwnProperty.call(o, spec);
          if (own(npmMods)) return npmMods[spec];
          if (own(npmErr)) throw npmErr[spec];
          if (!proj.length) throw new Error("Cannot find module '" + spec + "'. Turn on \"Tabs work together\" in the settings (the gear).");
          throw new Error("Cannot find module '" + spec + "'. The tabs are: " + nameList());
        }
        if (cache[f.name]) return cache[f.name].exports;
        if (/\.json$/.test(f.name)) return (cache[f.name] = { exports: JSON.parse(f.code) }).exports;
        const mod = cache[f.name] = { exports: {} };
        const fnm = new Function("require", "module", "exports", ...gN, prep(f.code, f.name) + "\n//# sourceURL=cronoff-mod:" + f.name);
        fnm.call(mod.exports, req, mod, mod.exports, ...gV);
        return mod.exports;
      };
      const me = { exports: {} };
      let body = prep(code, "main");
      if (DBGRUN) {      // Phase 11: hooks before every statement (same lines), then run as usual
        try {
          const ins = dbgInstrument(body, DBG.sab);
          dbgSetupJs(ins, DBGRUN, DBG.sab);
          body = ins.code;
        } catch (x) { if (x && x.loc) x.cronoffAt = { file: "", line: x.loc.line }; throw x; }
        dbgPost({ ev: "started", mode: DBG.sab ? "sab" : "gen", note: DBG.sab ? "" : "Limited mode (this page is not cross-origin isolated): pauses in top-level code and async functions. Plain (non-async) functions run without stepping, and input() is not available." });
      }
      const fn = new AsyncFunction(...gN, "require", "module", "exports", "__d", body);
      await fn(...gV, req, me, me.exports, DBGRUN ? JD : null);
      await new Promise((r) => setTimeout(r, 0));     // let promise chains that are already resolved print
      if (live.size) await new Promise((r) => { waiter = r; });
    } catch (e) {
      if (DBGRUN && JD.async) { try { await JD.postmortem(e); } catch (x) {} }
      report(e);
      live.forEach(stopHandle);
      live.clear();
    } finally {
      if (DBGRUN) { JD.on = false; dbgPost({ ev: "ended" }); }
    }
  },
};
`);

add("id", "w-sql", String.raw`
let SQL;

const MAX_ROWS = 1000, MAX_CELL = 500, MAX_TABLE = 200000;
function cell(v) {
  if (v === null) return "NULL";
  if (v instanceof Uint8Array) return "<blob " + v.length + " bytes>";
  const s = String(v);
  return (s.length > MAX_CELL ? s.slice(0, MAX_CELL) + "..." : s).replace(/\r?\n/g, "\\n");
}
function table(cols, body, total) {   // body: at most MAX_ROWS rows, already turned into short text
  const w = cols.map((c) => c.length);
  for (const r of body) for (let i = 0; i < r.length; i++) if (r[i].length > w[i]) w[i] = r[i].length;
  const line = (r) => r.map((c, i) => c.padEnd(w[i])).join(" | ").replace(/\s+$/, "");
  let s = line(cols) + "\n" + w.map((n) => "-".repeat(n)).join("-+-") + "\n";
  let n = 0;
  for (; n < body.length && s.length < MAX_TABLE; n++) s += line(body[n]) + "\n";
  if (total > n) s += "... " + (total - n) + " more rows not shown\n";
  return s + "(" + total + (total === 1 ? " row)" : " rows)") + "\n\n";
}

const LANG = {
  async init() {
    await withBases(async (b) => { await loadScript(b + "sql-wasm.js"); SQL = await initSqlJs({ locateFile: (f) => b + f }); }, "sql-wasm.wasm");
    const db = new SQL.Database();
    const v = db.exec("select sqlite_version()")[0].values[0][0];
    db.close();
    return "SQLite " + v;
  },
  async run(code) {
    const db = new SQL.Database();   // fresh in-memory database for every run
    let shown = 0;
    try {
      // input('prompt') is available inside queries: SELECT input('Name? ');
      db.create_function("input", (p) => { if (p !== null && p !== undefined) emit(String(p)); return readLine(); });
      for (const stmt of db.iterateStatements(code)) {
        const cols = stmt.getColumnNames();
        if (cols.length) {
          const rows = [];
          let total = 0;
          while (stmt.step()) { if (total++ < MAX_ROWS) rows.push(stmt.get().map(cell)); }
          emit(table(cols, rows, total));
          shown++;
        } else {
          stmt.step();
        }
      }
      if (!shown) emit("OK\n");
    } catch (e) {
      throw new Error("SQL error: " + ((e && e.message) || e));
    } finally {
      db.close();
    }
  },
};
`);

add("id", "w-lua", String.raw`
let factory;

const LANG = {
  async init() {
    await withBases(async (b) => { await loadScript(b + "index.js"); factory = new wasmoon.LuaFactory(b + "glue.wasm"); await (await factory.createEngine()).global.close(); }, "glue.wasm");
    const lua = await factory.createEngine();
    const v = await lua.doString("return _VERSION");
    lua.global.close();
    return String(v);
  },
  async check(code) {
    const lua = await factory.createEngine();
    try { await lua.global.loadString(code, "=main"); return []; }
    catch (e) {
      const m = /(?:^|\s)main:(\d+):\s*([^\n]*)/.exec(String((e && e.message) || e));
      return m ? [{ line: +m[1], col: 0, msg: m[2] }] : [];
    } finally { lua.global.close(); }
  },
  async run(code) {
    const lua = await factory.createEngine();   // fresh Lua state for every run
    try {
      lua.global.set("__out", (s) => emit(String(s)));
      lua.global.set("__err", (s) => emit(String(s), true));
      lua.global.set("__in", (p) => { const s = readLine(); return s === null ? undefined : s; });
      lua.global.set("gfx", gfxApi);
      await lua.doString(PRELUDE);
      if (PROJECT.length) {      // tabs work together: require("utils") loads utils.lua
        const src = {};
        for (const f of PROJECT) { const mm = /^([\w.\-]+)\.lua$/.exec(f.name); if (mm) src[mm[1]] = f.code; }
        lua.global.set("__proj", (n) => src[String(n)] || null);
        await lua.doString("table.insert(package.searchers, 2, function(n) local s = __proj(n) if s then return load(s, '=' .. n) end return nil end)");
      }
      await lua.global.loadString(code, "=main");
      await lua.global.run();
    } finally {
      lua.global.close();
    }
  },
};
`);

add("id", "lua-prelude", String.raw`
-- Runs first inside every Lua run: routes print / io.write / io.read through the page.
local out, eout, rd = __out, __err, __in
__out, __err, __in = nil, nil, nil

local function join(sep, ...)
  local t = {}
  for i = 1, select("#", ...) do t[i] = tostring((select(i, ...))) end
  return table.concat(t, sep)
end

function print(...) out(join("\t", ...) .. "\n") end

local function writer(f)
  return function(...)
    for i = 1, select("#", ...) do
      local v = select(i, ...)
      local ty = type(v)
      if ty ~= "string" and ty ~= "number" then
        error("bad argument #" .. i .. " to 'write' (string expected, got " .. ty .. ")", 3)
      end
      f(tostring(v))
    end
  end
end
local wout, werr = writer(out), writer(eout)

local function readfmt(fmt)
  local s = rd()
  if s == nil then return nil end
  fmt = tostring(fmt or "l"):gsub("^%*", "")
  local c = fmt:sub(1, 1)
  if c == "n" then return tonumber(s) end
  if c == "L" or c == "a" then return s .. "\n" end
  return s
end
local function read(...)
  local n = select("#", ...)
  if n == 0 then return readfmt("l") end
  local res = {}
  for i = 1, n do
    local v = readfmt((select(i, ...)))
    res[i] = v
    if v == nil then return table.unpack(res, 1, i) end
  end
  return table.unpack(res, 1, n)
end

local stdout, stderr, stdin = io.stdout, io.stderr, io.stdin
io.write = function(...) wout(...) return stdout end
io.read = read
local fm = getmetatable(stdout).__index
local rawwrite, rawread = fm.write, fm.read
fm.write = function(self, ...)
  if self == stdout then wout(...) return self end
  if self == stderr then werr(...) return self end
  return rawwrite(self, ...)
end
fm.read = function(self, ...)
  if self == stdin then return read(...) end
  return rawread(self, ...)
end
`);

add("id", "w-ruby", String.raw`
let rmod, nextVM = null, spareT = 0;

// The next run's interpreter is made only after a few idle seconds (not at all on low-memory devices).
function makeSpare() {
  clearTimeout(spareT);
  if ((navigator.deviceMemory || 8) <= 2) return;
  spareT = setTimeout(() => { if (!nextVM) { nextVM = makeVM(); nextVM.catch(() => {}); } }, 3000);
}

async function makeVM() {
  const { DefaultRubyVM } = self["ruby-wasm-wasi"];
  const { vm } = await DefaultRubyVM(rmod);
  vm.eval(PRELUDE);
  return vm;
}

const LANG = {
  async init() {
    await withBases(async (b) => {
      await loadScript(b + "browser.umd.js");
      const res = await fetch(b + "ruby+stdlib.wasm");
      if (!res.ok) throw new Error("Ruby download failed: " + res.status);
      rmod = await WebAssembly.compile(await res.arrayBuffer());
    }, "ruby+stdlib.wasm");
    // Ruby's stdout/stderr arrive through console.log / console.warn; send them to the page instead.
    console.log = (t) => emit(String(t));
    console.warn = (t) => emit(String(t), true);
    self.__readLine = () => { const s = readLine(); return s === null ? "\u0001EOF" : s; };   // end of input is a marker string the Ruby side understands
    self.__stdinFixed = () => STDIN_FIXED;
    self.gfx = gfxApi;
    nextVM = makeVM();
    const vm = await nextVM;
    return "Ruby " + vm.eval("RUBY_VERSION").toString();
  },
  async run(code) {
    clearTimeout(spareT);
    const ready = nextVM;      // a fresh interpreter for every run
    nextVM = null;
    let vm = null;
    try { vm = ready && await ready; } catch (e) {}
    if (!vm) vm = await makeVM();      // the prepared one failed: make a new one now
    try {
      vm.eval(code);
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (!/\(SystemExit\)/.test(msg)) throw e;
    } finally {
      makeSpare();
    }
  },
};
`);

add("id", "w-cpp", String.raw`
// #include <gfx.h> : C-style graphics, sound and input for JSCPP.
const gfxInclude = {
  load(rt) {
    const D = rt.doubleTypeLiteral, I = rt.intTypeLiteral, V = rt.voidTypeLiteral, S = rt.normalPointerType(rt.charTypeLiteral);
    const str = (p) => rt.getStringFromCharArray(p);
    const reg = (name, args, ret, fn) => rt.regFunc(fn, "global", name, args, ret);
    const none = () => rt.val(I, 0);
    reg("gfx_window", [D, D], V, (rt, _t, w, h) => { gfxApi.window(w.v, h.v); });
    reg("gfx_clear", [D, D, D], V, (rt, _t, r, g, b) => { gfxApi.clear("rgb(" + r.v + "," + g.v + "," + b.v + ")"); });
    reg("gfx_color", [D, D, D], V, (rt, _t, r, g, b) => { gfxApi.color(r.v, g.v, b.v); });
    reg("gfx_line_width", [D], V, (rt, _t, w) => { gfxApi.line_width(w.v); });
    reg("gfx_line", [D, D, D, D], V, (rt, _t, a, b, c, d) => { gfxApi.line(a.v, b.v, c.v, d.v); });
    reg("gfx_rect", [D, D, D, D], V, (rt, _t, x, y, w, h) => { gfxApi.rect(x.v, y.v, w.v, h.v); });
    reg("gfx_rect_outline", [D, D, D, D], V, (rt, _t, x, y, w, h) => { gfxApi.rect(x.v, y.v, w.v, h.v, false); });
    reg("gfx_circle", [D, D, D], V, (rt, _t, x, y, r) => { gfxApi.circle(x.v, y.v, r.v); });
    reg("gfx_circle_outline", [D, D, D], V, (rt, _t, x, y, r) => { gfxApi.circle(x.v, y.v, r.v, false); });
    reg("gfx_text", [S, D, D, D], V, (rt, _t, s, x, y, size) => { gfxApi.text(str(s), x.v, y.v, size.v); });
    reg("gfx_flip", [], V, () => { gfxApi.flip(); });
    reg("gfx_sleep", [D], V, (rt, _t, ms) => { gfxApi.sleep(ms.v / 1000); });
    reg("gfx_key", [S], I, (rt, _t, s) => rt.val(I, gfxApi.key(str(s)) ? 1 : 0));
    reg("gfx_mouse_x", [], I, () => rt.val(I, gfxApi.mouse_x()));
    reg("gfx_mouse_y", [], I, () => rt.val(I, gfxApi.mouse_y()));
    reg("gfx_mouse_down", [], I, () => rt.val(I, gfxApi.mouse_down() ? 1 : 0));
    reg("gfx_beep", [D, D], V, (rt, _t, f, ms) => { gfxApi.beep(f.v, ms.v); });
  },
};

// JSCPP has no implicit "return 0" at the end of main, so one is added before its closing brace (same line: line numbers stay).
// Braces are counted in a copy where strings and comments are blanked.
function returnZero(src) {
  const bare = src.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/.*|\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const m = /\bint\s+main\s*\([^)]*\)\s*\{/.exec(bare);
  if (!m) return src;
  for (let i = m.index + m[0].length, depth = 1; i < bare.length; i++) {
    if (bare[i] === "{") depth++;
    else if (bare[i] === "}" && !--depth) return src.slice(0, i) + " return 0; " + src.slice(i);
  }
  return src;
}

// End of input: cin fails (so while (cin >> x) ends), getchar() and scanf() return EOF. JSCPP itself does not do this.
let hitEof = false;
function inputEnd() { hitEof = true; return Object.assign(new Error("No more input: the program read past the end of the Input box."), { cronoffEof: true }); }
function patchInput() {
  const io = JSCPP.includes.iostream, sio = JSCPP.includes.cstdio, loadIo = io.load, loadStd = sio.load;
  const wrapAll = (entry, wrap) => {
    if (!entry) return;
    if (entry.default) entry.default = wrap(entry.default);
    for (const k in entry.functions || {}) if (entry.functions[k]) entry.functions[k] = wrap(entry.functions[k]);
  };
  io.load = (rt) => {
    loadIo(rt);
    const type = { type: "class", name: "istream" }, h = rt.types["[istream]"].handlers;
    const int = (n) => rt.val(rt.intTypeLiteral, n), bool = (b) => rt.val(rt.boolTypeLiteral, b ? 1 : 0);
    const onEof = (fallback) => (fn) => function (r, s, ...a) {
      try { return fn.call(this, r, s, ...a); }
      catch (e) { if (!e.cronoffEof) throw e; s.v.eofbit = s.v.failbit = true; return fallback(s, a); }
    };
    wrapAll(h["o(>>)"], onEof((s, [x]) => {   // C++11: a number that could not be read becomes 0
      if (x && x.t.type === "primitive" && rt.isNumericType(x.t) && !/char/.test(x.t.name)) x.v = 0;
      return s;
    }));
    wrapAll(h.getline, onEof((s, [b]) => { b.v.target[b.v.position] = rt.val(rt.charTypeLiteral, 0); return s; }));
    wrapAll(h.get, onEof((s, a) => (a.length ? s : int(-1))));
    const add = (name, ret, fn) => { if (!h[name]) rt.regFunc(fn, type, name, [], ret); };   // JSCPP has o(bool) itself
    add("o(!)", rt.boolTypeLiteral, (r, s) => bool(s.v.failbit));
    add("eof", rt.boolTypeLiteral, (r, s) => bool(s.v.eofbit && s.v.failbit));
    add("fail", rt.boolTypeLiteral, (r, s) => bool(s.v.failbit));
    add("good", rt.boolTypeLiteral, (r, s) => bool(!s.v.failbit));
  };
  sio.load = (rt) => {
    loadStd(rt);
    const g = rt.types.global.handlers, end = () => rt.val(rt.intTypeLiteral, -1);
    wrapAll(g.getchar, (fn) => function (...a) { hitEof = false; const v = fn.apply(this, a); return hitEof ? end() : v; });   // JSCPP swallows the error and returns 0
    wrapAll(g.scanf, (fn) => function (...a) { try { return fn.apply(this, a); } catch (e) { if (!e.cronoffEof) throw e; return end(); } });
    if (!rt.scope[0].variables.EOF) rt.defVar("EOF", rt.intTypeLiteral, end());
  };
}

const LANG = {
  async init() {
    importScripts(BASE + "jscpp.js");
    patchInput();
    return "C/C++ (JSCPP)";
  },
  async run(code) {
    // JSCPP asks for input only when the program reads it; we answer with a line typed in the page.
    // JSCPP does not know "std::", so it is removed (strings and comments are left as they are).
    const src = code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/.*|\/\*[\s\S]*?\*\/)|\bstd\s*::\s*/g, (m, keep) => keep || "");
    try { JSCPP.run(returnZero(src), "", {
      stdio: { drain: () => { const s = readLine(); if (s === null) throw inputEnd(); return s + "\n"; }, write: (s) => emit(s) },
      includes: { "gfx.h": gfxInclude, gfx: gfxInclude },
      unsigned_overflow: "warn",
    }); } catch (e) {
      const m = /cannot find library: (\S+)/.exec(String((e && e.message) || e));
      if (!m) throw e;
      throw new Error("<" + m[1] + "> is not supported by this C++ runner (JSCPP). Supported: <iostream> <iomanip> <cmath> <cstdio> <cstdlib> <cstring> <cctype> <ctime> <gfx.h>. There is no std::string or STL containers.");
    }
  },
};
`);

add("id", "w-scheme", String.raw`
// scheme.js is a Node-style bundle: it calls require("fs"/"path"/"readline") and uses process while loading.
// A browser worker has none of these, so they are provided here (in-memory fs) BEFORE scheme.js is loaded.
(function () {
  const files = new Map(), dirs = new Set(["/"]);
  const norm = (p) => { const o = []; for (const x of String(p).replace(/\\/g, "/").split("/")) { if (!x || x === ".") continue; if (x === "..") o.pop(); else o.push(x); } return "/" + o.join("/"); };
  const dirOf = (k) => k.slice(0, k.lastIndexOf("/")) || "/";
  const err = (code, p, op) => { const e = new Error(code + ": " + (code === "ENOENT" ? "no such file or directory" : "not a directory") + ", " + op + " '" + p + "'"); e.code = code; return e; };
  const encOf = (o) => (typeof o === "string" ? o : o && o.encoding) || null;
  const fs = {
    existsSync: (p) => { const k = norm(p); return files.has(k) || dirs.has(k); },
    readFileSync(p, o) { const k = norm(p); if (!files.has(k)) throw err("ENOENT", p, "open"); const t = files.get(k); return encOf(o) ? t : new TextEncoder().encode(t); },
    writeFileSync(p, d) { const k = norm(p); for (let x = dirOf(k); !dirs.has(x); x = dirOf(x)) dirs.add(x); files.set(k, typeof d === "string" ? d : new TextDecoder().decode(d)); },
    appendFileSync(p, d) { const k = norm(p); this.writeFileSync(p, (files.get(k) || "") + (typeof d === "string" ? d : new TextDecoder().decode(d))); },
    readdirSync(p) {
      const k = norm(p); if (!dirs.has(k)) throw err(files.has(k) ? "ENOTDIR" : "ENOENT", p, "scandir");
      const out = new Set(), pre = k === "/" ? "/" : k + "/";
      for (const x of [...files.keys(), ...dirs]) if (x !== k && x.startsWith(pre) && x.indexOf("/", pre.length) < 0) out.add(x.slice(pre.length));
      return [...out].sort();
    },
    mkdirSync(p) { const k = norm(p); for (let x = k; !dirs.has(x); x = dirOf(x)) dirs.add(x); },
    unlinkSync(p) { if (!files.delete(norm(p))) throw err("ENOENT", p, "unlink"); },
  };
  const path = {
    sep: "/", normalize: norm,
    join: (...a) => norm(a.join("/")),
    resolve: (...a) => { let r = "/"; for (const x of a) r = String(x)[0] === "/" ? String(x) : r + "/" + x; return norm(r); },
    dirname: (p) => dirOf(norm(p)),
    basename: (p, e) => { const b = norm(p).split("/").pop(); return e && b.endsWith(e) ? b.slice(0, -e.length) : b; },
    extname: (p) => { const b = norm(p).split("/").pop(), i = b.lastIndexOf("."); return i > 0 ? b.slice(i) : ""; },
  };
  const readline = { createInterface() { throw new Error("readline is not available in the browser"); } };
  if (typeof self.process === "undefined") {
    self.process = {
      env: {}, argv: [], platform: "browser", version: "v0.0.0", versions: {}, cwd: () => "/",
      exit(c) { throw new Error("process.exit(" + c + ")"); },
      nextTick: (f, ...a) => queueMicrotask(() => f(...a)),
      stdout: { write: (s) => { emit(String(s)); return true; } },
      stderr: { write: (s) => { emit(String(s), true); return true; } },
      stdin: { on() {}, setEncoding() {}, resume() {}, pause() {} },
    };
  }
  const mods = { fs, path, readline };
  self.require = function (n) {
    const m = mods[String(n).replace(/^node:/, "")];
    if (m) return m;
    throw new Error('Dynamic require of "' + n + '" is not supported');
  };
})();
const LANG = {
  async init() {
    importScripts(BASE + "scheme.js");
    self.BiwaScheme.define_libfunc("read-line", 0, 1, () => { const s = readLine(); return s === null ? self.BiwaScheme.eof : s; });   // (read-line) is not built in
    return "Scheme (BiwaScheme)";
  },
  async run(code) {
    const B = self.BiwaScheme;
    B.Port.current_output = new B.Port.CustomOutput((s) => emit(String(s)));
    B.Port.current_error = new B.Port.CustomOutput((s) => emit(String(s), true));
    B.Port.current_input = new B.Port.CustomInput((cb) => { const s = readLine(); cb(s === null ? B.eof : s + "\n"); });
    await new Promise((resolve, reject) => {
      const it = new B.Interpreter((e) => reject(e));
      it.evaluate(code, () => resolve());
    });
  },
};
`);

add("id", "w-prolog", String.raw`
// Splits out ":- Goal." directives that Tau Prolog skips. Line numbers of the rest do not change.
function splitDirectives(code) {
  const DECL = /^(dynamic|discontiguous|multifile|op|set_prolog_flag|initialization|use_module|ensure_loaded|include|char_conversion|module)\b/;
  const SYM = "+-*/\\^<>=~:.?@#&$";
  const goals = [];
  let program = "", start = 0, i = 0;
  const take = (end) => {
    const part = code.slice(start, end);
    const lead = /^(?:\s|%.*|\/\*[\s\S]*?\*\/)*/.exec(part)[0];
    const m = /^:-\s*([\s\S]*)\.$/.exec(part.slice(lead.length));
    if (m && !DECL.test(m[1])) { goals.push(m[1] + "."); program += lead + part.slice(lead.length).replace(/[^\n]/g, ""); }
    else program += part;
    start = end;
  };
  while (i < code.length) {
    const c = code[i];
    if (c === "%") { while (i < code.length && code[i] !== "\n") i++; }
    else if (c === "/" && code[i + 1] === "*") { const e = code.indexOf("*/", i + 2); i = e < 0 ? code.length : e + 2; }
    else if (c === "0" && code[i + 1] === "'" && !/\w/.test(code[i - 1] || "")) i += code[i + 2] === "\\" ? 4 : 3;
    else if (c === '"' || c === "'" || c === "${B}") { for (i++; i < code.length && code[i] !== c; i++) if (code[i] === "\\") i++; i++; }
    else if (c === "." && !SYM.includes(code[i - 1] || " ") && /^(\s|%|$)/.test(code[i + 1] || "")) take(++i);
    else i++;
  }
  program += code.slice(start);
  return { program, goals };
}
// Prolog: the file is the program. Lines starting with  ?-  are queries that run after it loads
// (all answers are printed). A  :- initialization(main).  directive works too.
const LANG = {
  async init() {
    self.window = self;   // the Prolog library looks for "window" when it loads
    importScripts(BASE + "prolog.js");
    return "Prolog (Tau)";
  },
  check(code) {
    // Load the clauses only: directives and queries are left out, so nothing runs.
    const lines = code.split("\n");
    if (lines.some((l) => /^\s*:-\s*op\(/.test(l))) return [];          // own operators: we cannot judge the syntax
    let prevEnds = true;
    const program = lines.map((l) => {
      const body = l.replace(/%.*$/, "").trim();
      const out = /^\s*\?-/.test(l) || (/^\s*:-/.test(l) && prevEnds) ? "" : l;
      if (body) prevEnds = /\.$/.test(body);
      return out;
    }).join("\n");
    const s = pl.create(1000);
    let res = [];
    s.consult(program, { script: false, success() {}, error(e) {
      const m = /syntax_error\((.*)\),\[line\((\d+)\),column\((\d+)\)/.exec(s.format_answer(e));
      if (m) res = [{ line: +m[2], col: +m[3], msg: "Syntax error: " + m[1] }];
    } });
    return res;
  },
  async run(code) {
    const session = pl.create(200000);
    const out = (t) => { emit(String(t)); return true; };
    session.streams.user_output.stream = { put: out, flush: () => true };
    session.streams.user_error.stream = { put: (t) => { emit(String(t), true); return true; }, flush: () => true };
    session.streams.user_input.stream = {
      buffer: "",
      done: false,
      get(len) {
        while (!this.done && this.buffer.length < len) { const s = readLine(); if (s === null) this.done = true; else this.buffer += s + "\n"; }
        if (!this.buffer.length) return "end_of_stream";   // what Tau Prolog's own file streams return at the end
        const t = this.buffer.substr(0, len); this.buffer = this.buffer.substr(len); return t;
      },
      eof() { return this.done && !this.buffer.length; },
    };
    const queries = [];
    const { program, goals } = splitDirectives(code.split("\n").map((l) => {
      const m = /^\s*\?-\s*(.*)$/.exec(l);
      if (m) { queries.push(m[1]); return ""; }
      return l;
    }).join("\n"));
    const fail = (e) => new Error(session.format_answer(e));
    await new Promise((res, rej) => session.consult(program, { script: false, success: res, error: (e) => rej(fail(e)) }));
    for (const g of goals) {      // directives: run once each, in file order, before the ?- queries
      await new Promise((res, rej) => session.query(g, { success: res, error: (e) => rej(fail(e)) }));
      await new Promise((res) => session.answer({
        success: () => res(),
        fail: () => { emit("Warning: directive failed: :- " + g + "\n", true); res(); },
        error: (e) => { emit(session.format_answer(e) + "\n", true); res(); },
        limit: () => { emit("(inference limit reached)\n", true); res(); },
      }));
    }
    for (const q of queries) {
      emit("?- " + q + "\n");
      await new Promise((res, rej) => session.query(q, { success: res, error: (e) => rej(fail(e)) }));
      await new Promise((res) => {
        let n = 0;
        const next = () => session.answer({
          success: (a) => { n++; emit(session.format_answer(a) + "\n"); if (n >= 50) { emit("(first 50 answers shown)\n"); res(); } else next(); },
          fail: () => { if (!n) emit("false.\n"); res(); },
          error: (e) => { emit(session.format_answer(e) + "\n", true); res(); },
          limit: () => { emit("(inference limit reached)\n", true); res(); },
        });
        next();
      });
    }
  },
};
`);

add("id", "w-ts", String.raw`
// TypeScript = the JavaScript runner + a step that removes the types first (types are not checked).
(() => {
  const init = LANG.init, run = LANG.run;
  LANG.init = async () => { importScripts(BASE + "ts.js"); await init(); return "TypeScript"; };
  LANG.run = (code, off) => run(sucrase.transform(code, { transforms: ["typescript"] }).code, off);
  LANG.check = (code) => sucraseCheck(code, ["typescript"]);
})();
`);

add("id", "py-turtle", String.raw`
# turtle look-alike for Cronoff: draws straight into the gfx window (no animation, the picture appears as it is drawn).
import sys, types, math, time as _time
import gfx

_W, _H = 640, 480
_bg = "white"
_inited = False
_colormode = 1.0
_keys_down, _keys_up, _clicks, _timers = {}, {}, [], []
_KEYCODES = {"up": 38, "down": 40, "left": 37, "right": 39, "space": 32, "return": 13, "enter": 13, "escape": 27, "tab": 9, "shift": 16, "control": 17}

def _ensure():
    global _inited
    if not _inited:
        _inited = True
        gfx.window(_W, _H)
        gfx.clear(_css(_bg))

def _css(c):
    if isinstance(c, str):
        return c
    c = tuple(c)
    if _colormode == 1.0:
        c = tuple(int(round(v * 255)) for v in c[:3])
    return "rgb(%d,%d,%d)" % tuple(int(v) for v in c[:3])

def _col(args):
    if len(args) == 1:
        return args[0]
    return tuple(args)

class Turtle:
    def __init__(self, shape="classic", undobuffersize=1000, visible=True):
        self._x = 0.0; self._y = 0.0; self._h = 0.0
        self._down = True; self._pc = "black"; self._fc = "black"; self._size = 1
        self._fill = None; self._vis = visible

    def _move(self, x, y):
        _ensure()
        if self._down:
            gfx.color(_css(self._pc)); gfx.line_width(self._size)
            gfx.line(_W / 2 + self._x, _H / 2 - self._y, _W / 2 + x, _H / 2 - y)
        self._x, self._y = x, y
        if self._fill is not None:
            self._fill.append((x, y))

    def forward(self, d):
        r = math.radians(self._h)
        self._move(self._x + d * math.cos(r), self._y + d * math.sin(r))
    def backward(self, d): self.forward(-d)
    def right(self, a): self._h = (self._h - a) % 360
    def left(self, a): self._h = (self._h + a) % 360
    def goto(self, x, y=None):
        if y is None: x, y = x
        self._move(float(x), float(y))
    def setx(self, x): self.goto(x, self._y)
    def sety(self, y): self.goto(self._x, y)
    def setheading(self, a): self._h = a % 360
    def home(self): self.goto(0, 0); self._h = 0.0
    def circle(self, radius, extent=None, steps=None):
        if extent is None: extent = 360
        frac = abs(extent) / 360.0
        if steps is None: steps = 1 + int(min(11 + abs(radius) / 6.0, 59.0) * frac)
        w = 1.0 * extent / steps; w2 = 0.5 * w
        l = 2.0 * radius * math.sin(math.radians(w2))
        if radius < 0: l, w, w2 = -l, -w, -w2
        self.left(w2)
        for _ in range(steps):
            self.forward(l); self.left(w)
        self.right(w2)
    def dot(self, size=None, *color):
        _ensure()
        size = size or max(self._size + 4, self._size * 2)
        gfx.color(_css(_col(color) if color else self._pc))
        gfx.circle(_W / 2 + self._x, _H / 2 - self._y, size / 2.0)
    def stamp(self): self.dot(8)
    def write(self, arg, move=False, align="left", font=("Arial", 8, "normal")):
        _ensure()
        size = int(font[1]) if len(font) > 1 else 8
        text = str(arg); x = _W / 2 + self._x
        w = len(text) * size * 0.55
        if align == "center": x -= w / 2
        elif align == "right": x -= w
        gfx.color(_css(self._pc)); gfx.text(text, x, _H / 2 - self._y - size, size * 1.3)
    def penup(self): self._down = False
    def pendown(self): self._down = True
    def isdown(self): return self._down
    def pensize(self, w=None):
        if w is None: return self._size
        self._size = w
    def pencolor(self, *a):
        if not a: return self._pc
        self._pc = _col(a)
    def fillcolor(self, *a):
        if not a: return self._fc
        self._fc = _col(a)
    def color(self, *a):
        if not a: return (self._pc, self._fc)
        if len(a) == 2: self._pc, self._fc = a[0], a[1]
        else: self._pc = self._fc = _col(a)
    def begin_fill(self): self._fill = [(self._x, self._y)]
    def end_fill(self):
        pts, self._fill = self._fill, None
        if pts and len(pts) > 2:
            _ensure()
            gfx.color(_css(self._fc)); gfx.poly_begin()
            for x, y in pts: gfx.poly_point(_W / 2 + x, _H / 2 - y)
            gfx.poly_end()
    def xcor(self): return self._x
    def ycor(self): return self._y
    def pos(self): return (self._x, self._y)
    def heading(self): return self._h
    def distance(self, x, y=None):
        if y is None: x, y = x if not hasattr(x, "pos") else x.pos()
        return math.hypot(x - self._x, y - self._y)
    def towards(self, x, y=None):
        if y is None: x, y = x
        return math.degrees(math.atan2(y - self._y, x - self._x)) % 360
    def hideturtle(self): self._vis = False
    def showturtle(self): self._vis = True
    def isvisible(self): return self._vis
    def speed(self, s=None): return 0
    def shape(self, s=None): return "classic"
    def shapesize(self, *a): pass
    def clear(self): pass
    def reset(self): self.home(); self._pc = self._fc = "black"; self._size = 1
    def getscreen(self): return Screen()
    def onclick(self, fn, btn=1, add=None): _clicks.append(fn)
    def undo(self): pass
    fd = forward; bk = back = backward; rt = right; lt = left
    setpos = setposition = goto; seth = setheading
    pu = up = penup; pd = down = pendown; width = pensize
    ht = hideturtle; st = showturtle
    position = pos

Pen = RawTurtle = RawPen = Turtle

class _ScreenObj:
    def bgcolor(self, *a):
        global _bg, _inited
        if not a: return _bg
        _bg = _col(a)
        if _inited:
            gfx.clear(_css(_bg))
    def setup(self, width=640, height=480, *a):
        global _W, _H, _inited
        _W, _H = int(width), int(height); _inited = False
    def title(self, t): pass
    def tracer(self, *a): pass
    def delay(self, *a): pass
    def update(self): gfx.flip()
    def listen(self, *a): pass
    def mode(self, *a): pass
    def colormode(self, v=None):
        global _colormode
        if v is None: return _colormode
        _colormode = float(v)
    def window_width(self): return _W
    def window_height(self): return _H
    def screensize(self, *a): return (_W, _H)
    def clear(self): self.bgcolor(_bg)
    clearscreen = clear
    def reset(self): self.clear()
    def getcanvas(self): return None
    def bye(self): pass
    def _name(self, key): return str(key).lower()
    def onkey(self, fn, key): _keys_down.setdefault(self._name(key), []).append(fn)
    onkeypress = onkey
    def onkeyrelease(self, fn, key): _keys_up.setdefault(self._name(key), []).append(fn)
    def onclick(self, fn, btn=1, add=None): _clicks.append(fn)
    onscreenclick = onclick
    def ontimer(self, fn, t=0): _timers.append([_time.time() + t / 1000.0, fn])
    def textinput(self, title, prompt): return input(prompt + " ")
    def numinput(self, title, prompt, *a, **k): return float(input(prompt + " "))
    def mainloop(self): _loop(False)
    done = mainloop
    def exitonclick(self): _loop(True)

_screen = _ScreenObj()
def Screen(): return _screen
_default = None
def _t():
    global _default
    if _default is None: _default = Turtle()
    return _default

def _keycode(name):
    n = name.lower()
    if n in _KEYCODES: return _KEYCODES[n]
    if len(n) == 1: return ord(n.upper())
    return None

def _loop(until_click):
    if not (until_click or _keys_down or _keys_up or _clicks or _timers):
        gfx.flip(); return
    down = set(); prev_b = 0
    while True:
        now = _time.time()
        due = [t for t in _timers if t[0] <= now]
        for t in due:
            _timers.remove(t); t[1]()
        for name in set(_keys_down) | set(_keys_up):
            code = _keycode(name)
            if code is None: continue
            held = bool(gfx.keycode(code))
            if held and name not in down:
                down.add(name)
                for fn in _keys_down.get(name, []): fn()
            elif not held and name in down:
                down.discard(name)
                for fn in _keys_up.get(name, []): fn()
        b = gfx.mouse_buttons()
        if (b & 1) and not (prev_b & 1):
            if until_click: gfx.flip(); return
            x, y = gfx.mouse_x() - _W / 2, _H / 2 - gfx.mouse_y()
            for fn in list(_clicks): fn(x, y)
        prev_b = b
        gfx.sleep(0.016)

_mod = types.ModuleType("turtle")
_mod.Turtle = Turtle; _mod.Pen = Pen; _mod.RawTurtle = RawTurtle; _mod.Screen = Screen; _mod.Vec2D = tuple
_mod.TurtleScreen = _ScreenObj; _mod.Terminator = Exception
for _n in [n for n in dir(Turtle) if not n.startswith("_")]:
    _mod.__dict__[_n] = (lambda n: lambda *a, **k: getattr(_t(), n)(*a, **k))(_n)
for _n in [n for n in dir(_ScreenObj) if not n.startswith("_")]:
    _mod.__dict__[_n] = (lambda n: lambda *a, **k: getattr(_screen, n)(*a, **k))(_n)
sys.modules["turtle"] = _mod
`);

add("id", "py-ide", String.raw`
# Phase 10: smart completion for Python. Jedi runs inside Pyodide (the Python worker) and answers complete / sig / hover.
_JEDI_KIND = {"module":"module","class":"class","instance":"variable","function":"function","param":"variable","path":"file","keyword":"keyword","property":"property","statement":"variable"}
def _cronoff_ide(op, code, line, col, word=""):
    import jedi, json
    jedi.settings.case_insensitive_completions = True
    s = jedi.Script(code, path="/home/pyodide/main.py")
    if op == "complete":
        out = []
        for c in s.complete(line, col)[:80]:
            t = _JEDI_KIND.get(c.type, "variable")
            d = ""
            try:
                d = c.description if c.type != "keyword" else ""
            except Exception:
                pass
            out.append([c.name, t, d[:90]])
        out.sort(key=lambda o: (o[0].startswith("__"), o[0].startswith("_")))   # names you wrote first, _private and __dunder__ last (stable)
        return json.dumps(out)
    if op == "sig":
        sg = s.get_signatures(line, col)
        if not sg:
            return "null"
        g = sg[0]
        return json.dumps({"label": g.to_string(), "index": g.index if g.index is not None else -1, "params": [p.to_string() for p in g.params], "doc": (g.docstring(raw=True) or "")[:600]})
    if op == "hover":
        ns = s.infer(line, col) or s.help(line, col)
        if not ns:
            return "null"
        n = ns[0]
        sig = n.description
        if n.type in ("instance", "statement", "param"):
            try:
                h = n.get_type_hint()
            except Exception:
                h = ""
            sig = (word or n.name) + ": " + (h or n.name)
        doc = ""
        try:
            doc = (n.docstring(raw=False) or "")[:1200]
        except Exception:
            pass
        return json.dumps({"type": n.type, "sig": sig, "full": n.full_name or "", "doc": doc})
    return "null"
`);

add("id", "w-tsls", String.raw`
// Cronoff smart completion for JavaScript and TypeScript: the TypeScript language service, in its own worker (never on the typing thread).
// Loaded the first time a .js / .ts tab is edited. Files come from this site (/vendor/typescript/), so it works offline once saved.
let svc = null, ready = null;   // the library itself is the global "ts" (typescript.js declares it)
const FILES = new Map();   // name -> { text, version }
const LIBS = {};
const GLOBALS = [
  "interface Console { log(...a: any[]): void; error(...a: any[]): void; warn(...a: any[]): void; info(...a: any[]): void; debug(...a: any[]): void; table(d: any): void; dir(d: any): void; clear(): void; time(l?: string): void; timeEnd(l?: string): void; assert(c: any, ...a: any[]): void; group(...l: any[]): void; groupEnd(): void; count(l?: string): void; trace(...a: any[]): void; }",
  "declare var console: Console;",
  "declare function setTimeout(fn: (...a: any[]) => void, ms?: number, ...args: any[]): number;",
  "declare function clearTimeout(id?: number): void;",
  "declare function setInterval(fn: (...a: any[]) => void, ms?: number, ...args: any[]): number;",
  "declare function clearInterval(id?: number): void;",
  "declare function queueMicrotask(fn: () => void): void;",
  "declare function structuredClone<T>(v: T): T;",
  "declare function fetch(url: string, init?: any): Promise<{ ok: boolean; status: number; text(): Promise<string>; json(): Promise<any> }>;",
  "declare function input(prompt?: string): string;",
  "declare function prompt(message?: string, def?: string): string | null;",
  "declare function alert(message?: any): void;",
  "declare var performance: { now(): number };",
  "declare class TextEncoder { encode(s?: string): Uint8Array; }",
  "declare class TextDecoder { constructor(label?: string); decode(b?: Uint8Array): string; }",
  "declare var require: (name: string) => any;",
  "declare var module: { exports: any };",
  "declare var exports: any;",
].join("\n");
const JS_OK = new Set([1002, 1005, 2300, 2448, 2451, 2454, 2588, 2540]);   // JavaScript: syntax errors plus a few certain ones (names the environment adds, such as input(), must never be flagged)
const IGNORE = new Set([2307, 2792, 7016, 2688, 1259, 2580, 2582, 2584, 80001, 6133, 6196]);   // cannot find module / types, other tabs, unused names: not errors here

function libName(n) { const i = n.lastIndexOf("/"); return i >= 0 ? n.slice(i + 1) : n; }
const host = () => ({
  getScriptFileNames: () => [...FILES.keys()],
  getScriptVersion: (f) => { const e = FILES.get(f); return e ? String(e.version) : "0"; },
  getScriptSnapshot: (f) => {
    const e = FILES.get(f);
    if (e) return ts.ScriptSnapshot.fromString(e.text);
    const l = LIBS[libName(f)];
    return l == null ? undefined : ts.ScriptSnapshot.fromString(l);
  },
  getCurrentDirectory: () => "/",
  getCompilationSettings: () => ({ target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, lib: ["lib.es2022.d.ts"], allowJs: true, checkJs: true, noEmit: true, strict: false, skipLibCheck: true, allowNonTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler || 100, noResolve: true, types: [] }),
  getDefaultLibFileName: () => "/lib.es2022.d.ts",
  fileExists: (f) => FILES.has(f) || LIBS[libName(f)] != null,
  readFile: (f) => { const e = FILES.get(f); return e ? e.text : LIBS[libName(f)]; },
  directoryExists: () => true, getDirectories: () => [],
});
async function load(base) {
  if (ready) return ready;
  ready = (async () => {
    const r = await fetch(base + "libs.json"); if (!r.ok) throw new Error("libs.json: HTTP " + r.status);
    Object.assign(LIBS, await r.json());
    importScripts(base + "typescript.js");
    if (typeof ts === "undefined" || !ts.createLanguageService) throw new Error("typescript.js did not load");
    FILES.set("/globals.d.ts", { text: GLOBALS, version: 1 });
    svc = ts.createLanguageService(host(), ts.createDocumentRegistry());
    return true;
  })();
  ready.catch(() => { ready = null; });
  return ready;
}
function put(name, text) {
  const e = FILES.get(name);
  if (!e) FILES.set(name, { text, version: 1 }); else if (e.text !== text) { e.text = text; e.version++; }
}
const KIND = { "class": "c", "interface": "c", "enum": "c", "type": "c", "alias": "c", "module": "M", "function": "f", "local function": "f", "method": "m", "construct": "f", "call": "f", "property": "p", "getter": "p", "setter": "p", "var": "v", "let": "v", "const": "v", "local var": "v", "parameter": "v", "enum member": "p", "keyword": "k", "string": "v", "directory": "M", "script": "M", "external module name": "M", "primitive type": "k" };
const text = (parts) => (parts || []).map((p) => p.text).join("");
function docOf(info) {
  let t = text(info.documentation);
  for (const tag of info.tags || []) { const x = text(tag.text); t += (t ? "\n" : "") + "@" + tag.name + (x ? " " + x : ""); }
  return t.slice(0, 1200);
}
onmessage = async (ev) => {
  const m = ev.data, id = m.id;
  const out = (o) => postMessage(Object.assign({ id, op: m.op }, o));
  try {
    if (m.op === "load") { await load(m.base); out({ ok: true, version: ts.version }); return; }
    await load(m.base);
    const name = "/main." + (m.ext || "ts");
    put(name, m.code);
    if (m.op === "complete") {
      const r = svc.getCompletionsAtPosition(name, m.pos, { includeCompletionsForModuleExports: false, includeCompletionsWithInsertText: false, includeAutomaticOptionalChainCompletions: false });
      const pre = String(m.prefix || "").toLowerCase();
      const sub = (n) => { if (!pre) return true; n = n.toLowerCase(); let p = 0; for (let i = 0; i < n.length && p < pre.length; i++) if (n[i] === pre[p]) p++; return p === pre.length; };
      const items = !r ? [] : r.entries.filter((e) => e.kind !== "warning" && sub(e.name)).slice(0, 300).map((e) => ({ n: e.name, k: KIND[e.kind] || "v", s: e.sortText || "", kind: e.kind, o: !!e.hasAction }));
      out({ items, member: !!(r && r.isMemberCompletion) });
    } else if (m.op === "detail") {
      const d = svc.getCompletionEntryDetails(name, m.pos, m.item, {}, undefined, undefined, undefined);
      out({ sig: d ? text(d.displayParts) : "", doc: d ? text(d.documentation).slice(0, 600) : "" });
    } else if (m.op === "hover") {
      const q = svc.getQuickInfoAtPosition(name, m.pos);
      out(q ? { sig: text(q.displayParts), doc: docOf(q), from: q.textSpan.start, to: q.textSpan.start + q.textSpan.length } : { none: true });
    } else if (m.op === "sig") {
      const s = svc.getSignatureHelpItems(name, m.pos, {});
      if (!s || !s.items.length) { out({ none: true }); return; }
      const it = s.items[Math.min(s.selectedItemIndex, s.items.length - 1)];
      const params = it.parameters.map((p) => text(p.displayParts));
      out({ label: text(it.prefixDisplayParts) + params.join(text(it.separatorDisplayParts)) + text(it.suffixDisplayParts), prefix: text(it.prefixDisplayParts).length, params, index: Math.min(s.argumentIndex, Math.max(0, params.length - 1)), doc: text(it.documentation).slice(0, 600), count: s.items.length });
    } else if (m.op === "diag") {
      const js = (m.ext || "ts") === "js";
      const list = svc.getSyntacticDiagnostics(name).concat(svc.getSemanticDiagnostics(name)).filter((d) => d.start != null && (js ? JS_OK.has(d.code) || d.category === 1 && d.code < 2000 : !IGNORE.has(d.code)));
      out({ problems: list.slice(0, 50).map((d) => ({ s: d.start, e: d.start + (d.length || 1), msg: ts.flattenDiagnosticMessageText(d.messageText, " ").slice(0, 200), code: d.code })) });
    } else out({ none: true });
  } catch (e) { out({ error: String((e && e.message) || e) }); }
};
`);

add("id", "py-prep", String.raw`
# Runs before your Python code: makes common things behave like normal Python.
import sys, time as _time
import gfx

_time.sleep = lambda s: gfx.sleep(s)   # time.sleep also shows pending drawing

async def _cronoff_prep(code):
    import ast, os
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return code
    names = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            names.update(a.name.split(".")[0] for a in n.names)
        elif isinstance(n, ast.ImportFrom) and n.module and n.level == 0:
            names.add(n.module.split(".")[0])
    # requests / urllib: use the browser's network (the site must allow cross-origin requests)
    if names & {"requests", "urllib3"}:
        try:
            import pyodide_js
            await pyodide_js.loadPackage("pyodide-http")
            import pyodide_http
            pyodide_http.patch_all()
        except Exception:
            pass
    # matplotlib: plt.show() draws the figures in the graphics window
    if "matplotlib" in names:
        try:
            os.environ["MPLBACKEND"] = "Agg"
            import matplotlib
            matplotlib.use("Agg")
            import matplotlib.pyplot as plt
            def _show(*a, **k):
                import io, base64
                for num in plt.get_fignums():
                    buf = io.BytesIO()
                    plt.figure(num).savefig(buf, format="png", dpi=100)
                    gfx.picture("data:image/png;base64," + base64.b64encode(buf.getvalue()).decode())
                plt.close("all")
            plt.show = _show
        except Exception:
            pass
    # asyncio.run(main()) -> await main(): the run itself already lives inside an event loop
    if "asyncio" in names and "asyncio.run" in code:
        class _T(ast.NodeTransformer):
            def visit_FunctionDef(self, n): return n
            visit_AsyncFunctionDef = visit_Lambda = visit_ClassDef = visit_FunctionDef
            def visit_Call(self, n):
                self.generic_visit(n)
                f = n.func
                if isinstance(f, ast.Attribute) and f.attr == "run" and isinstance(f.value, ast.Name) and f.value.id == "asyncio" and n.args:
                    return ast.copy_location(ast.Await(value=n.args[0]), n)
                return n
        try:
            tree = _T().visit(tree)
            ast.fix_missing_locations(tree)
            code = ast.unparse(tree)
        except Exception:
            pass
    return code
`);

add("id", "py-dbg", String.raw`
# Phase 11: step debugger for Python. It is built on sys.settrace, the hook that bdb and pdb use, and runs inside the Pyodide worker.
# Two ways to wait for the page:
#   _Dbg     (default)  blocks the worker with Atomics.wait while paused (needs cross-origin isolation).
#   _GenDbg  (fallback) turns your functions into coroutines that pause with ${B}await${B} (no shared memory needed, a bit less complete).
import sys, json, reprlib, inspect, ast, types, builtins, copy, asyncio, collections

_MAXREPR = 200      # longest value text shown
_MAXKIDS = 100      # most children listed when a value is expanded
_MAXDEPTH = 8       # deepest expansion shown in the panel

class _DbgStop(BaseException):
    """Raised inside the program to end it when you press Stop."""

_R = reprlib.Repr()
_R.maxlevel = 2; _R.maxlist = _R.maxtuple = _R.maxset = _R.maxfrozenset = _R.maxdeque = _R.maxarray = 8
_R.maxdict = 6; _R.maxstring = 80; _R.maxlong = 40; _R.maxother = 120

def _short(v):
    try:
        s = _R.repr(v)
    except Exception as e:
        s = "<repr failed: %s>" % type(e).__name__
    if len(s) > _MAXREPR:
        s = s[:_MAXREPR] + "\u2026"
    return s

def _tname(v):
    try:
        return type(v).__name__
    except Exception:
        return "?"

_SKIP_T = (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type, types.MethodType)

class _Base:
    def __init__(self, host, opts):
        self.host = host
        self.entry = bool(opts.get("entry"))
        self.mode = "in" if self.entry else "run"
        self.step_depth = 0
        self.depth = 0
        self.user = dict(opts.get("files") or {})        # co_filename -> name shown to the person
        self.byname = {v: k for k, v in self.user.items()}
        self.bps = {}                                    # co_filename -> {line: condition or None}
        self.valid = {}                                  # co_filename -> sorted lines that hold code
        self.req = {}                                    # name -> [[line, cond], ...] as the page sent them
        self.watches = list(opts.get("watches") or [])
        self.quit = False
        self.n = 0
        self.refs = {}
        self.nref = 0
        self.frames = []
        self.entered = False
        self.configure({"bps": opts.get("bps") or {}, "watches": self.watches})

    # ----- breakpoints and watches -----
    def configure(self, c):
        if "watches" in c:
            self.watches = [str(w) for w in (c.get("watches") or [])][:50]
        if "bps" in c:
            self.req = c["bps"] or {}
            self.rebuild()

    def rebuild(self):
        self.bps.clear()
        moved = {}
        for name, lst in self.req.items():
            fn = self.byname.get(name)
            if fn is None:
                continue
            valid = self.valid.get(fn)
            out = {}
            mp = {}
            for item in lst:
                ln = int(item[0]); cond = item[1] if len(item) > 1 and item[1] else None
                if valid:
                    nxt = next((v for v in valid if v >= ln), None)
                    if nxt is None:
                        mp[ln] = 0
                        continue
                    mp[ln] = nxt
                    ln2 = nxt
                else:
                    mp[ln] = ln
                    ln2 = ln
                if ln2 not in out or cond is None:
                    out[ln2] = cond
            if out:
                self.bps[fn] = out
            moved[name] = mp
        self.post({"ev": "bpmap", "map": moved})

    def note_code(self, fn, co):
        lines = set()
        stack = [co]
        while stack:
            c = stack.pop()
            for _s, _e, ln in c.co_lines():
                if ln:
                    lines.add(ln)
            for k in c.co_consts:
                if isinstance(k, types.CodeType):
                    stack.append(k)
        self.valid[fn] = sorted(lines)

    def learn(self, fn):
        """Which lines of an imported tab can hold a breakpoint (read from the file Run wrote)."""
        self.valid[fn] = []
        try:
            with open(fn) as fh:
                src = fh.read()
            self.note_code(fn, compile(src, fn, "exec"))
            if self.valid[fn]:
                self.rebuild()
        except Exception:
            pass

    def post(self, m):
        try:
            self.host.post(json.dumps(m))
        except Exception:
            pass

    # ----- values -----
    def ref(self, v):
        self.nref += 1
        self.refs[self.nref] = v
        return self.nref

    def kids(self, v):
        """Children of a value as [(shown key, value)], or None when it has none."""
        try:
            if isinstance(v, dict):
                return [(_short(k), x) for k, x in list(v.items())[:_MAXKIDS]], len(v)
            if isinstance(v, (list, tuple, collections.deque)):
                return [(str(i), x) for i, x in enumerate(list(v)[:_MAXKIDS])], len(v)
            if isinstance(v, (set, frozenset)):
                return [("\u2022", x) for x in list(v)[:_MAXKIDS]], len(v)
            if isinstance(v, (str, bytes, bytearray, int, float, complex, bool, type(None), _SKIP_T)):
                return None
            d = getattr(v, "__dict__", None)
            items = []
            if isinstance(d, dict):
                items = [(k, x) for k, x in d.items() if not (isinstance(k, str) and k.startswith("__"))]
            sl = []
            for cls in type(v).__mro__:
                s = cls.__dict__.get("__slots__", ())
                if isinstance(s, str):
                    s = (s,)
                for nm in s:
                    if nm in ("__dict__", "__weakref__"):
                        continue
                    if hasattr(v, nm):
                        sl.append((nm, getattr(v, nm)))
            items += sl
            if not items:
                return None
            return items[:_MAXKIDS], len(items)
        except Exception:
            return None

    def entry_for(self, name, v, level=0):
        e = {"n": str(name), "t": _tname(v), "v": _short(v), "r": 0, "c": 0}
        if level < _MAXDEPTH:
            k = self.kids(v)
            if k:
                e["r"] = self.ref(v)
                e["c"] = k[1]
        return e

    def children(self, ref, level=1):
        v = self.refs.get(ref)
        k = self.kids(v) if v is not None or ref in self.refs else None
        if not k:
            return []
        out = [self.entry_for(n, x, level) for n, x in k[0]]
        if k[1] > len(k[0]):
            out.append({"n": "\u2026", "t": "", "v": "%d more not shown" % (k[1] - len(k[0])), "r": 0, "c": 0})
        return out

    def vars_of(self, d, globals_=False):
        out = []
        try:
            items = list(d.items())
        except Exception:
            return out
        for k, v in items:
            if not isinstance(k, str) or k.startswith("__") or k.startswith("_cronoff"):
                continue
            if globals_ and isinstance(v, _SKIP_T):
                continue
            out.append(self.entry_for(k, v))
        return out

    def frame_vars(self, i):
        if i < 0 or i >= len(self.frames):
            return {"i": i, "locals": [], "globals": []}
        f = self.frames[i]["f"]
        loc, glob = f.f_locals, f.f_globals
        mod = loc is glob
        return {"i": i, "locals": [] if mod else self.vars_of(loc), "globals": self.vars_of(glob, True), "module": mod}

    def eval_watch(self, expr, i):
        if i < 0 or i >= len(self.frames):
            return {"expr": expr, "ok": False, "err": "no frame"}
        f = self.frames[i]["f"]
        try:
            v = eval(expr, f.f_globals, f.f_locals)
            e = self.entry_for(expr, v)
            e.update({"expr": expr, "ok": True})
            return e
        except BaseException as ex:
            if isinstance(ex, _DbgStop):
                raise
            return {"expr": expr, "ok": False, "err": "%s: %s" % (type(ex).__name__, str(ex)[:150])}

    def eval_all(self, i):
        return [self.eval_watch(w, i) for w in self.watches]

    # ----- the stack and the paused message -----
    def collect(self, frame, lineno=None):
        out = []
        f = frame
        first = True
        while f is not None and len(out) < 60:
            fn = f.f_code.co_filename
            if fn in self.user:
                nm = f.f_code.co_name
                if nm.startswith("__cr_tw_"):
                    nm = nm.split("_", 4)[4]
                out.append({"f": f, "line": (lineno if (first and lineno) else f.f_lineno), "name": nm, "file": self.user[fn]})
                first = False
            f = f.f_back
        return out

    def state(self, reason, exc=None):
        self.refs.clear(); self.nref = 0
        top = self.frames[0] if self.frames else None
        fv = self.frame_vars(0)
        m = {"ev": "paused", "reason": reason,
             "frames": [{"i": i, "name": x["name"], "file": x["file"], "line": x["line"]} for i, x in enumerate(self.frames)],
             "vars": fv, "watches": self.eval_all(0)}
        if top:
            m["file"] = top["file"]; m["line"] = top["line"]
        if exc is not None:
            m["exc"] = {"type": type(exc).__name__, "msg": str(exc)[:300]}
        return m

    def cond_ok(self, frame, cond):
        try:
            return bool(eval(cond, frame.f_globals, frame.f_locals))
        except BaseException as e:
            if isinstance(e, _DbgStop):
                raise
            self.cond_err = "%s: %s" % (type(e).__name__, str(e)[:120])
            return True          # a broken condition stops, so you notice it (like pdb)

    # one command while paused. Returns the resume word, or None to keep waiting.
    def answer(self, c):
        op = c.get("cmd")
        if op in ("continue", "over", "in", "out"):
            return op
        if op == "stop":
            self.quit = True
            raise _DbgStop()
        if op == "cfg":
            self.configure(c)
        elif op == "frame":
            self.post(self.frame_vars(int(c.get("i", 0))) | {"ev": "frame"})
        elif op == "expand":
            ref = int(c.get("ref", 0))
            self.post({"ev": "children", "ref": ref, "items": self.children(ref, int(c.get("level", 1)))})
        elif op == "watch":
            self.post({"ev": "watches", "i": int(c.get("i", 0)), "items": self.eval_all(int(c.get("i", 0)))})
        return None

    def apply(self, op):
        self.refs.clear(); self.nref = 0
        self.frames = []
        if op == "continue":
            self.mode = "run"
        else:
            self.mode = op
            self.step_depth = self.depth

    def postmortem_frames(self, exc):
        tb = exc.__traceback__
        out = []
        while tb is not None:
            f = tb.tb_frame
            fn = f.f_code.co_filename
            if fn in self.user:
                out.append({"f": f, "line": tb.tb_lineno, "name": f.f_code.co_name, "file": self.user[fn]})
            tb = tb.tb_next
        out.reverse()
        return out[:60]


class _Dbg(_Base):
    """Shared-memory mode: the worker sleeps in Atomics.wait while the program is paused."""
    def install(self):
        d = self
        user = self.user
        bps = self.bps

        def ltrace(frame, event, arg):
            if event == "line":
                d.n += 1
                if not (d.n & 127):
                    d.poll()
                fb = bps.get(frame.f_code.co_filename)
                m = d.mode
                if fb is not None:
                    ln = frame.f_lineno
                    if ln in fb:
                        c = fb[ln]
                        if c is None or d.cond_ok(frame, c):
                            d.pause(frame, "breakpoint")
                            return ltrace
                if m == "in":
                    d.pause(frame, "entry" if (d.entry and not d.entered) else "step")
                elif m == "over":
                    if d.depth <= d.step_depth:
                        d.pause(frame, "step")
                elif m == "out":
                    if d.depth < d.step_depth:
                        d.pause(frame, "step")
            elif event == "return":
                d.depth -= 1
                m = d.mode
                if (m == "out" or m == "over") and d.depth < d.step_depth:      # came back to the caller: stop on the line of the call
                    back = frame.f_back
                    if back is not None and back.f_code.co_filename in user:
                        d.pause(back, "step")
            return ltrace

        def gtrace(frame, event, arg):
            fn = frame.f_code.co_filename
            if fn not in user:
                return None
            if fn not in d.valid:
                d.learn(fn)
            m = d.mode
            has = bool(bps.get(fn))
            if m == "run":
                if not has:
                    return None
            elif m != "in":
                if d.depth >= d.step_depth and not has:
                    return None
            d.depth += 1
            return ltrace

        sys.settrace(gtrace)

    def poll(self):
        while True:
            s = self.host.take()
            if not s:
                return
            try:
                c = json.loads(s)
            except Exception:
                continue
            self.answer(c)

    def pause(self, frame, reason, frames=None, exc=None):
        try:
            self.entered = True
            self.frames = frames if frames is not None else self.collect(frame)
            if not self.frames:
                return
            self.host.flush()
            self.cond_err = getattr(self, "cond_err", None)
            msg = self.state(reason, exc)
            if self.cond_err:
                msg["note"] = "Condition error: " + self.cond_err
                self.cond_err = None
            self.post(msg)
            while True:
                c = json.loads(self.host.wait())
                op = self.answer(c)
                if op:
                    self.apply(op)
                    self.post({"ev": "running"})
                    return
        except _DbgStop:
            raise
        except Exception as e:      # a bug in the debugger itself must never kill your program
            self.post({"ev": "error", "text": "debugger: %s: %s" % (type(e).__name__, e)})
            self.mode = "run"


async def _cronoff_dbg_run(code, g, host, opts_json):
    opts = json.loads(opts_json)
    d = _Dbg(host, opts)
    co = compile(code, "<cronoff-main>", "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT, dont_inherit=True)   # syntax errors come out the usual way
    d.note_code("<cronoff-main>", co)
    d.rebuild()
    d.post({"ev": "started", "mode": "sab"})
    d.install()
    try:
        r = eval(co, g)
        if inspect.iscoroutine(r):
            await r
    except _DbgStop:
        pass
    except SystemExit:
        pass
    except BaseException as e:
        sys.settrace(None)
        stopped = False
        fr = d.postmortem_frames(e)
        if fr and not d.quit:
            try:
                d.pause(None, "exception", fr, e)
            except _DbgStop:
                stopped = True
        if not stopped:
            raise
    finally:
        sys.settrace(None)
        d.post({"ev": "ended"})


# ---------------- fallback: no shared memory, so the program pauses with ${B}await${B} ----------------
# Your own functions are copied into coroutine twins that await a step hook before each statement. The original functions stay
# as they were, so callbacks (sorted(key=...), map, class special methods) keep working; they just run without stepping.
_FALLBACK_NOTE = "Limited mode (this page is not cross-origin isolated): steps through top-level code and your own functions. Library callbacks, special methods (__init__...), generators, lambdas and decorated functions run without stepping."

class _GenDbg(_Base):
    async def pause(self, frame, reason, frames=None, exc=None):
        try:
            self.entered = True
            self.frames = frames if frames is not None else self.collect(frame)
            if not self.frames:
                return
            self.host.flush()
            msg = self.state(reason, exc)
            if getattr(self, "cond_err", None):
                msg["note"] = "Condition error: " + self.cond_err
                self.cond_err = None
            self.post(msg)
            while True:
                s = await self.host.waitAsync()
                op = self.answer(json.loads(s))
                if op:
                    self.apply(op)
                    self.post({"ev": "running"})
                    return
        except _DbgStop:
            raise
        except Exception as e:
            self.post({"ev": "error", "text": "debugger: %s: %s" % (type(e).__name__, e)})
            self.mode = "run"

    def depth_of(self, f):
        n = 0
        while f is not None:
            if f.f_code.co_filename in self.user:
                n += 1
            f = f.f_back
        return n

    async def step(self, line):
        if self.quit:
            raise _DbgStop()
        fr = sys._getframe(1)
        fn = fr.f_code.co_filename
        why = None
        fb = self.bps.get(fn)
        if fb is not None and line in fb:
            c = fb[line]
            if c is None or self.cond_ok(fr, c):
                why = "breakpoint"
        if why is None:
            m = self.mode
            if m == "in":
                why = "entry" if (self.entry and not self.entered) else "step"
            elif m == "over":
                if self.depth_of(fr) <= self.step_depth:
                    why = "step"
            elif m == "out":
                if self.depth_of(fr) < self.step_depth:
                    why = "step"
        if why:
            self.depth = self.depth_of(fr)
            await self.pause(fr, why, None)
            return
        self.n += 1
        if not (self.n & 255):
            await asyncio.sleep(0)               # let the page's messages (Stop, breakpoint changes) in
            while True:
                s = self.host.take()
                if not s:
                    break
                self.answer(json.loads(s))

    async def call(self, f, /, *a, **k):
        if self.quit:
            raise _DbgStop()
        if f is builtins.input:
            return await self.read_line(*a)
        if f is _time_sleep():
            return await asyncio.sleep(*a)
        fn = f
        pre = ()
        if isinstance(f, types.MethodType):
            fn = f.__func__
            pre = (f.__self__,)
        tw = getattr(fn, "__cr_async__", None)
        if tw is not None:
            return await tw(*pre, *a, **k)
        return f(*a, **k)

    async def read_line(self, prompt=""):
        if prompt != "":
            sys.stdout.write(str(prompt))
        s = await self.host.readLine()
        if s is None:
            raise EOFError("EOF when reading a line")
        return str(s)


def _time_sleep():
    import time
    return time.sleep


def _link(f, tw):
    tw.__defaults__ = f.__defaults__
    tw.__kwdefaults__ = f.__kwdefaults__
    f.__cr_async__ = tw


class _Twin(ast.NodeTransformer):
    """Builds the stepping copy of the code: a step hook before every statement, calls routed through the debugger."""
    def __init__(self):
        self.can_await = True
        self.n_twins = 0

    def hook(self, stmts):
        out = []
        for i, s in enumerate(stmts):
            s = self.visit(s)
            if s is None:
                continue
            items = s if isinstance(s, list) else [s]
            for it in items:
                if (self.can_await and isinstance(it, ast.stmt) and hasattr(it, "lineno")
                        and not isinstance(it, (ast.Global, ast.Nonlocal))
                        and not getattr(it, "name", "").startswith("__cr_tw_")
                        and not (isinstance(it, ast.ImportFrom) and it.module == "__future__")
                        and not (i == 0 and isinstance(it, ast.Expr) and isinstance(it.value, ast.Constant) and isinstance(it.value.value, str))
                        and not getattr(it, "_cr_skip", False)):
                    h = ast.Expr(value=ast.Await(value=ast.Call(func=ast.Name(id="__cr_step__", ctx=ast.Load()), args=[ast.Constant(value=it.lineno)], keywords=[])))
                    ast.copy_location(h, it)
                    ast.fix_missing_locations(h)
                    out.append(h)
                out.append(it)
        return out

    def visit_Module(self, node):
        node.body = self.hook(node.body)
        return node

    def generic_visit(self, node):
        if isinstance(node, (ast.If, ast.For, ast.AsyncFor, ast.While, ast.With, ast.AsyncWith, ast.Try, ast.ExceptHandler)) or type(node).__name__ == "TryStar":
            for field, value in ast.iter_fields(node):
                if field in ("body", "orelse", "finalbody") and isinstance(value, list):
                    setattr(node, field, self.hook(value))
                elif isinstance(value, ast.AST):
                    setattr(node, field, self.visit(value))
                elif isinstance(value, list):
                    setattr(node, field, [self.visit(x) if isinstance(x, ast.AST) else x for x in value])
            return node
        if isinstance(node, ast.Match):
            node.subject = self.visit(node.subject)
            for c in node.cases:
                c.body = self.hook(c.body)
            return node
        return super().generic_visit(node)

    def visit_Call(self, node):
        self.generic_visit(node)
        if not self.can_await:
            return node
        if isinstance(node.func, ast.Name) and node.func.id in ("super", "__cr_step__", "__cr_call__", "__cr_link__"):
            return node
        c = ast.Call(func=ast.Name(id="__cr_call__", ctx=ast.Load()), args=[node.func] + node.args, keywords=node.keywords)
        a = ast.Await(value=c)
        ast.copy_location(c, node)
        ast.copy_location(a, node)
        return a

    def _no_await(self, node):
        old = self.can_await
        self.can_await = False
        try:
            return self.generic_visit(node)
        finally:
            self.can_await = old

    visit_Lambda = _no_await
    visit_ListComp = _no_await
    visit_SetComp = _no_await
    visit_DictComp = _no_await
    visit_GeneratorExp = _no_await

    def visit_ClassDef(self, node):
        old = self.can_await
        self.can_await = False        # a class body is not a place for await
        try:
            out = []
            for s in node.body:
                r = self.visit(s)
                out.extend(r if isinstance(r, list) else [r])
            node.body = out or [ast.Pass()]
        finally:
            self.can_await = old
        return node

    def visit_AsyncFunctionDef(self, node):
        old = self.can_await
        self.can_await = True
        try:
            node.body = self.hook(node.body)
        finally:
            self.can_await = old
        return node

    def visit_FunctionDef(self, node):
        has_yield = any(isinstance(x, (ast.Yield, ast.YieldFrom)) for x in self._own_nodes(node))
        dunder = node.name.startswith("__") and node.name.endswith("__")
        plain = all(isinstance(d, ast.Name) and d.id in ("staticmethod", "classmethod") for d in node.decorator_list)
        if has_yield or dunder or not plain:
            return node                       # runs as written, without stepping
        self.n_twins += 1
        tw = copy.deepcopy(node)
        tw.decorator_list = []
        tw.name = "__cr_tw_%d_%s" % (self.n_twins, node.name)
        a = tw.args                           # defaults come from the original (see _link); no second evaluation here
        a.defaults = [ast.Constant(value=None) for _ in a.defaults]
        a.kw_defaults = [None if x is None else ast.Constant(value=None) for x in a.kw_defaults]
        for x in list(a.posonlyargs) + list(a.args) + list(a.kwonlyargs) + [a.vararg, a.kwarg]:
            if x is not None:
                x.annotation = None
        old = self.can_await
        self.can_await = True
        try:
            body = self.hook(tw.body)
        finally:
            self.can_await = old
        atw = ast.AsyncFunctionDef(name=tw.name, args=tw.args, body=body, decorator_list=[], returns=None, type_comment=None)
        if hasattr(tw, "type_params"):
            atw.type_params = []
        ast.copy_location(atw, node)
        link = ast.Expr(value=ast.Call(func=ast.Name(id="__cr_link__", ctx=ast.Load()), args=[ast.Name(id=node.name, ctx=ast.Load()), ast.Name(id=tw.name, ctx=ast.Load())], keywords=[]))
        ast.copy_location(link, node)
        link._cr_skip = True
        deco = node.decorator_list
        node.decorator_list = []              # decorate after the twin is attached
        out = [node, atw, link]
        if deco:
            val = ast.Name(id=node.name, ctx=ast.Load())
            for d in reversed(deco):
                val = ast.Call(func=d, args=[val], keywords=[])
            re_ = ast.Assign(targets=[ast.Name(id=node.name, ctx=ast.Store())], value=val)
            ast.copy_location(re_, node)
            re_._cr_skip = True
            out.append(re_)
        return out

    def _own_nodes(self, fn):
        stack = list(fn.body)
        while stack:
            n = stack.pop()
            yield n
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
                continue
            stack.extend(ast.iter_child_nodes(n))


def _cronoff_gen_transform(code):
    tree = ast.parse(code)
    tree = _Twin().visit(tree)
    ast.fix_missing_locations(tree)
    return compile(tree, "<cronoff-main>", "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT, dont_inherit=True)


async def _cronoff_dbg_run_gen(code, g, host, opts_json):
    opts = json.loads(opts_json)
    d = _GenDbg(host, opts)
    src = compile(code, "<cronoff-main>", "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT, dont_inherit=True)   # syntax errors come out the usual way
    d.note_code("<cronoff-main>", src)
    d.rebuild()
    co = _cronoff_gen_transform(code)
    g["__cr_step__"] = d.step
    g["__cr_call__"] = d.call
    g["__cr_link__"] = _link
    d.post({"ev": "started", "mode": "gen", "note": _FALLBACK_NOTE})
    try:
        r = eval(co, g)
        if inspect.iscoroutine(r):
            await r
    except _DbgStop:
        pass
    except SystemExit:
        pass
    except BaseException as e:
        fr = d.postmortem_frames(e)
        stopped = False
        if fr and not d.quit:
            try:
                await d.pause(None, "exception", fr, e)
            except _DbgStop:
                stopped = True
        if not stopped:
            raise
    finally:
        for k in ("__cr_step__", "__cr_call__", "__cr_link__"):
            g.pop(k, None)
        d.post({"ev": "ended"})
`);

add("id", "py-pygame", String.raw`
# A small pygame look-alike for Cronoff. It draws through the gfx window (import gfx).
# Supported: display, draw (rect/circle/line/lines/polygon/ellipse), event, key, mouse, time.Clock, font text, Rect, Vector2, simple sounds.
import sys, types, time as _time
import gfx

def _mod(name, **attrs):
    m = types.ModuleType(name)
    m.__dict__.update(attrs)
    sys.modules[name] = m
    return m

class error(Exception):
    pass

_NAMED = {"black": (0, 0, 0), "white": (255, 255, 255), "red": (255, 0, 0), "green": (0, 128, 0), "lime": (0, 255, 0),
          "blue": (0, 0, 255), "yellow": (255, 255, 0), "gray": (128, 128, 128), "grey": (128, 128, 128),
          "orange": (255, 165, 0), "purple": (128, 0, 128), "pink": (255, 192, 203), "cyan": (0, 255, 255),
          "magenta": (255, 0, 255), "brown": (165, 42, 42)}

def Color(*a):
    if len(a) == 1:
        c = a[0]
        if isinstance(c, str):
            if c.startswith("#"):
                h = c[1:]
                return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)
            return _NAMED.get(c.lower(), (0, 0, 0)) + (255,)
        a = tuple(c)
    return tuple(a) if len(a) > 3 else tuple(a) + (255,)

def _css(c):
    if isinstance(c, str):
        return c
    c = tuple(c)
    return "rgb(%d,%d,%d)" % (int(c[0]), int(c[1]), int(c[2]))

class Rect:
    def __init__(self, *a):
        if len(a) == 1:
            a = tuple(a[0])
        if len(a) == 2:
            (x, y), (w, h) = a
        else:
            x, y, w, h = a
        self.x, self.y, self.w, self.h = x, y, w, h
    width = property(lambda s: s.w, lambda s, v: setattr(s, "w", v))
    height = property(lambda s: s.h, lambda s, v: setattr(s, "h", v))
    left = property(lambda s: s.x, lambda s, v: setattr(s, "x", v))
    top = property(lambda s: s.y, lambda s, v: setattr(s, "y", v))
    right = property(lambda s: s.x + s.w, lambda s, v: setattr(s, "x", v - s.w))
    bottom = property(lambda s: s.y + s.h, lambda s, v: setattr(s, "y", v - s.h))
    centerx = property(lambda s: s.x + s.w // 2, lambda s, v: setattr(s, "x", v - s.w // 2))
    centery = property(lambda s: s.y + s.h // 2, lambda s, v: setattr(s, "y", v - s.h // 2))
    center = property(lambda s: (s.centerx, s.centery), lambda s, v: (setattr(s, "centerx", v[0]), setattr(s, "centery", v[1])) and None)
    topleft = property(lambda s: (s.x, s.y), lambda s, v: (setattr(s, "x", v[0]), setattr(s, "y", v[1])) and None)
    size = property(lambda s: (s.w, s.h))
    def __iter__(self): return iter((self.x, self.y, self.w, self.h))
    def __getitem__(self, i): return (self.x, self.y, self.w, self.h)[i]
    def __eq__(self, o): return tuple(self) == tuple(o)
    def __repr__(self): return "<rect(%s, %s, %s, %s)>" % tuple(self)
    def copy(self): return Rect(self.x, self.y, self.w, self.h)
    def move(self, dx, dy): return Rect(self.x + dx, self.y + dy, self.w, self.h)
    def move_ip(self, dx, dy): self.x += dx; self.y += dy
    def inflate(self, dx, dy): return Rect(self.x - dx // 2, self.y - dy // 2, self.w + dx, self.h + dy)
    def inflate_ip(self, dx, dy): self.x -= dx // 2; self.y -= dy // 2; self.w += dx; self.h += dy
    def collidepoint(self, *p):
        if len(p) == 1: p = tuple(p[0])
        return self.x <= p[0] < self.x + self.w and self.y <= p[1] < self.y + self.h
    def colliderect(self, o):
        o = Rect(o)
        return self.x < o.x + o.w and o.x < self.x + self.w and self.y < o.y + o.h and o.y < self.y + self.h
    def contains(self, o):
        o = Rect(o)
        return o.x >= self.x and o.y >= self.y and o.x + o.w <= self.x + self.w and o.y + o.h <= self.y + self.h

class Vector2:
    def __init__(self, x=0, y=0):
        if not isinstance(x, (int, float)): x, y = x
        self.x, self.y = x, y
    def __iter__(self): return iter((self.x, self.y))
    def __getitem__(self, i): return (self.x, self.y)[i]
    def __add__(self, o): return Vector2(self.x + o[0], self.y + o[1])
    def __sub__(self, o): return Vector2(self.x - o[0], self.y - o[1])
    def __mul__(self, k): return Vector2(self.x * k, self.y * k)
    __rmul__ = __mul__
    def __truediv__(self, k): return Vector2(self.x / k, self.y / k)
    def __neg__(self): return Vector2(-self.x, -self.y)
    def __eq__(self, o): return (self.x, self.y) == tuple(o)
    def __repr__(self): return "<Vector2(%s, %s)>" % (self.x, self.y)
    def length(self): return (self.x ** 2 + self.y ** 2) ** 0.5
    def normalize(self):
        n = self.length()
        return Vector2(self.x / n, self.y / n) if n else Vector2(0, 0)
    def distance_to(self, o): return (self - o).length()
    def dot(self, o): return self.x * o[0] + self.y * o[1]

class _Text:
    def __init__(self, text, color, size):
        self.text, self.color, self.size = text, color, size
    def get_width(self): return int(len(self.text) * self.size * 0.55)
    def get_height(self): return self.size
    def get_size(self): return (self.get_width(), self.get_height())
    def get_rect(self, **kw):
        r = Rect(0, 0, self.get_width(), self.get_height())
        for k, v in kw.items(): setattr(r, k, v)
        return r

class Surface:
    def __init__(self, size=None, flags=0, depth=0, _screen=False):
        if not _screen:
            raise NotImplementedError("pygame.Surface for off-screen images is not supported in Cronoff yet. Draw on the screen instead.")
        self._w, self._h = size
    def get_width(self): return self._w
    def get_height(self): return self._h
    def get_size(self): return (self._w, self._h)
    def get_rect(self, **kw):
        r = Rect(0, 0, self._w, self._h)
        for k, v in kw.items(): setattr(r, k, v)
        return r
    def fill(self, color, rect=None):
        r = Rect(rect) if rect is not None else Rect(0, 0, self._w, self._h)
        gfx.color(_css(color)); gfx.rect(r.x, r.y, r.w, r.h)
    def blit(self, src, dest, area=None):
        if not isinstance(src, _Text):
            raise NotImplementedError("Only rendered text can be blitted in Cronoff (no image surfaces yet).")
        p = dest.topleft if isinstance(dest, Rect) else tuple(dest)
        gfx.color(_css(src.color)); gfx.text(src.text, p[0], p[1], src.size)
    def set_at(self, pos, color):
        gfx.color(_css(color)); gfx.rect(pos[0], pos[1], 1, 1)

_screen = None

def _stroke(width):
    gfx.line_width(max(1, int(width)))

def _rect(surface, color, rect, width=0, border_radius=0, **kw):
    r = Rect(rect); gfx.color(_css(color))
    if width: _stroke(width); gfx.rect(r.x, r.y, r.w, r.h, False)
    else: gfx.rect(r.x, r.y, r.w, r.h)
    return r
def _circle(surface, color, center, radius, width=0, **kw):
    gfx.color(_css(color))
    if width: _stroke(width); gfx.circle(center[0], center[1], radius, False)
    else: gfx.circle(center[0], center[1], radius)
    return Rect(center[0] - radius, center[1] - radius, radius * 2, radius * 2)
def _ellipse(surface, color, rect, width=0):
    r = Rect(rect); gfx.color(_css(color))
    if width: _stroke(width); gfx.ellipse(r.centerx, r.centery, r.w / 2, r.h / 2, False)
    else: gfx.ellipse(r.centerx, r.centery, r.w / 2, r.h / 2)
    return r
def _line(surface, color, start, end, width=1):
    gfx.color(_css(color)); _stroke(width); gfx.line(start[0], start[1], end[0], end[1])
def _lines(surface, color, closed, points, width=1):
    pts = list(points)
    for i in range(len(pts) - 1): _line(surface, color, pts[i], pts[i + 1], width)
    if closed and len(pts) > 2: _line(surface, color, pts[-1], pts[0], width)
def _polygon(surface, color, points, width=0):
    gfx.color(_css(color)); gfx.poly_begin()
    for p in points: gfx.poly_point(p[0], p[1])
    if width: _stroke(width); gfx.poly_end(False)
    else: gfx.poly_end()

# --- input ---
QUIT, KEYDOWN, KEYUP, MOUSEMOTION, MOUSEBUTTONDOWN, MOUSEBUTTONUP = 256, 768, 769, 1024, 1025, 1026
_K = {}
for _c in "abcdefghijklmnopqrstuvwxyz":
    _K[ord(_c)] = ord(_c.upper())
for _c in "0123456789":
    _K[ord(_c)] = ord(_c)
_K.update({32: 32, 13: 13, 27: 27, 9: 9, 8: 8, 1073741904: 37, 1073741903: 39, 1073741906: 38, 1073741905: 40,
           1073742049: 16, 1073742053: 16, 1073742048: 17, 1073742052: 17})
_CONST = {"K_SPACE": 32, "K_RETURN": 13, "K_ESCAPE": 27, "K_TAB": 9, "K_BACKSPACE": 8, "K_LEFT": 1073741904,
          "K_RIGHT": 1073741903, "K_UP": 1073741906, "K_DOWN": 1073741905, "K_LSHIFT": 1073742049, "K_RSHIFT": 1073742053,
          "K_LCTRL": 1073742048, "K_RCTRL": 1073742052, "QUIT": QUIT, "KEYDOWN": KEYDOWN, "KEYUP": KEYUP,
          "MOUSEMOTION": MOUSEMOTION, "MOUSEBUTTONDOWN": MOUSEBUTTONDOWN, "MOUSEBUTTONUP": MOUSEBUTTONUP,
          "SRCALPHA": 65536, "FULLSCREEN": 1, "RESIZABLE": 16, "DOUBLEBUF": 1073741824}
for _c in "abcdefghijklmnopqrstuvwxyz0123456789":
    _CONST["K_" + _c] = ord(_c)

class Event:
    def __init__(self, type, **kw):
        self.type = type; self.__dict__.update(kw)
    def __repr__(self): return "<Event(%d %s)>" % (self.type, self.__dict__)

_pk, _pb, _pp = set(), 0, None
def _get_events():
    global _pk, _pb, _pp
    out = []
    cur = {k for k, code in _K.items() if gfx.keycode(code)}
    for k in sorted(cur - _pk): out.append(Event(KEYDOWN, key=k, unicode=chr(k) if 32 <= k < 127 else "", mod=0))
    for k in sorted(_pk - cur): out.append(Event(KEYUP, key=k, mod=0))
    _pk = cur
    pos = (gfx.mouse_x(), gfx.mouse_y()); b = gfx.mouse_buttons()
    if _pp is not None and pos != _pp: out.append(Event(MOUSEMOTION, pos=pos, rel=(pos[0] - _pp[0], pos[1] - _pp[1]), buttons=_mouse_pressed()))
    _pp = pos
    for bit, num in ((1, 1), (4, 2), (2, 3)):
        if (b & bit) and not (_pb & bit): out.append(Event(MOUSEBUTTONDOWN, pos=pos, button=num))
        if (_pb & bit) and not (b & bit): out.append(Event(MOUSEBUTTONUP, pos=pos, button=num))
    _pb = b
    return out
def _mouse_pressed(num_buttons=3):
    b = gfx.mouse_buttons()
    return (bool(b & 1), bool(b & 4), bool(b & 2))
class _Keys:
    def __getitem__(self, k):
        code = _K.get(k)
        return bool(code is not None and gfx.keycode(code))

class Clock:
    def __init__(self):
        self._last = _time.time() * 1000.0; self._dt = 0.0
    def tick(self, fps=0):
        now = _time.time() * 1000.0
        if fps:
            wait = 1000.0 / fps - (now - self._last)
            if wait > 0:
                gfx.sleep(wait / 1000.0)
            else:
                gfx.flip()
            now = _time.time() * 1000.0
        else:
            gfx.flip()
        self._dt = now - self._last; self._last = now
        return int(self._dt)
    def tick_busy_loop(self, fps=0): return self.tick(fps)
    def get_time(self): return int(self._dt)
    def get_fps(self): return 1000.0 / self._dt if self._dt else 0.0

_t0 = _time.time()
def _set_mode(size=(640, 480), flags=0, depth=0, *a, **kw):
    global _screen, _pk, _pb, _pp
    _pk, _pb, _pp = set(), 0, None
    gfx.window(size[0], size[1])
    _screen = Surface(size, _screen=True)
    return _screen
def _get_ticks(): return int((_time.time() - _t0) * 1000)
def _wait(ms): gfx.sleep(ms / 1000.0); return int(ms)

class Font:
    def __init__(self, name=None, size=24): self.size_px = int(size or 24)
    def render(self, text, antialias=True, color=(255, 255, 255), background=None): return _Text(str(text), color, self.size_px)
    def size(self, text): return (int(len(str(text)) * self.size_px * 0.55), self.size_px)
    def get_height(self): return self.size_px
def _sysfont(name=None, size=24, bold=False, italic=False): return Font(name, size)

class Sound:
    def __init__(self, *a, **kw): pass
    def play(self, *a, **kw): gfx.beep(440, 120)
    def stop(self): pass
    def set_volume(self, v): pass
def _no_image(*a, **kw):
    raise NotImplementedError("pygame.image is not supported in Cronoff yet. Draw shapes with pygame.draw instead.")

_music = _mod("pygame.mixer.music", load=lambda *a: None, play=lambda *a, **k: None, stop=lambda: None, set_volume=lambda v: None)
_pg = _mod("pygame", error=error, Rect=Rect, Color=Color, Surface=Surface, Vector2=Vector2, Clock=None, Event=Event,
           init=lambda: (5, 0), quit=lambda: None, get_init=lambda: True, **_CONST)
_pg.time = _mod("pygame.time", Clock=Clock, get_ticks=_get_ticks, wait=_wait, delay=_wait)
_pg.Clock = Clock
_pg.draw = _mod("pygame.draw", rect=_rect, circle=_circle, ellipse=_ellipse, line=_line, aaline=_line, lines=_lines, polygon=_polygon)
_pg.display = _mod("pygame.display", set_mode=_set_mode, set_caption=lambda *a: None, flip=gfx.flip, update=lambda *a: gfx.flip(),
                   get_surface=lambda: _screen, init=lambda: None, quit=lambda: None)
_pg.event = _mod("pygame.event", get=lambda *a, **k: _get_events(), poll=lambda: (_get_events() or [None])[0], pump=lambda: None, clear=lambda *a: None, Event=Event)
_pg.key = _mod("pygame.key", get_pressed=lambda: _Keys())
_pg.mouse = _mod("pygame.mouse", get_pos=lambda: (gfx.mouse_x(), gfx.mouse_y()), get_pressed=_mouse_pressed, set_visible=lambda v: None)
_pg.font = _mod("pygame.font", Font=Font, SysFont=_sysfont, init=lambda: None)
_pg.mixer = _mod("pygame.mixer", Sound=Sound, init=lambda *a, **k: None, music=_music)
_pg.image = _mod("pygame.image", load=_no_image)
_pg.math = _mod("pygame.math", Vector2=Vector2)
_pg.locals = _mod("pygame.locals", QUIT=QUIT, KEYDOWN=KEYDOWN, KEYUP=KEYUP, MOUSEMOTION=MOUSEMOTION, MOUSEBUTTONDOWN=MOUSEBUTTONDOWN,
                  MOUSEBUTTONUP=MOUSEBUTTONUP, Rect=Rect, Color=Color, **{k: v for k, v in _CONST.items() if k.startswith("K_")})
`);

add("id", "ruby-prelude", String.raw`
# Runs first inside every Ruby run: routes output and gets through the page.
require "js"
$stdout.sync = true
$stderr.sync = true

class CronoffStdin
  EOF_MARK = "\u0001EOF"
  def gets(*)
    s = JS.global.call(:__readLine).to_s
    return nil if s == EOF_MARK
    s + "\n"
  end
  def readline(*)
    s = gets
    raise EOFError, "end of file reached (no more input in the Input box)" if s.nil?
    s
  end
  def read(*)
    # Input box has text: read everything that is left. Empty box (typing live): one line, as there is no way to end it.
    return (gets || "") unless JS.global.call(:__stdinFixed).to_s == "true"
    all = +""
    while (s = gets)
      all << s
    end
    all
  end
  def readlines(*)
    each_line.to_a
  end
  def eof?
    false
  end
  def each_line
    return to_enum(:each_line) unless block_given?
    while (s = gets)
      yield s
    end
  end
  def tty?
    false
  end
end

module Kernel
  def gets(*)
    $stdin.gets
  end
  def readline(*)
    $stdin.readline
  end
  def readlines(*)
    $stdin.readlines
  end
end

$stdin = CronoffStdin.new
Object.send(:remove_const, :STDIN)
STDIN = $stdin

# Graphics window: Gfx.window(400, 300); Gfx.rect(10, 10, 50, 50); Gfx.flip; Gfx.sleep(0.016) ...
module Gfx
  G = JS.global[:gfx]
  %w[window clear color line_width line rect circle text flip sleep].each do |n|
    define_singleton_method(n) { |*a| G.call(n, *a); nil }
  end
  def self.key?(k)
    G.call(:key, k.to_s).to_s == "true"
  end
  def self.mouse_x
    G.call(:mouse_x).to_s.to_f.to_i
  end
  def self.mouse_y
    G.call(:mouse_y).to_s.to_f.to_i
  end
  def self.mouse_down?
    G.call(:mouse_down).to_s == "true"
  end
end
`);

add("data-game", "game.js", String.raw`
// STAR DODGER - run THIS tab. Click the game window first (so it gets the keyboard), then press Enter.
// The other tabs are parts of the game: config, input, sound, effects, player, enemies.
import { W, H, COLORS, PLAYER, KILLS_PER_LEVEL } from "./config.js";
import { wasPressed, endFrame } from "./input.js";
import { sfx, toggleMute, isMuted } from "./sound.js";
import { Player, updateBullets, drawBullets } from "./player.js";
import { enemies, pickups, resetEnemies, updateEnemies, damage, maybeDrop, drawEnemies, drawPickups } from "./enemies.js";
import { updateEffects, explode, popup, addShake, drawBackground, beginShake, endShake, drawEffects } from "./effects.js";

canvas.width = W;
canvas.height = H;

const player = new Player();
let bullets = [];
let state = "title";            // title -> play <-> paused -> over -> play ...
let score = 0, best = 0, kills = 0, level = 1, banner = 0, overTime = 0, last = 0;

function startGame() {
  player.reset(); bullets = []; resetEnemies();
  score = 0; kills = 0; level = 1; banner = 1.6;
  state = "play";
}

const hits = (a, ar, b, br) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (ar + br) ** 2;

function update(dt) {
  updateEffects(dt);
  if (state === "title") { if (wasPressed("Enter")) startGame(); return; }
  if (state === "over") { overTime += dt; if (overTime > 0.7 && wasPressed("Enter")) startGame(); return; }
  if (wasPressed("KeyP", "Escape")) { state = state === "paused" ? "play" : "paused"; }
  if (state === "paused") return;

  banner -= dt;
  player.update(dt, bullets);
  updateBullets(bullets, dt);
  updateEnemies(dt, level);

  // bullets hit enemies
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    for (let j = enemies.length - 1; j >= 0; j--) {
      const e = enemies[j];
      if (!hits(b, 3, e, e.def.radius)) continue;
      bullets.splice(i, 1);
      if (damage(e)) {
        enemies.splice(j, 1);
        score += e.def.score; kills += 1;
        explode(e.x, e.y, e.def.color, e.kind === "tank" ? 30 : 14);
        popup(e.x, e.y - 10, "+" + e.def.score, COLORS.bullet);
        addShake(e.kind === "tank" ? 8 : 3);
        sfx.boom();
        maybeDrop(e.x, e.y);
        if (kills % KILLS_PER_LEVEL === 0) { level += 1; banner = 1.6; sfx.levelUp(); }
      }
      break;
    }
  }

  // enemies crash into the player
  for (let j = enemies.length - 1; j >= 0; j--) {
    const e = enemies[j];
    if (!hits(player, PLAYER.radius - 3, e, e.def.radius)) continue;
    if (player.hit()) {
      enemies.splice(j, 1);
      explode(e.x, e.y, e.def.color, 18); explode(player.x, player.y, COLORS.ship, 24);
      addShake(14); sfx.hit();
      if (player.lives <= 0) {
        state = "over"; overTime = 0; best = Math.max(best, score);
        sfx.gameOver();
        console.log("Game over. Score: " + score + ", level: " + level + ", best: " + best);
        return;
      }
    }
  }

  // power-ups
  for (let k = pickups.length - 1; k >= 0; k--) {
    const p = pickups[k];
    if (!hits(player, PLAYER.radius, p, 11)) continue;
    pickups.splice(k, 1);
    sfx.pickup();
    if (p.type === "life") { player.lives = Math.min(PLAYER.maxLives, player.lives + 1); popup(p.x, p.y, "+1 life", COLORS.good); }
    else { player.rapid = 8; popup(p.x, p.y, "Rapid fire!", COLORS.bullet); }
  }
}

function text(str, x, y, size, color, align = "center", bold = true) {
  ctx.font = (bold ? "bold " : "") + size + "px sans-serif";
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function drawHud() {
  text("Score " + score, 12, 24, 18, COLORS.text, "left");
  text("Level " + level, W / 2, 24, 18, COLORS.dim);
  for (let i = 0; i < player.lives; i++) {               // lives as little ships
    const x = W - 20 - i * 22;
    ctx.fillStyle = COLORS.ship;
    ctx.beginPath(); ctx.moveTo(x, 10); ctx.lineTo(x + 8, 26); ctx.lineTo(x, 22); ctx.lineTo(x - 8, 26); ctx.closePath(); ctx.fill();
  }
  if (player.rapid > 0) {                                  // rapid-fire timer bar
    ctx.fillStyle = "#2d3748"; ctx.fillRect(12, 34, 80, 5);
    ctx.fillStyle = COLORS.bullet; ctx.fillRect(12, 34, 80 * Math.min(1, player.rapid / 8), 5);
  }
  if (isMuted()) text("muted (M)", W - 12, H - 10, 12, COLORS.dim, "right", false);
}

function draw() {
  drawBackground(ctx);
  beginShake(ctx);
  if (state !== "title") {
    drawPickups(ctx); drawEnemies(ctx); drawBullets(ctx, bullets);
    if (state !== "over") player.draw(ctx);
  }
  drawEffects(ctx);
  endShake(ctx);

  if (state === "title") {
    text("STAR DODGER", W / 2, 170, 52, COLORS.ship);
    text("Arrow keys or WASD: move     Space: shoot", W / 2, 240, 17, COLORS.text, "center", false);
    text("P: pause     M: sound on/off", W / 2, 266, 17, COLORS.text, "center", false);
    text("Click this window, then press Enter", W / 2, 330, 20, COLORS.bullet);
    if (best) text("Best: " + best, W / 2, 370, 16, COLORS.dim);
    return;
  }
  drawHud();
  if (state === "play" && banner > 0) text("Level " + level, W / 2, 200, 40, COLORS.good);
  if (state === "paused") {
    ctx.globalAlpha = 0.55; ctx.fillStyle = "#000000"; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    text("PAUSED", W / 2, 230, 44, COLORS.text);
    text("Press P to continue", W / 2, 270, 18, COLORS.dim, "center", false);
  }
  if (state === "over") {
    text("GAME OVER", W / 2, 190, 52, COLORS.danger);
    text("Score " + score + "     Best " + best, W / 2, 240, 22, COLORS.text);
    text("Level " + level + "  -  " + kills + " enemies destroyed", W / 2, 272, 16, COLORS.dim, "center", false);
    if (overTime > 0.7) text("Press Enter to play again", W / 2, 330, 20, COLORS.bullet);
  }
}

function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0);
  last = t;
  update(dt);
  draw();
  endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
`);

add("data-game", "config.js", String.raw`
// Star Dodger - settings. Change a number here to change how the whole game feels.
// (This game is split over several tabs. "Tabs work together" lets them import each other.)
export const W = 640;
export const H = 480;

export const COLORS = {
  bg: "#070b1a", ship: "#4fd1c5", flame: "#f6ad55", bullet: "#faf089",
  text: "#e2e8f0", dim: "#718096", danger: "#fc8181", good: "#68d391",
};

export const PLAYER = {
  speed: 300,          // pixels per second
  radius: 13,
  cooldown: 0.2,       // seconds between shots
  rapidCooldown: 0.08, // ... while rapid fire is on
  lives: 3,
  maxLives: 5,
  invulnerable: 1.8,   // seconds of safety after a hit
  bulletSpeed: 560,
};

export const ENEMIES = {
  drifter: { hp: 1, speed: 80, radius: 13, score: 10, color: "#fc8181" },
  zigzag: { hp: 2, speed: 95, radius: 14, score: 25, color: "#f6ad55" },
  tank: { hp: 6, speed: 45, radius: 22, score: 80, color: "#b794f4" },
};

export const KILLS_PER_LEVEL = 10;

// What a level looks like: how fast enemies arrive, how fast they fall, which kinds can appear.
export function waveFor(level) {
  return {
    interval: Math.max(0.35, 1.1 - level * 0.08),
    speedBoost: 1 + level * 0.06,
    kinds: level < 2 ? ["drifter"] : level < 4 ? ["drifter", "zigzag"] : ["drifter", "zigzag", "tank"],
  };
}
`);

add("data-game", "input.js", String.raw`
// Keyboard: which keys are held (isDown) and which were pressed this frame (wasPressed).
const down = new Set();
const pressed = new Set();

window.addEventListener("keydown", (e) => {
  if (!down.has(e.code)) pressed.add(e.code);
  down.add(e.code);
});
window.addEventListener("keyup", (e) => down.delete(e.code));

export function isDown(...codes) { return codes.some((c) => down.has(c)); }
export function wasPressed(...codes) { return codes.some((c) => pressed.has(c)); }
export function endFrame() { pressed.clear(); }   // call once at the end of every frame
`);

add("data-game", "sound.js", String.raw`
// Sound effects: tiny beeps made with beep(frequency, milliseconds, volume, wave).
let muted = false;
const play = (f, ms, vol, wave) => { if (!muted) beep(f, ms, vol, wave); };

export const sfx = {
  shoot() { play(880, 40, 0.04, "square"); },
  hit() { play(180, 140, 0.12, "sawtooth"); },
  boom() { play(110, 120, 0.08, "sawtooth"); },
  pickup() { play(660, 70, 0.08, "triangle"); setTimeout(() => play(990, 90, 0.08, "triangle"), 70); },
  levelUp() { [523, 659, 784].forEach((f, i) => setTimeout(() => play(f, 110, 0.08, "square"), i * 110)); },
  gameOver() { [330, 262, 196].forEach((f, i) => setTimeout(() => play(f, 220, 0.1, "sawtooth"), i * 220)); },
};
export function toggleMute() { muted = !muted; return muted; }
export function isMuted() { return muted; }
`);

add("data-game", "effects.js", String.raw`
// Things that only look nice: moving stars, explosion sparks, floating score text, screen shake.
import { W, H, COLORS } from "./config.js";

const stars = [];
for (let i = 0; i < 70; i++) stars.push({ x: Math.random() * W, y: Math.random() * H, z: 0.3 + Math.random() * 0.9 });
const sparks = [];
const popups = [];
let shake = 0;

export function updateEffects(dt) {
  for (const s of stars) {
    s.y += 80 * s.z * dt;
    if (s.y > H) { s.y = 0; s.x = Math.random() * W; }
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.life -= dt;
    if (p.life <= 0) { sparks.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (let i = popups.length - 1; i >= 0; i--) {
    const p = popups[i];
    p.life -= dt; p.y -= 30 * dt;
    if (p.life <= 0) popups.splice(i, 1);
  }
  shake = Math.max(0, shake - dt * 30);
}

export function explode(x, y, color, n = 14) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 180, life = 0.4 + Math.random() * 0.4;
    sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, color });
  }
}
export function popup(x, y, text, color = COLORS.text) { popups.push({ x, y, text, color, life: 0.9 }); }
export function addShake(amount) { shake = Math.max(shake, amount); }

export function drawBackground(ctx) {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  for (const s of stars) {
    ctx.globalAlpha = 0.3 + s.z * 0.5;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(s.x, s.y, s.z * 2, s.z * 2);
  }
  ctx.globalAlpha = 1;
}
export function beginShake(ctx) {
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
}
export function endShake(ctx) { ctx.restore(); }

export function drawEffects(ctx) {
  for (const p of sparks) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, 3, 3);
  }
  ctx.globalAlpha = 1;
  ctx.font = "bold 14px sans-serif";
  ctx.textAlign = "center";
  for (const p of popups) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
}
`);

add("data-game", "player.js", String.raw`
// The player's ship and its bullets.
import { W, H, COLORS, PLAYER } from "./config.js";
import { isDown } from "./input.js";
import { sfx } from "./sound.js";

export class Player {
  constructor() { this.reset(); }
  reset() {
    this.x = W / 2; this.y = H - 70;
    this.lives = PLAYER.lives;
    this.cool = 0; this.rapid = 0;
    this.inv = PLAYER.invulnerable;   // a moment of safety at the start
  }
  update(dt, bullets) {
    let dx = 0, dy = 0;
    if (isDown("ArrowLeft", "KeyA")) dx -= 1;
    if (isDown("ArrowRight", "KeyD")) dx += 1;
    if (isDown("ArrowUp", "KeyW")) dy -= 1;
    if (isDown("ArrowDown", "KeyS")) dy += 1;
    if (dx && dy) { dx *= 0.7071; dy *= 0.7071; }   // same speed in every direction
    this.x = Math.min(W - PLAYER.radius, Math.max(PLAYER.radius, this.x + dx * PLAYER.speed * dt));
    this.y = Math.min(H - PLAYER.radius, Math.max(PLAYER.radius, this.y + dy * PLAYER.speed * dt));
    this.cool -= dt; this.rapid -= dt; this.inv -= dt;
    if (isDown("Space") && this.cool <= 0) {
      bullets.push({ x: this.x, y: this.y - 14, vy: -PLAYER.bulletSpeed });
      this.cool = this.rapid > 0 ? PLAYER.rapidCooldown : PLAYER.cooldown;
      sfx.shoot();
    }
  }
  // Returns true if the hit counted (not while the ship is blinking).
  hit() {
    if (this.inv > 0) return false;
    this.lives -= 1;
    this.inv = PLAYER.invulnerable;
    return true;
  }
  draw(ctx) {
    if (this.inv > 0 && Math.floor(this.inv * 10) % 2 === 0) return;   // blink
    const { x, y } = this;
    ctx.fillStyle = COLORS.flame;
    ctx.beginPath(); ctx.moveTo(x - 5, y + 10); ctx.lineTo(x, y + 18 + Math.random() * 8); ctx.lineTo(x + 5, y + 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = COLORS.ship;
    ctx.beginPath(); ctx.moveTo(x, y - 16); ctx.lineTo(x + 13, y + 12); ctx.lineTo(x, y + 6); ctx.lineTo(x - 13, y + 12); ctx.closePath(); ctx.fill();
  }
}

export function updateBullets(bullets, dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    bullets[i].y += bullets[i].vy * dt;
    if (bullets[i].y < -10) bullets.splice(i, 1);
  }
}
export function drawBullets(ctx, bullets) {
  ctx.fillStyle = COLORS.bullet;
  for (const b of bullets) ctx.fillRect(b.x - 2, b.y - 7, 4, 12);
}
`);

add("data-game", "enemies.js", String.raw`
// Enemies that fall from the top, and the power-ups some of them drop.
import { W, H, ENEMIES, waveFor } from "./config.js";

export const enemies = [];
export const pickups = [];
let timer = 1;

export function resetEnemies() { enemies.length = 0; pickups.length = 0; timer = 1; }

function spawn(wave) {
  const kind = wave.kinds[Math.floor(Math.random() * wave.kinds.length)];
  const def = ENEMIES[kind];
  const x = def.radius + Math.random() * (W - def.radius * 2);
  enemies.push({ kind, def, x, baseX: x, y: -def.radius, hp: def.hp, t: Math.random() * 6, flash: 0, boost: wave.speedBoost });
}

export function updateEnemies(dt, level) {
  const wave = waveFor(level);
  timer -= dt;
  if (timer <= 0) { spawn(wave); timer = wave.interval * (0.6 + Math.random() * 0.8); }
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    e.t += dt; e.flash -= dt;
    e.y += e.def.speed * e.boost * dt;
    if (e.kind === "zigzag") e.x = Math.min(W - 14, Math.max(14, e.baseX + Math.sin(e.t * 3) * 70));
    if (e.y > H + 30) enemies.splice(i, 1);   // got away (no penalty)
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    pickups[i].y += 70 * dt;
    if (pickups[i].y > H + 20) pickups.splice(i, 1);
  }
}

// Returns true when the enemy is destroyed.
export function damage(enemy, amount = 1) {
  enemy.hp -= amount;
  enemy.flash = 0.08;
  return enemy.hp <= 0;
}
export function maybeDrop(x, y) {
  if (Math.random() < 0.12) pickups.push({ x, y, type: Math.random() < 0.5 ? "rapid" : "life" });
}

export function drawEnemies(ctx) {
  for (const e of enemies) {
    const r = e.def.radius;
    ctx.fillStyle = e.flash > 0 ? "#ffffff" : e.def.color;
    ctx.beginPath();
    if (e.kind === "drifter") ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
    else if (e.kind === "zigzag") { ctx.moveTo(e.x, e.y - r); ctx.lineTo(e.x + r, e.y); ctx.lineTo(e.x, e.y + r); ctx.lineTo(e.x - r, e.y); ctx.closePath(); }
    else ctx.rect(e.x - r, e.y - r * 0.7, r * 2, r * 1.4);
    ctx.fill();
    ctx.fillStyle = "#1a202c";                      // eyes
    ctx.fillRect(e.x - r * 0.45, e.y - 3, 4, 4);
    ctx.fillRect(e.x + r * 0.45 - 4, e.y - 3, 4, 4);
    if (e.def.hp > 1 && e.hp < e.def.hp) {          // health bar for the tough ones
      ctx.fillStyle = "#2d3748"; ctx.fillRect(e.x - r, e.y - r - 8, r * 2, 4);
      ctx.fillStyle = "#68d391"; ctx.fillRect(e.x - r, e.y - r - 8, (r * 2) * (e.hp / e.def.hp), 4);
    }
  }
}
export function drawPickups(ctx) {
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  for (const p of pickups) {
    ctx.fillStyle = p.type === "life" ? "#68d391" : "#faf089";
    ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#1a202c";
    ctx.fillText(p.type === "life" ? "+" : "R", p.x, p.y + 5);
  }
}
`);
})();
