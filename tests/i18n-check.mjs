// Phase 5: checks the interface language files. Run from the repo root:
//   node tests/i18n-check.mjs            fails if any language is missing a key (or has an extra one), if a {placeholder} or an HTML tag differs, or if en.json does not match the page
//   node tests/i18n-check.mjs --write    rewrites i18n/en.json from the page (do this after you change an English text), then checks
// The English text lives next to the code: t("key", "English text", vars) in the root scripts and data-i18n="key" in the HTML. en.json is built from them.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const acorn = require(path.join(root, "vendor", "acorn", "acorn.js"));
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const engine = fs.readFileSync(path.join(root, "i18n.js"), "utf8");
const write = process.argv.includes("--write");
const errors = [];
const fail = (m) => errors.push(m);

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", middot: "\u00b7", nbsp: "\u00a0", uarr: "\u2191", darr: "\u2193", larr: "\u2190", rarr: "\u2192", hellip: "\u2026", times: "\u00d7", ndash: "\u2013", mdash: "\u2014" };
const unescapeHtml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] !== undefined ? ENT[e] : m));

const expected = new Map();   // an unknown &name; would show up as raw text, so it is reported below      // key -> English
const add = (key, en, where) => {
  if (/&[a-z]+;|&#/i.test(en)) fail(`key "${key}" still contains an HTML entity after decoding: ${JSON.stringify(en)}`);
  if (expected.has(key) && expected.get(key) !== en) fail(`key "${key}" has two different English texts: ${JSON.stringify(expected.get(key))} and ${JSON.stringify(en)} (${where})`);
  else if (!expected.has(key)) expected.set(key, en);
};

// 1) static HTML: data-i18n / data-i18n-title / -placeholder / -aria-label / -alt
const bodyStart = html.indexOf("<body>"), bodyEnd = html.indexOf('<script src="/runners.js');
const body = html.slice(bodyStart, bodyEnd);
for (const m of body.matchAll(/<(\w+)((?:\s[^<>]*)?)>/g)) {
  const [tag, name, attrs] = [m[0], m[1], m[2]];
  const own = /\sdata-i18n(?:-html)?="([^"]+)"/.exec(attrs);
  if (own) {
    const close = body.indexOf("</" + name + ">", m.index + tag.length);
    add(own[1], unescapeHtml(body.slice(m.index + tag.length, close)).trim(), "<" + name + ">");
  }
  for (const am of attrs.matchAll(/\sdata-i18n-(title|placeholder|aria-label|alt)="([^"]+)"/g)) {
    const v = new RegExp("\\s" + am[1] + '="([^"]*)"').exec(attrs);
    if (!v) fail(`data-i18n-${am[1]}="${am[2]}" has no ${am[1]} attribute next to it`); else add(am[2], unescapeHtml(v[1]).trim(), "attribute " + am[1]);
  }
}

// 1a) the page title is in <head>, outside the part above
for (const m of html.slice(0, bodyStart).matchAll(/<title data-i18n="([^"]+)">([^<]*)<\/title>/g)) add(m[1], unescapeHtml(m[2]).trim(), "<title>");

// 1b) dialogs that a script builds from HTML strings
for (const m of fs.readFileSync(path.join(root, "github.js"), "utf8").matchAll(/\sdata-i18n="([^"]+)"[^<>]*>([^<]+)</g)) add(m[1], unescapeHtml(m[2]).trim(), "github.js");

// 2) program code: t("key", "English", vars) and window.t(...)
const walk = (node, fn) => { if (!node || typeof node.type !== "string") return; fn(node); for (const k of Object.keys(node)) { const v = node[k]; if (Array.isArray(v)) v.forEach((x) => x && typeof x.type === "string" && walk(x, fn)); else if (v && typeof v.type === "string") walk(v, fn); } };
const dynamic = [];
// every script in the root, so a t() call in a new or forgotten file cannot slip past
const scripts = fs.readdirSync(root).filter((f) => f.endsWith(".js") && f !== "i18n.js" && f !== "make-android-app.js")   // (the last one is a Node build tool, not part of the page)
  .sort().map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")]);
