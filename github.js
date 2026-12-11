/* Cronoff Phase 9: GitHub (made by yehon106). Connect GitHub, push to a Gist or a repository, load a Gist.
   No framework, no build step. Loaded by index.html with <script src="/github.js" defer>.
   - The token lives only in this browser (IndexedDB database "cronoff-github"). It is never logged, never shown, never sent anywhere but api.github.com
     (and, only for "Sign in with GitHub", handed over once by /api/github, which keeps the client secret on the server).
   - Everything here needs the internet and says so. Nothing is queued for later.
   - Never a force-push: files are committed through the contents API with the sha GitHub gave us, and a conflict stops the push. */
(() => {
  "use strict";
  const H = window.CronoffHost;
  if (!H) return;
  const $ = (id) => document.getElementById(id);
  const API = "https://api.github.com";
  const DB = "cronoff-github", LINKS = "cronoff-gh-links", PROJ = "cronoff-project";
  const MAX_FILE = 400000;                       // characters: a bigger gist file is skipped when loading (a tab cannot hold it comfortably)
  const MAX_SHAS = 200;

  /* ---------- errors, in plain words ---------- */
  class GhError extends Error {
    constructor(kind, message, raw) { super(message); this.kind = kind; this.raw = raw || ""; }
  }
  const OFFLINE = "Needs internet. Nothing was sent, and nothing is saved for later: get online and try again.";
  const clock = (sec) => { try { return new Date(sec * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch { return "later"; } };
  const scrub = (s) => { s = String(s == null ? "" : s); if (auth && auth.token) s = s.split(auth.token).join("***"); return s.replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "***"); };
  function scopeMessage(need) {
    return need === "gist"
      ? "This token cannot write gists: it is missing the \u201Cgist\u201D permission. Make a new token with the gist scope, then connect again."
      : "This token cannot write to repositories: it is missing the \u201Crepo\u201D permission. Make a new token with the repo scope, then connect again.";
  }
  function errFrom(r, j, need) {
    const status = r.status, msg = j && j.message ? String(j.message) : "";
    const parts = [msg].concat(j && Array.isArray(j.errors) ? j.errors.map((x) => (x && (x.message || x.code)) || "") : []).filter(Boolean);
    const raw = scrub(parts.join(" ")).slice(0, 300);
    const left = r.headers.get("x-ratelimit-remaining"), reset = +r.headers.get("x-ratelimit-reset") || 0, retry = +r.headers.get("retry-after") || 0;
    if (status === 401) return new GhError("auth", "GitHub did not accept the token (it may be wrong, expired or deleted). Connect again with a new one.", raw);
    if ((status === 403 || status === 429) && (left === "0" || retry || /rate limit|abuse|secondary/i.test(msg))) {
      const when = retry ? clock(Date.now() / 1000 + retry) : reset ? clock(reset) : "";
      return new GhError("rate", "GitHub\u2019s rate limit is used up. " + (when ? "Try again at " + when + "." : "Wait a few minutes and try again.") + (auth ? "" : " Connecting GitHub gives a much higher limit."), raw);
    }
    if (status === 403 && r.headers.get("x-github-sso")) return new GhError("scope", "This organization wants the token authorized for single sign-on. On GitHub: Settings, Developer settings, Tokens, then Configure SSO.", raw);
    if ((status === 403 || status === 404) && need && auth && Array.isArray(auth.scopes) && !hasScope(need)) return new GhError("scope", scopeMessage(need), raw);
    if (status === 403) return new GhError("scope", "GitHub refused this. The token may lack the permission (gist for Gists, repo for repositories), or the repository does not allow it (protected branch, archived, or needs approval)." + (raw ? " GitHub says: " + raw : ""), raw);
    if (status === 404) return new GhError("notfound", "GitHub could not find that" + (auth ? ", or this token cannot see it." : ". If it is private, connect GitHub first."), raw);
    if (status === 409) return new GhError("conflict", "Conflict: the files changed on GitHub while pushing. Nothing was overwritten.", raw);
    if (status === 422) return new GhError("invalid", "GitHub did not accept this" + (raw ? ": " + raw : "."), raw);
    if (status >= 500) return new GhError("server", "GitHub has a problem right now (error " + status + "). Try again in a minute.", raw);
    return new GhError("other", "GitHub answered with error " + status + (raw ? ": " + raw : "."), raw);
  }
  const explain = (e) => (e instanceof GhError ? e.message : "Something went wrong. Try again.");

  /* ---------- the token (IndexedDB only) ---------- */
  let auth = null;                               // { token, login, via: "oauth" | "token", scopes: [..] | null }
  let memoryOnly = false;                        // this browser would not store it: it lives until the page closes
  const idb = () => new Promise((ok, no) => {
    let r; try { r = indexedDB.open(DB, 1); } catch (e) { no(e); return; }
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error("blocked"));
  });
  async function kv(mode, fn) {
    const db = await idb();
    return new Promise((ok, no) => {
      const t = db.transaction("kv", mode), rq = fn(t.objectStore("kv"));
      t.oncomplete = () => { db.close(); ok(rq && rq.result); };
      t.onerror = t.onabort = () => { db.close(); no(t.error); };
    });
  }
  const hasScope = (need) => !auth || auth.scopes === null || (need === "gist" ? auth.scopes.includes("gist") : auth.scopes.includes("repo") || auth.scopes.includes("public_repo"));
  async function loadAuth() {
    try { const a = await kv("readonly", (s) => s.get("auth")); if (a && typeof a.token === "string" && typeof a.login === "string") auth = { token: a.token, login: a.login, via: a.via === "oauth" ? "oauth" : "token", scopes: Array.isArray(a.scopes) ? a.scopes : null }; } catch {}
    paintSettings();
  }
  async function keep(a) {
    auth = a; memoryOnly = false;
    try { await kv("readwrite", (s) => s.put({ token: a.token, login: a.login, via: a.via, scopes: a.scopes, at: Date.now() }, "auth")); } catch { memoryOnly = true; }
    paintSettings();
  }
  async function disconnect() {
    const old = auth;
    auth = null; memoryOnly = false;
    try { await kv("readwrite", (s) => s.delete("auth")); } catch {}
    paintSettings();
    if (old && old.via === "oauth") { try { fetch("/api/github", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "x-cronoff": "1" }, body: JSON.stringify({ action: "revoke", token: old.token }) }).catch(() => {}); } catch {} }
    return old;
  }

  /* ---------- one place that talks to GitHub ---------- */
  // opts: { token, anon, need }  need = "gist" | "repo": what a 403/404 should be blamed on when the token lacks it
  async function gh(method, path, body, opts) {
    opts = opts || {};
    if (navigator.onLine === false) throw new GhError("offline", OFFLINE);
    const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    const tok = opts.anon ? "" : opts.token || (auth && auth.token) || "";
    if (tok) headers.Authorization = "Bearer " + tok;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let r;
    try {
      r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", credentials: "omit", signal: window.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined });
    } catch { throw new GhError("network", OFFLINE); }
    let j = null;
    try { const t = await r.text(); j = t ? JSON.parse(t) : null; } catch {}
    if (!r.ok) throw errFrom(r, j, opts.need);
    return { status: r.status, json: j, headers: r.headers };
  }

  /* ---------- small helpers ---------- */
  const rand = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  function allLinks() { try { const v = JSON.parse(localStorage.getItem(LINKS) || "null"); return v && typeof v === "object" ? v : {}; } catch { return {}; } }
  function projectId() {
    let p = ""; try { p = localStorage.getItem(PROJ) || ""; } catch {}
    if (!/^[a-z0-9]{6,32}$/.test(p)) { p = rand(); try { localStorage.setItem(PROJ, p); } catch {} }
    return p;
  }
  const link = () => allLinks()[projectId()] || {};
  function setLink(patch) {
    const all = allLinks(), p = projectId(), cur = all[p] || {};
    const next = Object.assign({}, cur, patch);
    if (next.shas) { const k = Object.keys(next.shas); if (k.length > MAX_SHAS) k.slice(0, k.length - MAX_SHAS).forEach((x) => delete next.shas[x]); }
    all[p] = next;
    try { localStorage.setItem(LINKS, JSON.stringify(all)); } catch {}
  }
  function unlinkGist() { const all = allLinks(), p = projectId(); if (all[p]) { delete all[p].gist; try { localStorage.setItem(LINKS, JSON.stringify(all)); } catch {} } }
  function b64(text) {
    const bytes = new TextEncoder().encode(text); let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  async function blobSha(text) {                  // the id git gives this content: lets us skip files GitHub already has
    try {
      if (!(window.crypto && crypto.subtle)) return "";
      const body = new TextEncoder().encode(text), head = new TextEncoder().encode("blob " + body.length + "\0"), all = new Uint8Array(head.length + body.length);
      all.set(head); all.set(body, head.length);
      return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", all))).map((x) => x.toString(16).padStart(2, "0")).join("");
    } catch { return ""; }
  }
  const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
  const httpsUrl = (u, host) => { try { const x = new URL(u); return x.protocol === "https:" && x.hostname === host ? x.href : ""; } catch { return ""; } };
  function parseGistId(text) {
    const s = String(text || "").trim();
    if (!s) return null;
    if (/^[0-9a-f]{20,32}$/i.test(s)) return s.toLowerCase();
    let u; try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : "https://" + s); } catch { return null; }
    if (!/^(gist\.github\.com|gist\.githubusercontent\.com|api\.github\.com|github\.com)$/i.test(u.hostname)) return null;
    const seg = u.pathname.split("/").filter(Boolean);
    for (const x of seg) if (/^[0-9a-f]{20,32}$/i.test(x)) return x.toLowerCase();
    const i = seg.indexOf("gists");
    if (i >= 0 && /^\d{1,12}$/.test(seg[i + 1] || "")) return seg[i + 1];
    return null;
  }
  const okBranch = (b) => !!b && b.length <= 100 && /^[A-Za-z0-9._\/-]+$/.test(b) && !b.includes("..") && !b.includes("//") && !/^[-\/]|[\/.]$/.test(b) && !b.split("/").some((p) => p.startsWith(".") || p.endsWith(".lock"));
  function cleanDir(s) {                          // "" or "src/lib"; null = not allowed
    s = String(s || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");
    if (!s) return "";
    return s.length <= 200 && s.split("/").every(okSeg) ? s : null;
  }
  function okSeg(x) { return !!x && x !== "." && x !== ".." && x.toLowerCase() !== ".git" && !/[\x00-\x1f]/.test(x) && x.length <= 120; }

  /* ---------- the dialog (built the first time it is needed) ---------- */
  const S = { view: "", scope: "one", gistMode: "update", pub: false, repoScope: "one", busy: false, pending: "", repos: null, info: {}, seq: 0 };
  let dlg = null;
  const STYLE = [
    "#ghDlg{max-width:min(94vw,440px);max-height:92vh;max-height:92dvh;overflow:auto}",
    "#ghDlg label.ghLbl{display:block;margin-top:10px;font-size:12.5px;color:var(--muted)}",
    "#ghDlg .ghHint{font-size:12px;color:var(--muted);margin:4px 0}",
    "#ghDlg #ghRBranchHint{min-height:2.8em}",
    "#ghDlg .ghWarn{margin:8px 0;padding:6px 10px;font-size:12.5px;line-height:1.4;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-left:3px solid var(--err)}",
    "#ghDlg .ghChk{display:flex;gap:8px;align-items:flex-start;margin-top:8px;font-size:13px;color:var(--ink);cursor:pointer}",
    "#ghDlg .ghChk input{margin-top:3px;flex:0 0 auto}",
    "#ghDlg .ghBox{margin-top:10px;padding:8px 10px;font-size:13px;line-height:1.4;border:1px solid var(--line);border-left:3px solid var(--accent);background:var(--bg);color:var(--ink);word-break:break-word}",
    "#ghDlg .ghBox.err{border-left-color:var(--err)}",
    "#ghDlg .ghBox b{margin-right:4px}",
    "#ghDlg .ghBox a{color:var(--accent)}",
    "#ghDlg .ghBox[hidden]{display:none}",
    "#ghDlg .ghProg{margin-top:8px;font-size:12.5px;color:var(--muted)}",
    "#ghDlg a{color:var(--accent)}",
    "#ghDlg .ghLinked{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:13px;margin-top:8px}",
    "html[data-contrast=\"high\"] #ghDlg .ghBox{border-width:2px}",
  ].join("\n");
  const HTML = [
    '<h2 id="ghTitle">GitHub</h2>',
    '<div class="ghView" data-view="connect">',
    '  <p id="ghConnState"></p>',
    '  <div id="ghOauthBox"><div class="row"><button id="ghOauthBtn" type="button" class="primary">Sign in with GitHub</button></div><p id="ghOauthHint" class="ghHint"></p></div>',
    '  <div id="ghTokBox">',
    '    <label class="ghLbl" for="ghTok">Or paste a personal access token (scopes: gist, repo)</label>',
    '    <input id="ghTok" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ghp_... or github_pat_..." data-lpignore="true" data-1p-ignore="true">',
    '    <p class="ghWarn" role="note"><b>Warning:</b> the token is saved as plain text in this browser only (IndexedDB), and anyone who can use this browser profile can read it. Do not use this on a shared computer. Give it only the gist and repo scopes and a short expiry. Disconnect deletes it from this browser; also delete it on GitHub when you are done.</p>',
    '    <p class="ghHint"><a href="https://github.com/settings/tokens/new?scopes=gist,repo&amp;description=Cronoff" target="_blank" rel="noopener noreferrer">Create a token on GitHub</a> (opens in a new tab)</p>',
    '    <div class="row"><button id="ghTokBtn" type="button">Connect with token</button></div>',
    '  </div>',
    '  <div id="ghConnected" hidden><div class="row"><button id="ghDisc" type="button">Disconnect</button></div></div>',
    '</div>',
    '<div class="ghView" data-view="gist">',
    '  <div id="ghGScopeRow"><label class="ghLbl" id="ghGScopeLbl">What to push</label><div class="row seg" role="group" aria-labelledby="ghGScopeLbl"><button id="ghGOne" type="button" aria-pressed="true">This tab</button><button id="ghGAll" type="button" aria-pressed="false">All tabs</button></div></div>',
    '  <div id="ghGLinked" hidden><div class="ghLinked"><span id="ghGLinkedTxt"></span><button id="ghGUnlink" type="button">Unlink</button></div>',
    '    <label class="ghLbl" id="ghGModeLbl">Where</label><div class="row seg" role="group" aria-labelledby="ghGModeLbl"><button id="ghGUpd" type="button" aria-pressed="true">Update linked gist</button><button id="ghGNew" type="button" aria-pressed="false">New gist</button></div></div>',
    '  <div id="ghGVisRow"><label class="ghLbl" id="ghGVisLbl">Who can see the new gist</label><div class="row seg" role="group" aria-labelledby="ghGVisLbl"><button id="ghGSecret" type="button" aria-pressed="true">Secret</button><button id="ghGPublic" type="button" aria-pressed="false">Public</button></div>',
    '  <p class="ghHint" id="ghGVisHint"></p></div>',
    '  <label class="ghLbl" for="ghGDesc">Description (optional)</label><input id="ghGDesc" type="text" maxlength="256" autocomplete="off" spellcheck="false">',
    '  <p class="ghHint" id="ghGHint"></p>',
    '  <div class="row"><button id="ghGGo" type="button" class="primary">Push to Gist</button></div>',
    '</div>',
    '<div class="ghView" data-view="repo">',
    '  <label class="ghLbl" for="ghRRepo">Repository (owner/name)</label><input id="ghRRepo" type="text" list="ghRepoList" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="yourname/your-repo"><datalist id="ghRepoList"></datalist>',
    '  <label class="ghLbl" for="ghRBranch">Branch</label><input id="ghRBranch" type="text" list="ghBranchList" autocomplete="off" autocapitalize="off" spellcheck="false"><datalist id="ghBranchList"></datalist>',
    '  <p class="ghHint" id="ghRBranchHint"></p>',
    '  <label class="ghLbl" for="ghRDir">Folder in the repository (optional)</label><input id="ghRDir" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="for example src/examples">',
    '  <div id="ghRScopeRow"><label class="ghLbl" id="ghRScopeLbl">What to push</label><div class="row seg" role="group" aria-labelledby="ghRScopeLbl"><button id="ghROne" type="button" aria-pressed="true">This tab</button><button id="ghRAll" type="button" aria-pressed="false">All tabs</button></div></div>',
    '  <label class="ghLbl" for="ghRMsg">Commit message</label><input id="ghRMsg" type="text" maxlength="300" autocomplete="off" spellcheck="true">',
    '  <label class="ghChk" id="ghRPrRow"><input id="ghRPr" type="checkbox" disabled><span>Create a pull request into the default branch (needs a branch other than the default)</span></label>',
    '  <label class="ghChk" id="ghRRepRow" hidden><input id="ghRRep" type="checkbox"><span id="ghRRepTxt">Replace the files that changed on GitHub</span></label>',
    '  <p class="ghHint">Each file becomes its own commit (GitHub\u2019s file API). Nothing is ever force-pushed.</p>',
    '  <div class="row"><button id="ghRGo" type="button" class="primary">Push to repository</button></div>',
    '</div>',
    '<div class="ghView" data-view="load">',
    '  <label class="ghLbl" for="ghLUrl">Gist URL or ID</label><input id="ghLUrl" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://gist.github.com/name/0123abcd...">',
    '  <p class="ghHint">Works without connecting. Secret gists open if you have the link. The files open as new tabs.</p>',
    '  <div class="row"><button id="ghLGo" type="button" class="primary">Open as tabs</button></div>',
    '</div>',
    '<div id="ghProg" class="ghProg" role="status" aria-live="polite"></div>',
    '<div id="ghErr" class="ghBox err" role="alert" hidden></div>',
    '<div id="ghOk" class="ghBox" role="status" hidden></div>',
    '<div class="row"><button id="ghClose" type="button">Close</button></div>',
  ].join("\n");
  const TITLES = { connect: "Connect GitHub", gist: "Push to Gist", repo: "Push to repository", load: "Load from Gist" };

  function build() {
    if (dlg) return;
    const st = document.createElement("style"); st.id = "ghStyle"; st.textContent = STYLE; document.head.appendChild(st);
    dlg = document.createElement("dialog");
    dlg.id = "ghDlg"; dlg.setAttribute("aria-labelledby", "ghTitle");
    dlg.innerHTML = HTML;                          // fixed text only: nothing from GitHub or the person goes in through innerHTML
    document.body.appendChild(dlg);
    dlg.addEventListener("cancel", (e) => { if (S.busy) e.preventDefault(); });
    dlg.addEventListener("click", (e) => { if (S.busy) return; const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); });
    $("ghClose").addEventListener("click", () => { if (!S.busy) dlg.close(); });
    wire();
  }
  const press = (id, on) => $(id).setAttribute("aria-pressed", on ? "true" : "false");
  function clearMsg() { $("ghErr").hidden = true; $("ghOk").hidden = true; $("ghErr").textContent = ""; $("ghOk").textContent = ""; $("ghProg").textContent = ""; }
  function showErr(text) { const b = $("ghErr"); b.textContent = ""; const l = document.createElement("b"); l.textContent = "Err
