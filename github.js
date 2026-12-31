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
  const MAX_ANSWER = 25000000;                   // bytes: the biggest API answer that is read
  const MAX_SHAS = 200;

  /* ---------- errors, in plain words ---------- */
  class GhError extends Error {
    constructor(kind, message, raw) { super(message); this.kind = kind; this.raw = raw || ""; }
  }
  const offline = () => window.t("gh.offline", "Needs internet. Nothing was sent, and nothing is saved for later: get online and try again.");
  const clock = (sec) => { try { return new Date(sec * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
  const scrub = (s) => { s = String(s == null ? "" : s); if (auth && auth.token) s = s.split(auth.token).join("***"); return s.replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "***"); };
  function scopeMessage(need) {
    return need === "gist"
      ? window.t("gh.e_scope_gist", "This token cannot write gists: it is missing the \u201Cgist\u201D permission. Make a new token with the gist scope, then connect again.")
      : window.t("gh.e_scope_repo", "This token cannot write to repositories: it is missing the \u201Crepo\u201D permission. Make a new token with the public_repo scope (or repo for private repositories), then connect again.");
  }
  function errFrom(r, j, need) {
    const status = r.status, msg = j && j.message ? String(j.message) : "";
    const parts = [msg].concat(j && Array.isArray(j.errors) ? j.errors.map((x) => (x && (x.message || x.code)) || "") : []).filter(Boolean);
    const raw = scrub(parts.join(" ")).slice(0, 300);
    const left = r.headers.get("x-ratelimit-remaining"), reset = +r.headers.get("x-ratelimit-reset") || 0, retry = +r.headers.get("retry-after") || 0;
    if (status === 401) return new GhError("auth", window.t("gh.e_auth", "GitHub did not accept the token (it may be wrong, expired or deleted). Connect again with a new one."), raw);
    if ((status === 403 || status === 429) && (left === "0" || retry || /rate limit|abuse|secondary/i.test(msg))) {
      const when = retry ? clock(Date.now() / 1000 + retry) : reset ? clock(reset) : "";
      const first = when ? window.t("gh.e_rate_at", "GitHub\u2019s rate limit is used up. Try again at {time}.", { time: when }) : window.t("gh.e_rate_wait", "GitHub\u2019s rate limit is used up. Wait a few minutes and try again.");
      return new GhError("rate", first + (auth ? "" : " " + window.t("gh.e_rate_connect", "Connecting GitHub gives a much higher limit.")), raw);
    }
    if (status === 403 && r.headers.get("x-github-sso")) return new GhError("scope", window.t("gh.e_sso", "This organization wants the token authorized for single sign-on. On GitHub: Settings, Developer settings, Tokens, then Configure SSO."), raw);
    if ((status === 403 || status === 404) && need && auth && Array.isArray(auth.scopes) && !hasScope(need)) return new GhError("scope", scopeMessage(need), raw);
    if (status === 403) return new GhError("scope", window.t("gh.e_refused", "GitHub refused this. The token may lack the permission (gist for Gists, repo for repositories), or the repository does not allow it (protected branch, archived, or needs approval).") + (raw ? " " + window.t("gh.e_says", "GitHub says: {text}", { text: raw }) : ""), raw);
    if (status === 404) {
      const first = auth ? window.t("gh.e_notfound_auth", "GitHub could not find that, or this token cannot see it.") : window.t("gh.e_notfound_anon", "GitHub could not find that. If it is private, connect GitHub first.");
      const more = need === "repo" && publicOnly() ? " " + window.t("gh.e_public_only", "This connection covers public repositories only. For a private one: \u201C{disconnect}\u201D, tick \u201C{priv}\u201D, then sign in again.", { disconnect: window.t("ui.disconnect", "Disconnect"), priv: window.t("gh.priv", "Also allow private repositories") }) : "";
      return new GhError("notfound", first + more, raw);
    }
    if (status === 409) return new GhError("conflict", window.t("gh.e_conflict", "Conflict: the files changed on GitHub while pushing. Nothing was overwritten."), raw);
    if (status === 422) return new GhError("invalid", raw ? window.t("gh.e_invalid_d", "GitHub did not accept this: {text}", { text: raw }) : window.t("gh.e_invalid", "GitHub did not accept this."), raw);
    if (status >= 500) return new GhError("server", window.t("gh.e_server", "GitHub has a problem right now (error {status}). Try again in a minute.", { status }), raw);
    return new GhError("other", raw ? window.t("gh.e_other_d", "GitHub answered with error {status}: {text}", { status, text: raw }) : window.t("gh.e_other", "GitHub answered with error {status}.", { status }), raw);
  }
  const explain = (e) => (e instanceof GhError ? e.message : window.t("gh.e_unknown", "Something went wrong. Try again."));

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
  const publicOnly = () => !!auth && Array.isArray(auth.scopes) && auth.scopes.includes("public_repo") && !auth.scopes.includes("repo");
  const broad = () => !!auth && Array.isArray(auth.scopes) && auth.scopes.includes("repo");
  async function loadAuth() {
    try { const a = await kv("readonly", (s) => s.get("auth")); if (a && typeof a.token === "string" && typeof a.login === "string") auth = { token: a.token, login: a.login, via: a.via === "oauth" ? "oauth" : "token", scopes: Array.isArray(a.scopes) ? a.scopes : null }; } catch {}
    paintSettings();
  }
  async function keep(a) {
    auth = a; memoryOnly = false;
    try { await kv("readwrite", (s) => s.put({ token: a.token, login: a.login, via: a.via, scopes: a.scopes, at: Date.now() }, "auth")); } catch { memoryOnly = true; }
    paintSettings();
  }
  async function revoke(token) {                  // true = GitHub confirmed that the key no longer works
    try {
      const r = await fetch("/api/github", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "x-cronoff": "1" }, body: JSON.stringify({ action: "revoke", token }), signal: timeLimit() });
      const j = await r.json();
      return !!(r.ok && j && j.revoked);
    } catch { return false; }
  }
  const goneText = (d) => !d.old || d.old.via !== "oauth" ? window.t("gh.gone_manual", "Disconnected. The token is deleted from this browser. If you made it by hand, also delete it on GitHub (Settings, Developer settings, Tokens).")
    : d.revoked ? window.t("gh.gone_revoked", "Disconnected. The token is deleted from this browser and GitHub cancelled it.")
    : window.t("gh.gone_unconfirmed", "Disconnected. The token is deleted from this browser, but GitHub did not confirm that it was cancelled. Revoke Cronoff on GitHub (Settings, Applications).");
  async function disconnect() {
    const old = auth;
    auth = null; memoryOnly = false;
    try { await kv("readwrite", (s) => s.delete("auth")); } catch {}
    paintSettings();
    const revoked = !!old && old.via === "oauth" && await revoke(old.token);
    return { old, revoked };
  }

  /* ---------- reading answers: a time limit and a size limit ---------- */
  const timeLimit = () => window.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined;
  async function readText(r, max) {               // stops the download as soon as it passes max bytes
    const tooBig = () => new GhError("invalid", window.t("gh.e_toobig", "The answer from GitHub is too big to open."));
    if (!r.body || !r.body.getReader) { const t = await r.text(); if (t.length > max) throw tooBig(); return t; }
    const rd = r.body.getReader(), dec = new TextDecoder();
    let n = 0, out = "";
    for (;;) {
      const { done, value } = await rd.read();
      if (done) return out + dec.decode();
      n += value.byteLength;
      if (n > max) { rd.cancel().catch(() => {}); throw tooBig(); }
      out += dec.decode(value, { stream: true });
    }
  }

  /* ---------- one place that talks to GitHub ---------- */
  // opts: { token, anon, need }  need = "gist" | "repo": what a 403/404 should be blamed on when the token lacks it
  async function gh(method, path, body, opts) {
    opts = opts || {};
    if (navigator.onLine === false) throw new GhError("offline", offline());
    const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    const tok = opts.anon ? "" : opts.token || (auth && auth.token) || "";
    if (tok) headers.Authorization = "Bearer " + tok;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let r;
    try {
      r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", credentials: "omit", signal: timeLimit() });
    } catch { throw new GhError("network", offline()); }
    let j = null;
    try { const t = await readText(r, MAX_ANSWER); j = t ? JSON.parse(t) : null; }
    catch (e) { if (r.ok && method === "GET") throw e instanceof GhError ? e : new GhError("network", offline()); }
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
  const S = { view: "", scope: "one", gistMode: "update", pub: false, repoScope: "one", busy: false, pending: "", repos: null, info: {}, diverged: [], seq: 0 };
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
    '  <div id="ghOauthBox"><label class="ghChk"><input id="ghPriv" type="checkbox"><span data-i18n="gh.priv">Also allow private repositories</span></label><p class="ghHint" data-i18n="gh.priv_hint">Without the box, Cronoff can write your gists and public repositories only.</p><p class="ghWarn" id="ghPrivWarn" role="note" hidden><b data-i18n="gh.warn">Warning:</b> <span data-i18n="gh.priv_warn">GitHub has no narrower option for this sign-in. It gives read and write access to ALL your private repositories, and the key is kept in this browser. To allow just one repository, paste a fine-grained token below instead.</span></p><div class="row"><button id="ghOauthBtn" type="button" class="primary" data-i18n="gh.signin">Sign in with GitHub</button></div><p id="ghOauthHint" class="ghHint"></p></div>',
    '  <div id="ghTokBox">',
    '    <label class="ghLbl" for="ghTok" data-i18n="gh.paste">Or paste a personal access token (scopes: gist, public_repo)</label>',
    '    <input id="ghTok" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ghp_... or github_pat_..." data-lpignore="true" data-1p-ignore="true">',
    '    <p class="ghWarn" role="note"><b data-i18n="gh.warn">Warning:</b> <span data-i18n="gh.tok_warn">the token is saved as plain text in this browser only (IndexedDB), and anyone who can use this browser profile can read it. Do not use this on a shared computer. Give it only the gist and public_repo scopes and a short expiry. The repo scope opens ALL your private repositories: for a private one, use a fine-grained token limited to that repository (Contents and Pull requests: read and write; Gists: read and write). Disconnect deletes it from this browser; also delete it on GitHub when you are done.</span></p>',
    '    <p class="ghHint"><a href="https://github.com/settings/tokens/new?scopes=gist,public_repo&amp;description=Cronoff" target="_blank" rel="noopener noreferrer" data-i18n="gh.newtok">Create a token on GitHub</a> \u00b7 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer" data-i18n="gh.finetok">Fine-grained token</a> <span data-i18n="gh.newtab">(opens in a new tab)</span></p>',
    '    <div class="row"><button id="ghTokBtn" type="button" data-i18n="gh.tokbtn">Connect with token</button></div>',
    '  </div>',
    '  <div id="ghConnected" hidden><p class="ghWarn" id="ghBroad" role="note" hidden><b data-i18n="gh.warn">Warning:</b> <span data-i18n="gh.broad_warn">this connection can read and change ALL your private repositories. If you do not need that, Disconnect and connect again without it.</span></p><div class="row"><button id="ghDisc" type="button" data-i18n="ui.disconnect">Disconnect</button></div></div>',
    '</div>',
    '<div class="ghView" data-view="gist">',
    '  <div id="ghGScopeRow"><label class="ghLbl" id="ghGScopeLbl" data-i18n="gh.what">What to push</label><div class="row seg" role="group" aria-labelledby="ghGScopeLbl"><button id="ghGOne" type="button" aria-pressed="true" data-i18n="gh.one">This tab</button><button id="ghGAll" type="button" aria-pressed="false" data-i18n="gh.all">All tabs</button></div></div>',
    '  <div id="ghGLinked" hidden><div class="ghLinked"><span id="ghGLinkedTxt"></span><button id="ghGUnlink" type="button" data-i18n="gh.unlink">Unlink</button></div>',
    '    <label class="ghLbl" id="ghGModeLbl" data-i18n="gh.where">Where</label><div class="row seg" role="group" aria-labelledby="ghGModeLbl"><button id="ghGUpd" type="button" aria-pressed="true" data-i18n="gh.upd">Update linked gist</button><button id="ghGNew" type="button" aria-pressed="false" data-i18n="gh.newg">New gist</button></div></div>',
    '  <div id="ghGVisRow"><label class="ghLbl" id="ghGVisLbl" data-i18n="gh.who">Who can see the new gist</label><div class="row seg" role="group" aria-labelledby="ghGVisLbl"><button id="ghGSecret" type="button" aria-pressed="true" data-i18n="gh.secret">Secret</button><button id="ghGPublic" type="button" aria-pressed="false" data-i18n="gh.public">Public</button></div>',
    '  <p class="ghHint" id="ghGVisHint"></p></div>',
    '  <label class="ghLbl" for="ghGDesc" data-i18n="gh.desc">Description (optional)</label><input id="ghGDesc" type="text" maxlength="256" autocomplete="off" spellcheck="false">',
    '  <p class="ghHint" id="ghGHint"></p>',
    '  <div class="row"><button id="ghGGo" type="button" class="primary">Push to Gist</button></div>',
    '</div>',
    '<div class="ghView" data-view="repo">',
    '  <label class="ghLbl" for="ghRRepo" data-i18n="gh.r_repo">Repository (owner/name)</label><input id="ghRRepo" type="text" list="ghRepoList" autocomplete="off" autocapitalize="off" spellcheck="false"><datalist id="ghRepoList"></datalist>',
    '  <label class="ghLbl" for="ghRBranch" data-i18n="gh.r_branch">Branch</label><input id="ghRBranch" type="text" list="ghBranchList" autocomplete="off" autocapitalize="off" spellcheck="false"><datalist id="ghBranchList"></datalist>',
    '  <p class="ghHint" id="ghRBranchHint"></p>',
    '  <label class="ghLbl" for="ghRDir" data-i18n="gh.r_dir">Folder in the repository (optional)</label><input id="ghRDir" type="text" autocomplete="off" autocapitalize="off" spellcheck="false">',
    '  <div id="ghRScopeRow"><label class="ghLbl" id="ghRScopeLbl" data-i18n="gh.what">What to push</label><div class="row seg" role="group" aria-labelledby="ghRScopeLbl"><button id="ghROne" type="button" aria-pressed="true" data-i18n="gh.one">This tab</button><button id="ghRAll" type="button" aria-pressed="false" data-i18n="gh.all">All tabs</button></div></div>',
    '  <label class="ghLbl" for="ghRMsg" data-i18n="gh.r_msg">Commit message</label><input id="ghRMsg" type="text" maxlength="300" autocomplete="off" spellcheck="true">',
    '  <label class="ghChk" id="ghRPrRow"><input id="ghRPr" type="checkbox" disabled><span data-i18n="gh.r_pr">Create a pull request into the default branch (needs a branch other than the default)</span></label>',
    '  <label class="ghChk" id="ghRRepRow" hidden><input id="ghRRep" type="checkbox"><span id="ghRRepTxt">Replace the files that changed on GitHub</span></label>',
    '  <p class="ghHint" data-i18n="gh.r_files_hint">Each file becomes its own commit (GitHub’s file API). Nothing is ever force-pushed.</p>',
    '  <div class="row"><button id="ghRGo" type="button" class="primary" data-i18n="gh.t_repo">Push to repository</button></div>',
    '</div>',
    '<div class="ghView" data-view="load">',
    '  <label class="ghLbl" for="ghLUrl" data-i18n="gh.url">Gist URL or ID</label><input id="ghLUrl" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://gist.github.com/name/0123abcd...">',
    '  <p class="ghHint" data-i18n="gh.lhint">Works without connecting. Secret gists open if you have the link. The files open as new tabs.</p>',
    '  <div class="row"><button id="ghLGo" type="button" class="primary" data-i18n="gh.lgo">Open as tabs</button></div>',
    '</div>',
    '<div id="ghProg" class="ghProg" role="status" aria-live="polite"></div>',
    '<div id="ghErr" class="ghBox err" role="alert" hidden></div>',
    '<div id="ghOk" class="ghBox" role="status" hidden></div>',
    '<div class="row"><button id="ghClose" type="button" data-i18n="ui.close">Close</button></div>',
  ].join("\n");
  const TITLES = {
    gist: () => window.t("ui.push_to_gist", "Push to Gist"),
    repo: () => window.t("gh.t_repo", "Push to repository"),
    load: () => window.t("gh.t_load", "Load from Gist"),
  };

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
  function showErr(text) { const b = $("ghErr"); b.textContent = ""; const l = document.createElement("b"); l.textContent = window.t("gh.l_error", "Error:"); b.append(l, document.createTextNode(" " + scrub(text))); b.hidden = false; }
  function showOk(parts) {                         // parts: strings and { href, text }
    const b = $("ghOk"); b.textContent = ""; const l = document.createElement("b"); l.textContent = window.t("gh.l_done", "Done:"); b.appendChild(l);
    for (const p of parts) {
      if (typeof p === "string") b.appendChild(document.createTextNode(" " + p));
      else { b.appendChild(document.createTextNode(" ")); const a = document.createElement("a"); a.href = p.href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = p.text; b.appendChild(a); }
    }
    b.hidden = false;
  }
  function showNote(text) { const b = $("ghOk"); b.textContent = ""; const l = document.createElement("b"); l.textContent = window.t("gh.l_note", "Note:"); b.append(l, document.createTextNode(" " + text)); b.hidden = false; }
  const prog = (t) => { $("ghProg").textContent = t; };
  function setBusy(on) {
    S.busy = on;
    dlg.setAttribute("aria-busy", on ? "true" : "false");
    for (const b of dlg.querySelectorAll("button, input")) b.disabled = on;
    if (!on) { paintConnect(); paintGist(); paintRepoHints(); }
  }
  async function guarded(fn) {                     // run one action: one at a time, errors in plain words
    if (S.busy) return;
    clearMsg(); setBusy(true);
    try { await fn(); }
    catch (e) { showErr(explain(e)); if (!(e instanceof GhError)) { try { console.error("Cronoff GitHub:", e && e.name); } catch {} } }
    finally { setBusy(false); prog(""); }
  }

  function open(view) {
    build();
    clearMsg();
    S.pending = "";
    if ((view === "gist" || view === "repo") && !auth) { S.pending = view; view = "connect"; }
    S.view = view;
    for (const v of dlg.querySelectorAll(".ghView")) v.hidden = v.dataset.view !== view;
    $("ghTitle").textContent = view === "connect" ? window.t("ui.connect_github", "Connect GitHub") : TITLES[view] ? TITLES[view]() : "GitHub";
    if (view === "connect") { paintConnect(); if (S.pending) showNote(window.t("gh.first", "Connect GitHub first. The push opens right after.")); checkOauth(); }
    if (view === "gist") openGist();
    if (view === "repo") openRepo();
    if (view === "load") { $("ghLUrl").value = ""; }
    if (!dlg.open) dlg.showModal();
    const first = { connect: auth ? "ghDisc" : "ghTok", gist: "ghGGo", repo: "ghRRepo", load: "ghLUrl" }[view];
    const el = $(first); if (el && !el.disabled) el.focus(); else $("ghClose").focus();
  }

  /* ---------- Connect ---------- */
  let oauthReady = null;                           // null = not asked yet, true / false = the server said, "offline" = could not ask
  async function checkOauth() {
    const hint = $("ghOauthHint"), btn = $("ghOauthBtn");
    if (!/^https?:$/.test(location.protocol)) { oauthReady = false; hint.textContent = window.t("gh.hint_app", "Sign in with GitHub works on the website (cronoff.vercel.app). In this app, paste a token below."); btn.disabled = true; return; }
    if (navigator.onLine === false) { oauthReady = "offline"; hint.textContent = offline(); btn.disabled = true; return; }
    hint.textContent = window.t("gh.checking", "Checking..."); btn.disabled = true;
    try {
      const r = await fetch("/api/github", { cache: "no-store", credentials: "same-origin" });
      const j = await r.json();
      oauthReady = !!(r.ok && j && j.ready);
    } catch { oauthReady = "offline"; }
    if (S.view !== "connect" || !dlg.open) return;
    btn.disabled = oauthReady !== true || !!auth;
    hint.textContent = oauthReady === true ? window.t("gh.hint_oauth", "Opens GitHub, then brings you back here. The secret stays on the server.") : oauthReady === "offline" ? offline() : window.t("gh.hint_unset", "Sign in with GitHub is not set up on this site (the site owner has to add the GitHub app first). Paste a token below instead.");
  }
  const connectedAs = (name) => window.t("gh.conn_as", "Connected as {name}.", { name });
  function connState() {
    const first = auth.scopes ? window.t("gh.conn_scopes", "Connected as {name} (scopes: {scopes}).", { name: auth.login, scopes: auth.scopes.join(", ") || window.t("gh.none", "none") }) : connectedAs(auth.login);
    return first + (memoryOnly ? " " + window.t("gh.no_save", "This browser would not save the token, so it is forgotten when you close the page.") : "");
  }
  function paintConnect() {
    if (!dlg) return;
    const on = !!auth;
    $("ghConnState").textContent = on ? connState() : window.t("gh.not_conn", "Not connected. Connecting lets Cronoff push your code to your GitHub.");
    $("ghOauthBox").hidden = on; $("ghTokBox").hidden = on; $("ghConnected").hidden = !on;
    $("ghBroad").hidden = !broad();
    if (!on) $("ghOauthBtn").disabled = oauthReady !== true;
  }
  function afterConnect(a) {
    const note = Array.isArray(a.scopes) && !hasScope("gist") && !hasScope("repo") ? window.t("gh.no_scope", "This token has neither the gist nor a repository scope, so pushing will not work. Make a new token with gist and public_repo.") : "";
    H.toast(window.t("gh.toast_on", "Connected to GitHub as {name}", { name: a.login }));
    paintConnect();
    if (S.pending) { const v = S.pending; open(v); if (note) showErr(note); return; }
    showOk([connectedAs(a.login) + (note ? " " + note : "")]);
  }
  async function verify(token, via) {
    const r = await gh("GET", "/user", undefined, { token });
    const h = r.headers.get("x-oauth-scopes");
    return { token, login: String(r.json && r.json.login || ""), via, scopes: h === null ? null : h.split(",").map((s) => s.trim()).filter(Boolean) };
  }
  async function connectToken() {
    const box = $("ghTok"), tok = box.value.trim();
    if (!/^[A-Za-z0-9_\-]{20,255}$/.test(tok)) throw new GhError("invalid", window.t("gh.c_shape", "That does not look like a GitHub token. Copy the whole token from GitHub (it starts with ghp_ or github_pat_), with no spaces."));
    const a = await verify(tok, "token");
    if (!a.login) throw new GhError("invalid", window.t("gh.c_who_token", "GitHub did not say who this token belongs to. Try a different token."));
    box.value = "";                                // the field never holds it longer than needed
    await keep(a);
    afterConnect(a);
  }
  async function claimOauth() {
    const r = await fetch("/api/github", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "x-cronoff": "1" }, body: JSON.stringify({ action: "claim" }) }).catch(() => null);
    if (!r) throw new GhError("network", offline());
    const j = await r.json().catch(() => ({}));
    // the server answers in English only, so its status picks our own translated text
    if (!r.ok || typeof j.token !== "string") throw new GhError("auth", r.status === 404 ? window.t("gh.c_expired", "The sign in expired. Press Sign in with GitHub again.")
      : r.status === 503 ? window.t("gh.off", "Sign in with GitHub is not set up on this site. Paste a token instead.")
      : window.t("gh.c_unfinished", "The sign in did not finish. Press Sign in with GitHub again."));
    const a = await verify(j.token, "oauth");
    if (!a.login) throw new GhError("invalid", window.t("gh.c_who_signin", "GitHub did not say who signed in. Try again."));
    await keep(a);
    return a;
  }
  async function fromRedirect() {                  // back from /api/github: ?github=ready | failed | off
    let p; try { p = new URLSearchParams(location.search).get("github"); } catch { return; }
    if (!p) return;
    try { const u = new URL(location.href); u.searchParams.delete("github"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash); } catch {}
    if (p === "failed") { H.toast(window.t("gh.failed", "GitHub sign in did not finish. Try again, or paste a token.")); return; }
    if (p === "off") { H.toast(window.t("gh.off", "Sign in with GitHub is not set up on this site. Paste a token instead.")); return; }
    if (p !== "ready") return;
    build(); open("connect");
    await guarded(async () => { const a = await claimOauth(); afterConnect(a); });
  }
  async function doDisconnect() {
    const d = await disconnect();
    paintConnect(); S.pending = "";
    showOk([goneText(d)]);
    checkOauth();
  }

  /* ---------- Push to Gist ---------- */
  function openGist() {
    const n = H.tabCount(), lk = link().gist;
    S.scope = n > 1 ? S.scope : "one"; S.gistMode = lk ? "update" : "new";
    $("ghGScopeRow").hidden = n < 2;
    $("ghGDesc").value = "";
    paintGist();
  }
  function paintGist() {
    if (!dlg || !$("ghGGo")) return;
    const lk = link().gist, one = S.scope === "one", update = !!lk && S.gistMode === "update";
    press("ghGOne", one); press("ghGAll", !one);
    $("ghGLinked").hidden = !lk;
    if (lk) { $("ghGLinkedTxt").textContent = window.t("gh.g_linked", "Linked gist: {id}... ({vis})", { id: lk.id.slice(0, 8), vis: lk.public ? window.t("gh.public", "Public") : window.t("gh.secret", "Secret") }); press("ghGUpd", update); press("ghGNew", !update); }
    $("ghGVisRow").hidden = update;
    press("ghGSecret", !S.pub); press("ghGPublic", S.pub);
    $("ghGVisHint").textContent = S.pub ? window.t("gh.g_hint_pub", "Public: it shows up in your public profile and in search.") : window.t("gh.g_hint_sec", "Secret: not listed anywhere, but anyone who has the link can open it.");
    $("ghGHint").textContent = update ? window.t("gh.g_upd_hint", "Updates the files you picked. Other files already in the gist are left alone.") : S.pub ? window.t("gh.g_new_pub", "Makes a new public gist. Empty tabs are skipped (GitHub does not allow empty gist files).") : window.t("gh.g_new_sec", "Makes a new secret gist. Empty tabs are skipped (GitHub does not allow empty gist files).");
    $("ghGDesc").placeholder = one ? "Cronoff: " + (H.tabs("one")[0] || { name: "code" }).name : window.t("gh.g_nfiles", "Cronoff: {n} files", { n: H.tabCount() });
    $("ghGGo").textContent = update ? window.t("gh.g_update", "Update gist") : S.pub ? window.t("gh.g_create_pub", "Create public gist") : window.t("gh.g_create_sec", "Create secret gist");
  }
  async function pushGist() {
    if (!hasScope("gist")) throw new GhError("scope", scopeMessage("gist"));
    const tabs = H.tabs(S.scope), full = tabs.filter((t) => t.code.trim() !== ""), skipped = tabs.length - full.length;
    if (!full.length) throw new GhError("invalid", window.t("gh.g_e_empty", "GitHub does not allow empty files in a gist. Type something in the tab first."));
    const names = new Set();                       // a gist has no folders: two tabs with one name would become one file
    for (const t of full) {
      if (names.has(t.name)) throw new GhError("invalid", window.t("gh.g_e_dupe", "Two tabs are both named “{name}”. A gist can hold only one of them. Rename one and push again.", { name: t.name }));
      names.add(t.name);
    }
    const files = {}; for (const t of full) files[t.name] = { content: t.code };
    const desc = $("ghGDesc").value.trim(), lk = link().gist, update = !!lk && S.gistMode === "update";
    prog(update ? window.t("gh.g_updating", "Updating the gist...") : window.t("gh.g_creating", "Creating the gist..."));
    let r;
    try {
      r = update ? await gh("PATCH", "/gists/" + encodeURIComponent(lk.id), desc ? { description: desc, files } : { files }, { need: "gist" })
                 : await gh("POST", "/gists", { description: desc || $("ghGDesc").placeholder, public: S.pub, files }, { need: "gist" });
    } catch (e) {
      if (update && e instanceof GhError && e.kind === "notfound") throw new GhError("notfound", window.t("gh.g_e_gone", "The linked gist was not found. It was deleted, or it belongs to another account. Press “{newg}” to make a fresh one, or “{unlink}”.", { newg: window.t("gh.newg", "New gist"), unlink: window.t("gh.unlink", "Unlink") }));
      throw e;
    }
    const g = r.json || {};
    if (typeof g.id === "string") setLink({ gist: { id: g.id, public: !!g.public } });
    paintSettings();
    const url = httpsUrl(g.html_url, "gist.github.com");
    const n = full.length;
    const said = update ? window.t("gh.g_done_upd", "Gist updated. Files: {n}.", { n }) : g.public ? window.t("gh.g_done_pub", "Public gist created. Files: {n}.", { n }) : window.t("gh.g_done_sec", "Secret gist created. Files: {n}.", { n });
    showOk([said + (skipped ? " " + window.t("gh.g_skipped", "Empty tabs skipped: {n}.", { n: skipped }) : ""), url ? { href: url, text: window.t("gh.g_open", "Open the gist") } : ""].filter(Boolean));
    paintGist();
  }

  /* ---------- Load from Gist ---------- */
  async function loadGist() {
    const id = parseGistId($("ghLUrl").value);
    if (!id) throw new GhError("invalid", window.t("gh.g_e_link", "That is not a gist link or ID. Paste the address of the gist (gist.github.com/...) or just its ID."));
    const room = H.room();
    if (room < 1) throw new GhError("invalid", window.t("gh.g_e_room", "All tabs are in use. Close a tab first, then load the gist."));
    prog(window.t("gh.g_loading", "Loading the gist..."));
    let r;
    try { r = await gh("GET", "/gists/" + encodeURIComponent(id)); }
    catch (e) { if (e instanceof GhError && e.kind === "notfound") throw new GhError("notfound", window.t("gh.g_e_notfound", "No gist was found with that ID. Check the link. (A secret gist only opens when the ID is exactly right.)")); throw e; }
    const g = r.json || {}, list = [], notes = [];
    const entries = g.files && typeof g.files === "object" ? Object.values(g.files) : [];
    if (!entries.length) throw new GhError("invalid", window.t("gh.g_e_nofiles", "That gist has no files."));
    for (const f of entries) {
      if (!f || typeof f.filename !== "string") continue;
      let code = typeof f.content === "string" ? f.content : null;
      if (f.truncated || code === null) {
        const raw = httpsUrl(f.raw_url, "gist.githubusercontent.com");
        if (!raw || (f.size | 0) > MAX_FILE * 2) { notes.push(window.t("gh.g_big", "{name} is too big", { name: f.filename })); continue; }
        try { const rr = await fetch(raw, { cache: "no-store", credentials: "omit", signal: timeLimit() }); if (!rr.ok) throw 0; code = await readText(rr, MAX_FILE * 2); }
        catch (e) { notes.push(e instanceof GhError ? window.t("gh.g_big", "{name} is too big", { name: f.filename }) : window.t("gh.g_dl", "{name} could not be downloaded", { name: f.filename })); continue; }
      }
      if (code.length > MAX_FILE) { notes.push(window.t("gh.g_big", "{name} is too big", { name: f.filename })); continue; }
      if (code.indexOf("\u0000") >= 0) { notes.push(window.t("gh.g_bin", "{name} is not a text file", { name: f.filename })); continue; }
      list.push({ name: f.filename, code });
    }
    if (!list.length) throw new GhError("invalid", window.t("gh.g_e_none", "None of the files could be opened.") + (notes.length ? " (" + notes.join("; ") + ")" : ""));
    const shown = list.slice(0, room);
    if (shown.length < list.length) notes.push(window.t("gh.g_nofit", "More files did not fit in the {max} tabs: {n}", { max: H.tabCount() + room, n: list.length - shown.length }));
    H.openTabs(shown);
    if (auth && g.owner && g.owner.login === auth.login && typeof g.id === "string") setLink({ gist: { id: g.id, public: !!g.public } });   // your own gist: Push to Gist updates it
    paintSettings();
    dlg.close();
    H.toast(window.t("gh.g_opened", "Files opened from the gist: {n}.", { n: shown.length }) + (notes.length ? " " + notes.join("; ") : ""));
  }

  /* ---------- Push to repository ---------- */
  const parseRepo = (s) => { const m = /^\s*([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\s*$/.exec(String(s || "")); return m && ![m[1], m[2]].some((x) => x === "." || x === "..") ? m[1] + "/" + m[2] : null; };
  function openRepo() {
    const n = H.tabCount(), lk = link().repo || {};
    S.repoScope = n > 1 ? S.repoScope : "one";
    $("ghRScopeRow").hidden = n < 2;
    $("ghRRepo").value = lk.full || ""; $("ghRBranch").value = lk.branch || ""; $("ghRDir").value = lk.dir || "";
    $("ghRMsg").value = ""; $("ghRPr").checked = false; $("ghRRep").checked = false; $("ghRRepRow").hidden = true; S.diverged = [];
    $("ghRepoList").textContent = ""; $("ghBranchList").textContent = "";
    paintRepoHints(); refreshRepos();
    if (lk.full) refreshBranches();
  }
  async function refreshRepos() {
    if (!auth) return;
    try {
      if (!S.repos) {
        const out = [];
        for (let page = 1; page <= 3; page++) {
          const r = await gh("GET", "/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member&page=" + page, undefined, { need: "repo" });
          const rows = Array.isArray(r.json) ? r.json : []; out.push(...rows);
          if (rows.length < 100) break;
        }
        S.repos = out.filter((x) => x && x.full_name && !x.archived && (!x.permissions || x.permissions.push)).map((x) => ({ full: x.full_name, def: x.default_branch || "main" }));
        for (const x of S.repos) S.info[x.full] = Object.assign(S.info[x.full] || {}, { def: x.def });
      }
    } catch { return; }                            // the list is a convenience: typing owner/name always works, and the push says what is wrong
    if (S.view !== "repo") return;
    const dl = $("ghRepoList"); dl.textContent = "";
    for (const x of S.repos) { const o = document.createElement("option"); o.value = x.full; dl.appendChild(o); }
  }
  async function refreshBranches() {
    const full = parseRepo($("ghRRepo").value);
    if (!full || !auth) { paintRepoHints(); return; }
    const my = ++S.seq;
    try {
      const info = S.info[full] && S.info[full].def && S.info[full].branches ? S.info[full] : null;
      if (!info) {
        const repo = await gh("GET", "/repos/" + full, undefined, { need: "repo" });
        const br = await gh("GET", "/repos/" + full + "/branches?per_page=100", undefined, { need: "repo" });
        S.info[full] = { def: repo.json.default_branch || "main", push: !repo.json.permissions || !!repo.json.permissions.push, branches: (Array.isArray(br.json) ? br.json : []).map((b) => b.name), more: Array.isArray(br.json) && br.json.length >= 100 };
      }
    } catch (e) { if (my === S.seq) paintRepoHints(explain(e)); return; }
    if (my !== S.seq) return;
    const i = S.info[full], dl = $("ghBranchList"); dl.textContent = "";
    for (const b of i.branches) { const o = document.createElement("option"); o.value = b; dl.appendChild(o); }
    if (!$("ghRBranch").value.trim()) $("ghRBranch").value = i.def;
    paintRepoHints();
  }
  function paintReplace() {                        // names the files GitHub holds with other content
    const d = S.diverged, files = d.slice(0, 4).join(", ");
    $("ghRRepTxt").textContent = !d.length ? window.t("gh.r_rep", "Replace the files that changed on GitHub")
      : d.length > 4 ? window.t("gh.r_rep_more", "Replace on GitHub: {files} and {n} more", { files, n: d.length - 4 })
      : window.t("gh.r_rep_list", "Replace on GitHub: {files}", { files });
  }
  function paintRepoHints(problem) {
    if (!dlg || !$("ghRGo")) return;
    const full = parseRepo($("ghRRepo").value), i = full ? S.info[full] : null, b = $("ghRBranch").value.trim();
    let hint = problem || "";
    let pr = false;
    if (!hint && i && i.def && b) {
      if (b === i.def) hint = window.t("gh.r_def", "This is the default branch.");
      else { pr = true; hint = i.branches && !i.branches.includes(b) && !i.more ? window.t("gh.r_new", "New branch: it will be created from {branch}.", { branch: i.def }) : window.t("gh.r_notdef", "Not the default branch ({branch}).", { branch: i.def }); }
    }
    $("ghRBranchHint").textContent = hint;
    $("ghRPr").disabled = !pr;                       // the row stays put: a row that appears or vanishes moves the Push button while it is being tapped
    if (!pr) $("ghRPr").checked = false;
    press("ghROne", S.repoScope === "one"); press("ghRAll", S.repoScope === "all");
    $("ghRMsg").placeholder = S.repoScope === "one" ? window.t("gh.r_msg_one", "Update {name} from Cronoff", { name: (H.tabs("one")[0] || { name: "file" }).name }) : window.t("gh.r_msg_all", "Update files from Cronoff");
    $("ghRRepo").placeholder = window.t("gh.r_repo_ph", "yourname/your-repo");
    $("ghRDir").placeholder = window.t("gh.r_dir_ph", "for example src/examples");
    paintReplace();
  }
  function targetPaths(tabs, dir) {
    const out = [], seen = new Set();
    for (const t of tabs) {
      const rel = (t.path || t.name).replace(/\\/g, "/").replace(/^\/+/, "");
      if (!rel.split("/").every(okSeg)) throw new GhError("invalid", window.t("gh.p_e_name", "The file name “{name}” cannot be used as a path on GitHub. Rename the tab.", { name: t.name }));
      const path = dir ? dir + "/" + rel : rel;
      if (path.length > 250) throw new GhError("invalid", window.t("gh.p_e_long", "The path for “{name}” is too long for GitHub.", { name: t.name }));
      if (seen.has(path.toLowerCase())) throw new GhError("invalid", window.t("gh.p_e_same", "Two tabs would land on the same path ({path}). Rename one.", { path }));
      seen.add(path.toLowerCase()); out.push({ path, code: t.code, name: t.name });
    }
    return out;
  }
  async function refSha(full, branch) {            // the commit a branch points at, or "" when there is no such branch
    try { const r = await gh("GET", "/repos/" + full + "/git/ref/heads/" + encPath(branch), undefined, { need: "repo" }); return r.json && r.json.object ? r.json.object.sha : ""; }
    catch (e) { if (e instanceof GhError && e.kind === "notfound") return ""; throw e; }
  }
  async function pushRepo() {
    const full = parseRepo($("ghRRepo").value);
    if (!full) throw new GhError("invalid", window.t("gh.p_e_repo", "Type the repository as owner/name, for example yourname/my-code."));
    if (!hasScope("repo")) throw new GhError("scope", scopeMessage("repo"));
    const branchIn = $("ghRBranch").value.trim();
    const dir = cleanDir($("ghRDir").value);
    if (dir === null) throw new GhError("invalid", window.t("gh.p_e_dir", "The folder is not allowed. Use plain names separated by /, for example src/examples (no .. and no .git)."));
    const tabs = H.tabs(S.repoScope), targets = targetPaths(tabs, dir);
    const msg = ($("ghRMsg").value.trim() || $("ghRMsg").placeholder).slice(0, 300);

    prog(window.t("gh.p_checking", "Checking the repository..."));
    const repo = await gh("GET", "/repos/" + full, undefined, { need: "repo" });
    const def = repo.json.default_branch || "main";
    if (repo.json.permissions && repo.json.permissions.push === false) throw new GhError("scope", window.t("gh.p_e_access", "You do not have write access to {repo}.", { repo: full }));
    const branch = branchIn || def;
    if (!okBranch(branch)) throw new GhError("invalid", window.t("gh.p_e_branch", "That branch name is not allowed. Use letters, numbers, - _ . and / (no spaces, no ..)."));
    const have = await refSha(full, branch), isNew = !have;
    if (isNew && branch === def) throw new GhError("notfound", window.t("gh.p_e_nocommits", "The default branch “{branch}” has no commits yet. Make a first commit on GitHub (for example add a README), then push again.", { branch: def }));
    const readRef = isNew ? def : branch;           // a new branch starts as a copy of the default branch, so its files are the default branch's

    // 1. look at every file first (read only): is it new, the same, or different?
    const known = (link().shas) || {}, plan = [], diverged = [];
    for (let k = 0; k < targets.length; k++) {
      const t = targets[k];
      prog(window.t("gh.p_checking_file", "Checking {i} of {n}: {path}", { i: k + 1, n: targets.length, path: t.path }));
      let remote = null;
      try { remote = (await gh("GET", "/repos/" + full + "/contents/" + encPath(t.path) + "?ref=" + encodeURIComponent(readRef), undefined, { need: "repo" })).json; }
      catch (e) { if (!(e instanceof GhError && e.kind === "notfound")) throw e; }
      if (Array.isArray(remote) || (remote && remote.type && remote.type !== "file")) throw new GhError("invalid", window.t("gh.p_e_notfile", "“{path}” is a folder or a link on GitHub, not a file. Pick another folder or rename the tab.", { path: t.path }));
      const mine = await blobSha(t.code), key = full + "@" + branch + ":" + t.path, readKey = full + "@" + readRef + ":" + t.path;
      if (remote && remote.sha) {
        if (mine && remote.sha === mine) { plan.push(Object.assign(t, { same: true, key, sha: remote.sha })); continue; }
        if (known[readKey] !== remote.sha) diverged.push(t.path);
        plan.push(Object.assign(t, { sha: remote.sha, key }));
      } else plan.push(Object.assign(t, { key }));
    }
    const replaceOk = $("ghRRep").checked;
    if (diverged.length && !replaceOk) {
      $("ghRRepRow").hidden = false;
      S.diverged = diverged; paintReplace();
      const shownFiles = diverged.slice(0, 4).join(", ");
      const files = diverged.length > 4 ? window.t("gh.p_list_more", "{files} and {n} more", { files: shownFiles, n: diverged.length - 4 }) : shownFiles;
      throw new GhError("conflict", window.t("gh.p_e_diverged", "Not pushed. Already on GitHub with different content, and not pushed from here before: {files}. Nothing was overwritten. Tick the box to add your version as a new commit (the old one stays in history), then push again.", { files }));
    }
    const todo = plan.filter((t) => !t.same), unchanged = plan.length - todo.length;

    // 2. create the branch if it is new (never moves an existing branch)
    if (todo.length && isNew) {
      prog(window.t("gh.p_creating_branch", "Creating the branch {branch}...", { branch }));
      const base = await refSha(full, def);
      if (!base) throw new GhError("notfound", window.t("gh.p_e_readdef", "Could not read the default branch “{branch}”.", { branch: def }));
      await gh("POST", "/repos/" + full + "/git/refs", { ref: "refs/heads/" + branch, sha: base }, { need: "repo" });
    }

    // 3. commit the files one after the other (the same branch cannot take two commits at once)
    const done = [], shas = Object.assign({}, known);
    let lastCommit = "";
    for (let k = 0; k < todo.length; k++) {
      const t = todo[k];
      prog(window.t("gh.p_pushing", "Pushing {i} of {n}: {path}", { i: k + 1, n: todo.length, path: t.path }));
      try {
        const body = { message: msg, content: b64(t.code), branch }; if (t.sha) body.sha = t.sha;
        const r = await gh("PUT", "/repos/" + full + "/contents/" + encPath(t.path), body, { need: "repo" });
        done.push(t.path);
        if (r.json && r.json.content && r.json.content.sha) shas[t.key] = r.json.content.sha;
        if (r.json && r.json.commit && r.json.commit.html_url) lastCommit = r.json.commit.html_url;
      } catch (e) {
        if (e instanceof GhError && (e.kind === "conflict" || (e.kind === "invalid" && /sha/i.test(e.raw)))) {
          setLink({ shas });
          const earlier = done.length ? " " + window.t("gh.p_e_earlier", "Files already pushed before this: {n}.", { n: done.length }) : "";
          throw new GhError("conflict", window.t("gh.p_e_conflict", "Conflict on “{path}”: it changed on GitHub while pushing (someone else committed, or the branch moved). Nothing was overwritten and nothing was forced. Push again to compare with the new version.", { path: t.path }) + earlier);
        }
        if (e instanceof GhError && done.length) {
          setLink({ shas });
          const files = done.slice(0, 3).join(", ") + (done.length > 3 ? "..." : "");
          throw new GhError(e.kind, e.message + " " + window.t("gh.p_e_partial", "Files pushed before this: {n} of {total} ({files}).", { n: done.length, total: todo.length, files }), e.raw);
        }
        throw e;
      }
    }
    for (const t of plan) if (t.same) shas[t.key] = t.sha;
    setLink({ shas, repo: { full, branch, dir } });
    $("ghRRepRow").hidden = true; $("ghRRep").checked = false;
    if (isNew && S.info[full] && S.info[full].branches) { S.info[full].branches.push(branch); }

    // 4. optional pull request
    let prUrl = "", prNote = "";
    if ($("ghRPr").checked && branch !== def) {
      prog(window.t("gh.p_creating_pr", "Creating the pull request..."));
      try { prUrl = await makePr(full, branch, def, msg.split("\n")[0].slice(0, 120)); }
      catch (e) { prNote = window.t("gh.p_pr_failed", "The files are pushed, but the pull request was not created: {error}", { error: explain(e) }); }
    }
    const where = { repo: full, branch, n: todo.length };
    const said = !todo.length ? window.t("gh.p_nothing", "Nothing to push: GitHub is already up to date.")
      : isNew ? window.t("gh.p_done_new", "Pushed to {repo} on the new branch {branch}. Files: {n}.", where)
      : window.t("gh.p_done", "Pushed to {repo} on {branch}. Files: {n}.", where);
    const parts = [said + (todo.length && unchanged ? " " + window.t("gh.p_unchanged", "Unchanged files skipped: {n}.", { n: unchanged }) : "")];
    const cu = httpsUrl(lastCommit, "github.com"); if (cu) parts.push({ href: cu, text: window.t("gh.p_open_commit", "Open the last commit") });
    const pu = httpsUrl(prUrl, "github.com"); if (pu) parts.push({ href: pu, text: window.t("gh.p_open_pr", "Open the pull request") });
    showOk(parts);
    if (prNote) { showErr(prNote); }
    paintRepoHints();
  }
  async function makePr(full, head, base, title) {
    try {
      const r = await gh("POST", "/repos/" + full + "/pulls", { title: title || window.t("gh.p_pr_title", "Update from Cronoff"), head, base, body: window.t("gh.p_pr_body", "Opened from Cronoff.") }, { need: "repo" });
      return r.json && r.json.html_url || "";
    } catch (e) {
      if (e instanceof GhError && e.kind === "invalid") {
        if (/already exists/i.test(e.raw)) {
          const owner = full.split("/")[0];
          const l = await gh("GET", "/repos/" + full + "/pulls?state=open&head=" + encodeURIComponent(owner + ":" + head), undefined, { need: "repo" });
          if (Array.isArray(l.json) && l.json[0]) return l.json[0].html_url || "";
        }
        if (/no commits between/i.test(e.raw)) throw new GhError("invalid", window.t("gh.p_pr_nothing", "This branch has nothing that {branch} does not already have.", { branch: base }));
      }
      throw e;
    }
  }

  /* ---------- wiring ---------- */
  function wire() {
    $("ghOauthBtn").addEventListener("click", () => {
      if (navigator.onLine === false) { clearMsg(); showErr(offline()); return; }
      try { H.save(); } catch {}
      location.href = "/api/github?start=1" + ($("ghPriv").checked ? "&private=1" : "");
    });
    $("ghPriv").addEventListener("change", () => { $("ghPrivWarn").hidden = !$("ghPriv").checked; });
    $("ghTokBtn").addEventListener("click", () => guarded(connectToken));
    $("ghTok").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); guarded(connectToken); } });
    $("ghDisc").addEventListener("click", () => guarded(doDisconnect));

    const gp = () => paintGist();
    $("ghGOne").addEventListener("click", () => { S.scope = "one"; gp(); });
    $("ghGAll").addEventListener("click", () => { S.scope = "all"; gp(); });
    $("ghGUpd").addEventListener("click", () => { S.gistMode = "update"; gp(); });
    $("ghGNew").addEventListener("click", () => { S.gistMode = "new"; gp(); });
    $("ghGSecret").addEventListener("click", () => { S.pub = false; gp(); });
    $("ghGPublic").addEventListener("click", () => { S.pub = true; gp(); });
    $("ghGUnlink").addEventListener("click", () => { unlinkGist(); S.gistMode = "new"; clearMsg(); gp(); paintSettings(); });
    $("ghGGo").addEventListener("click", () => guarded(pushGist));

    $("ghROne").addEventListener("click", () => { S.repoScope = "one"; paintRepoHints(); });
    $("ghRAll").addEventListener("click", () => { S.repoScope = "all"; paintRepoHints(); });
    $("ghRRepo").addEventListener("change", () => { $("ghRBranch").value = ""; $("ghBranchList").textContent = ""; refreshBranches(); });
    $("ghRRepo").addEventListener("input", () => { const f = parseRepo($("ghRRepo").value); if (f && S.info[f] && S.info[f].branches) { if (!$("ghRBranch").value) $("ghRBranch").value = S.info[f].def; refreshBranches(); } });
    $("ghRBranch").addEventListener("input", () => paintRepoHints());
    $("ghRGo").addEventListener("click", () => guarded(pushRepo));

    $("ghLGo").addEventListener("click", () => guarded(loadGist));
    $("ghLUrl").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); guarded(loadGist); } });
  }

  /* ---------- the GitHub part of the Settings panel ---------- */
  function paintSettings() {
    const st = $("ghStatus"); if (!st) return;
    const lk = link();
    st.textContent = auth ? window.t("gh.st_on", "Connected as {name}.", { name: auth.login }) + (lk.gist ? " " + window.t("gh.st_linked", "This project is linked to a gist.") : "") : window.t("ui.not_connected_you_can_still_load", "Not connected. You can still load a gist.");
    const c = $("ghConnect"), d = $("ghDisconnect");
    if (c) c.textContent = auth ? window.t("gh.account", "GitHub account") : window.t("ui.connect_github", "Connect GitHub");
    if (d) d.hidden = !auth;
    if (dlg && dlg.open) { if (S.view === "connect") paintConnect(); else if (S.view === "gist") paintGist(); else if (S.view === "repo") paintRepoHints(); if (TITLES[S.view]) $("ghTitle").textContent = TITLES[S.view](); }
  }
  function bindSettings() {
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
    on("ghConnect", () => open("connect"));
    on("ghSetGist", () => open("gist"));
    on("ghSetRepo", () => open("repo"));
    on("ghSetLoad", () => open("load"));
    on("ghDisconnect", async () => { H.toast(goneText(await disconnect())); });
  }

  window.CronoffGitHub = {
    open, connected: () => !!auth,
    _t: { parseRepo, parseGistId, blobSha, cleanDir, okBranch, b64, errFrom, GhError },
  };
  bindSettings();
  if (window.CronoffI18n) window.CronoffI18n.onChange(paintSettings);
  loadAuth().then(() => fromRedirect());
})();