for (const [file, code] of scripts) {
  const ast = acorn.parse(code, { ecmaVersion: 2022, allowHashBang: true });
  walk(ast, (n) => {
    if (n.type !== "CallExpression") return;
    const c = n.callee, isT = (c.type === "Identifier" && c.name === "t") || (c.type === "MemberExpression" && c.object.name === "window" && c.property.name === "t" && !c.computed);
    if (!isT || !n.arguments.length || n.arguments[0].type !== "Literal" || typeof n.arguments[0].value !== "string") return;
    const key = n.arguments[0].value, en = n.arguments[1];
    if (!/^[a-z][a-z0-9]*(\.[A-Za-z0-9_]+)+$/.test(key)) return;
    if (!en || en.type !== "Literal" || typeof en.value !== "string") { fail(`t("${key}") needs the English text as a plain string (second argument)`); return; }
    dynamic.push([key, en.value, file]);
  });
}
for (const [k, v, file] of dynamic) add(k, v, file);

// 3) command palette: keys are built from the command id (cmd.<id>, cmd.<id>.label, group.<group>)
const cmdBlock = app.slice(app.indexOf("const CMDS = ["), app.indexOf("const CD = () => window.CronoffDebug;"));
for (const m of cmdBlock.matchAll(/\{ id: "(\w+)", label: "([^"]*)", title: (?:"([^"]*)"|\(\) =>)[^]*?group: "([^"]*)"/g)) {
  const [, id, label, title, group] = m;
  add("group." + group, group, "command group");
  if (title !== undefined) { add("cmd." + id, title, "command " + id); if (label !== title) add("cmd." + id + ".label", label, "command " + id); }
  else add("cmd." + id + ".label", label, "command " + id);
}

// 5) hardcoded UI text: English passed straight to a dialog, status or terminal call. A ratchet: lower HARD_LIMIT after each translation batch.
const HARD_LIMIT = 0;
const SINKS = new Set(["uiAlert", "uiConfirm", "uiDialog", "askName", "say", "write", "alert", "confirm", "warnText"]);
const hard = [];
for (const [file, code] of scripts) {
  walk(acorn.parse(code, { ecmaVersion: 2022, allowHashBang: true }), (n) => {
    if (n.type !== "CallExpression" || !SINKS.has(n.callee.name)) return;
    const scan = (x) => {
      if (!x || (x.type === "CallExpression" && /^t$/.test(x.callee.name || (x.callee.property || {}).name))) return;
      const v = x.type === "Literal" ? x.value : x.type === "TemplateElement" ? x.value.cooked : null;
      if (typeof v === "string" && /[A-Za-z]{2,} [A-Za-z]{2,}|^\W*[A-Z][a-z]+/.test(v)) hard.push(`${file}: ${JSON.stringify(v)}`);
      for (const y of Object.values(x)) (Array.isArray(y) ? y : [y]).forEach((z) => z && typeof z.type === "string" && scan(z));
    };
    n.arguments.forEach(scan);
  });
}
if (process.argv.includes("--hardcoded")) console.log(hard.join("\n"));
if (hard.length > HARD_LIMIT) fail(`${hard.length} hardcoded UI strings, limit ${HARD_LIMIT} (list: node tests/i18n-check.mjs --hardcoded)`);

