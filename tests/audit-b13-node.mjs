// Audit B13a and C7, no browser. Run from the repo root: node tests/audit-b13-node.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert";
import { checkData } from "../tools/check-data.mjs";

const code = fs.readFileSync("i18n.js", "utf8");
const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
function boot({ href = "https://x.test/", local = {}, session = store(), script = "https://x.test/i18n.js" } = {}) {
  const fetched = [], localStorage = store(local), u = new URL(href);
  const document = { currentScript: { src: script }, readyState: "loading", addEventListener() {}, getElementById: () => null, documentElement: { setAttribute() {} } };
  const window = { addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(code, { window, document, localStorage, sessionStorage: session, navigator: { languages: ["en-US"] }, URL, URLSearchParams, CustomEvent: class {}, setTimeout,
    location: { href: u.href, search: u.search, origin: u.origin, reload() {} }, history: { replaceState() {} },
    fetch: (url) => { fetched.push(String(url)); return Promise.resolve({ ok: true, json: () => Promise.resolve({}) }); } });
  return { api: window.CronoffI18n, fetched, localStorage, session };
}

// ?lang= is for this tab only
const tab = store();
let p = boot({ href: "https://x.test/?lang=he", session: tab });
assert.equal(p.api.lang, "he");
assert.equal(p.localStorage.getItem("cronoff-lang"), null, "a link must not save the language");
assert.equal(boot({ session: tab }).api.lang, "he", "kept in the same tab");
assert.equal(boot().api.lang, "en", "a new tab starts with the browser language");
assert.equal(boot({ href: "https://x.test/?lang=fr", local: { "cronoff-lang": "de" } }).api.lang, "de", "a saved choice wins");
await boot({ session: tab }).api.setLang("auto");
assert.equal(tab.getItem("cronoff-lang-link"), null, "the picker drops the link language");

// sub-folder copy
p = boot({ script: "https://x.test/sub/i18n.js" });
await p.api.setLang("de");
assert.ok(p.fetched.includes("https://x.test/sub/i18n/de.json"), p.fetched.join());

// data checks catch a deleted About text and a broken lesson
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "b13-"));
fs.mkdirSync(path.join(dir, "i18n"));
for (const f of fs.readdirSync(".").filter((f) => /\.json$/.test(f) || f === "about.html")) fs.copyFileSync(f, path.join(dir, f));
for (const f of fs.readdirSync("i18n")) fs.copyFileSync(path.join("i18n", f), path.join(dir, "i18n", f));
assert.deepEqual(checkData(dir), []);
const edit = (f, fn) => { const q = path.join(dir, f), d = JSON.parse(fs.readFileSync(q, "utf8")); fn(d); fs.writeFileSync(q, JSON.stringify(d)); };
edit("i18n/about-de.json", (d) => delete d["5"]);
edit("lessons.fr.json", (d) => delete d.hello.task);
edit("examples.json", (d) => { d.py[0].code = ""; });
const found = checkData(dir).join("\n");
assert.match(found, /about-de\.json: "5" is missing/);
assert.match(found, /lessons\.fr\.json "hello": "task"/);
assert.match(found, /examples\.json "py" #1/);
fs.rmSync(dir, { recursive: true });
// B13b: backup and live messages come from the language files
for (const f of ["backup.js", "collab.js"]) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /[\u0590-\u05ff]/, f + " has built-in texts in one language");
const fr = JSON.parse(fs.readFileSync("i18n/fr.json", "utf8"));
const toasts = [];
const win = { CronoffLiveHost: { all: true, backupTabs: () => [], toast: (m) => toasts.push(m) }, t: (key, en) => fr[key] || en };
vm.runInNewContext(fs.readFileSync("backup.js", "utf8"), { window: win });
win.CronoffBackup.save();
assert.deepEqual(toasts, [fr["backup.none"]]);
// B13c-1: every example title has a translation key in the gallery
const app = fs.readFileSync("app.js", "utf8"), ex = JSON.parse(fs.readFileSync("examples.json", "utf8"));
for (const title of Object.values(ex).flat().map((e) => e.title)) if (title !== "FizzBuzz") assert.ok(app.includes(`${JSON.stringify(title)}: () => window.t("ex.t.`), "no translation key for example: " + title);
// B13c-2a: GitHub Settings status, disconnect message and the examples label follow the language
const els = {}, el = () => ({ textContent: "", hidden: false, addEventListener(type, fn) { this.click = fn; } });
for (const id of ["ghStatus", "ghConnect", "ghDisconnect"]) els[id] = el();
let dictNow = fr, repaint; const said = [];
const gh = { CronoffHost: { toast: (m) => said.push(m) }, t: (key, en) => dictNow[key] || en, CronoffI18n: { onChange: (fn) => { repaint = fn; } } };
vm.runInNewContext(fs.readFileSync("github.js", "utf8"), { window: gh, document: { getElementById: (id) => els[id] || null }, localStorage: store(), URL, URLSearchParams, location: { search: "" } });
await new Promise((ok) => setTimeout(ok, 20));
assert.equal(els.ghStatus.textContent, fr["ui.not_connected_you_can_still_load"]);
await els.ghDisconnect.click();
assert.deepEqual(said, [fr["gh.gone_manual"]]);
dictNow = JSON.parse(fs.readFileSync("i18n/de.json", "utf8"));
repaint();
assert.equal(els.ghStatus.textContent, dictNow["ui.not_connected_you_can_still_load"], "repainted on language change");
assert.ok(app.includes('window.t("ex.needs_internet", "(needs internet)")'));
// B13c-2b-1: the Connect dialog labels and toasts have translation keys
const ghSrc = fs.readFileSync("github.js", "utf8");
for (const k of ["gh.priv", "gh.signin", "gh.paste", "gh.newtok", "gh.finetok", "gh.newtab", "gh.tokbtn", "ui.disconnect", "ui.close"]) assert.ok(ghSrc.includes(`data-i18n="${k}"`), "Connect dialog: " + k);
for (const k of ["gh.first", "gh.checking", "gh.toast_on", "gh.failed", "gh.off"]) assert.ok(ghSrc.includes(`window.t("${k}"`), "Connect dialog: " + k);
// B13c-2b-2a: warnings and message labels have translation keys
for (const k of ["gh.warn", "gh.priv_warn", "gh.tok_warn", "gh.broad_warn"]) assert.ok(ghSrc.includes(`data-i18n="${k}"`), "warning: " + k);
for (const k of ["gh.l_error", "gh.l_done", "gh.l_note"]) assert.ok(ghSrc.includes(`window.t("${k}"`), "label: " + k);
// B13c-2b-2b-1: sign-in hints, offline and not-connected texts have translation keys
assert.ok(ghSrc.includes(`data-i18n="gh.priv_hint"`));
for (const k of ["gh.hint_app", "gh.hint_oauth", "gh.hint_unset", "gh.offline", "gh.not_conn"]) assert.ok(ghSrc.includes(`window.t("${k}"`), "hint: " + k);
// B13c-2b-2b-2: the connected line, connect errors and API errors follow the language
for (const k of ["conn_as", "conn_scopes", "none", "no_save", "no_scope", "c_shape", "c_who_token", "c_unfinished", "c_expired", "c_who_signin", "e_scope_gist", "e_scope_repo", "e_auth", "e_rate_at", "e_rate_wait", "e_rate_connect", "e_sso", "e_refused", "e_says", "e_notfound_auth", "e_notfound_anon", "e_public_only", "e_conflict", "e_invalid", "e_invalid_d", "e_server", "e_other", "e_other_d", "e_unknown", "e_toobig"]) assert.ok(ghSrc.includes(`window.t("gh.${k}"`), "message: " + k);
dictNow = fr;
gh.t = (key, en, vars) => (dictNow[key] || en).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));
const answer = (status) => ({ status, headers: { get: () => null } });
const errFrom = gh.CronoffGitHub._t.errFrom;
assert.equal(errFrom(answer(401), null).message, fr["gh.e_auth"]);
assert.equal(errFrom(answer(500), null).message, fr["gh.e_server"].replace("{status}", "500"));
assert.equal(errFrom(answer(422), { message: "x" }).message, fr["gh.e_invalid_d"].replace("{text}", "x"));
// B13c-3a: Gist push/load labels and dialog titles exist in every language
const k3a = "what one all unlink where upd newg who secret public desc url lhint lgo t_load t_repo".split(" ").map((k) => "gh." + k);
for (const k of k3a) assert.ok(ghSrc.includes(`data-i18n="${k}"`) || ghSrc.includes(`window.t("${k}"`), "Gist dialog: " + k);
for (const f of fs.readdirSync("i18n").filter((f) => /^[a-z]{2}\.json$/.test(f) && f !== "en.json")) {
  const d = JSON.parse(fs.readFileSync("i18n/" + f, "utf8"));
  for (const k of k3a) assert.ok(d[k], f + " is missing " + k);
}
// B13c-3b: Gist hints, buttons, progress and errors are translated in every language
const k3b = "linked hint_pub hint_sec upd_hint new_pub new_sec nfiles update create_pub create_sec e_empty e_dupe updating creating e_gone done_upd done_pub done_sec skipped open e_link e_room loading e_notfound e_nofiles big dl bin e_none nofit opened".split(" ").map((k) => "gh.g_" + k);
for (const k of k3b) assert.ok(ghSrc.includes(`window.t("${k}"`), "Gist text: " + k);
for (const f of fs.readdirSync("i18n").filter((f) => /^[a-z]{2}\.json$/.test(f) && f !== "en.json")) {
  const d = JSON.parse(fs.readFileSync("i18n/" + f, "utf8"));
  for (const k of k3b) assert.ok(d[k], f + " is missing " + k);
}
// B13c-3c: repository dialog labels, placeholders and hints are translated in every language
const k3c = "repo repo_ph branch dir dir_ph msg msg_one msg_all pr rep rep_list rep_more files_hint def new notdef".split(" ").map((k) => "gh.r_" + k);
for (const k of k3c) assert.ok(ghSrc.includes(`window.t("${k}"`) || ghSrc.includes(`data-i18n="${k}"`), "Repo text: " + k);
for (const f of fs.readdirSync("i18n").filter((f) => /^[a-z]{2}\.json$/.test(f) && f !== "en.json")) {
  const d = JSON.parse(fs.readFileSync("i18n/" + f, "utf8"));
  for (const k of k3c) assert.ok(d[k], f + " is missing " + k);
}
// B13c-3d: repository errors, progress, success messages and pull request texts are translated in every language
const k3d = "e_name e_long e_same e_repo e_dir checking e_access e_branch e_nocommits checking_file e_notfile e_diverged list_more creating_branch e_readdef pushing e_conflict e_earlier e_partial done done_new nothing unchanged open_commit open_pr creating_pr pr_failed pr_nothing pr_title pr_body".split(" ").map((k) => "gh.p_" + k);
for (const k of k3d) assert.ok(ghSrc.includes(`window.t("${k}"`), "Push text: " + k);
for (const f of fs.readdirSync("i18n").filter((f) => /^[a-z]{2}\.json$/.test(f) && f !== "en.json")) {
  const d = JSON.parse(fs.readFileSync("i18n/" + f, "utf8"));
  for (const k of k3d) assert.ok(d[k], f + " is missing " + k);
}
console.log("ok audit-b13");