// 4) the languages
const langs = [...engine.matchAll(/\["([a-z]{2})", "[^"]+", "(?:ltr|rtl)"\]/g)].map((m) => m[1]);
if (langs.length !== 20 || langs[0] !== "en") fail(`i18n.js should list 20 languages starting with en (found ${langs.length})`);

const dir = path.join(root, "i18n");
fs.mkdirSync(dir, { recursive: true });
const enObj = Object.fromEntries([...expected.entries()]);
if (write) fs.writeFileSync(path.join(dir, "en.json"), JSON.stringify(enObj, null, 1) + "\n");

const load = (code) => {
  const f = path.join(dir, code + ".json");
  if (!fs.existsSync(f)) { fail(`i18n/${code}.json is missing`); return null; }
  try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { fail(`i18n/${code}.json is not valid JSON: ${e.message}`); return null; }
};
const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(",");
const tags = (s) => (String(s).match(/<\/?[a-z][^>]*>/gi) || []).join("");
// Words that really are the same as English. Add a key here only after a person checked that the language uses the English word.
const SAME_ALL = new Set(["ui.regex", "panel.stdin", "group.GitHub"]);
const SAME_SOME = {
  "gh.r_branch": "de it pt nl id",   // these languages say "Branch" in Git
  "gh.l_error": "es", "gh.secret": "fr", "gh.public": "fr",
  "live.btn": "de nl", "dlg.name": "de", "tests.test_n": "fr de it nl pl tr", "coach.hint_text": "nl",
  "ui.debug": "it id", "ui.format": "id", "ui.tests": "fr de nl", "ui.hint": "nl", "ui.layout": "de pt", "ui.preset": "id", "ui.font": "id", "ui.fork": "it id vi",
  "ui.input_stdin": "it", "ui.variables": "es fr", "ui.output": "it", "ui.input": "it", "ui.panels": "de", "ui.versions": "fr", "ui.conflict": "nl", "ui.password": "it",
  "panel.editor": "es de it pt nl id", "panel.terminal": "es fr de pt nl pl tr id vi", "panel.output": "it", "panel.debug": "it id", "theme.system": "de", "coach.input": "it",
  "ex.t.fibonacci": "es fr de it pt nl id", "ex.t.factorial": "es",
  "group.Editor": "es de it pt nl id", "group.Tabs": "de", "group.General": "es", "group.Debug": "it id", "cmd.debug": "it id", "group.Layout": "de pt", "group.Output": "it", "group.File": "it id",
};
const mayMatch = (code, k) => SAME_ALL.has(k) || (SAME_SOME[k] || "").split(" ").includes(code);
const en = load("en");
if (en) {
  for (const [k, v] of expected) {
    if (!(k in en)) fail(`en.json is missing "${k}" (run: node tests/i18n-check.mjs --write)`);
    else if (en[k] !== v) fail(`en.json has "${k}" = ${JSON.stringify(en[k])} but the page says ${JSON.stringify(v)} (run with --write)`);
  }
  for (const k of Object.keys(en)) if (!expected.has(k)) fail(`en.json has "${k}" which nothing in the page uses (run with --write)`);
  for (const code of langs) {
    if (code === "en") continue;
    const d = load(code);
    if (!d) continue;
    let missing = 0, extra = 0, bad = 0;
    for (const k of Object.keys(en)) {
      if (!(k in d)) { if (missing++ < 5) fail(`${code}.json is missing "${k}"`); continue; }
      if (typeof d[k] !== "string" || d[k].trim() === "") { if (bad++ < 5) fail(`${code}.json "${k}" is empty or not text`); continue; }
      if (ph(d[k]) !== ph(en[k])) { if (bad++ < 5) fail(`${code}.json "${k}" has placeholders ${ph(d[k]) || "(none)"} but English has ${ph(en[k]) || "(none)"}`); }
      if (tags(d[k]) !== tags(en[k])) { if (bad++ < 5) fail(`${code}.json "${k}" has different HTML tags than English`); }
    }
    let same = 0;
    for (const k of Object.keys(en)) if (d[k] === en[k] && !mayMatch(code, k)) { if (same++ < 5) fail(`${code}.json "${k}" is still English: ${JSON.stringify(en[k])}`); }
    if (same > 5) fail(`${code}.json: ${same} untranslated keys in total`);
    for (const k of Object.keys(d)) if (!(k in en)) { if (extra++ < 5) fail(`${code}.json has "${k}" which English does not have`); }
    if (missing > 5) fail(`${code}.json: ${missing} keys missing in total`);
  }
}
if (errors.length) { console.error(errors.map((e) => "FAIL " + e).join("\n")); console.error(`\n${errors.length} problem(s).`); process.exit(1); }
console.log(`ok: ${expected.size} keys x ${langs.length} languages (${langs.join(" ")})`);
