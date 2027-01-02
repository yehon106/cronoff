/* Cronoff (made by yehon106) service worker: offline support + COOP/COEP headers (needed for SharedArrayBuffer) */
const APP_CACHE = "cronoff-app-v93";  // v93: offline download in stages (other languages on first use or on request), faster start and repeat visits.   // v92: shared and live code in server languages needs Trust before it runs on your own computer; language lists and privacy meta fixed.   // v91: collapsible, smaller terminal and input; privacy texts match privacy.html.   // v90: Hebrew explanations for common Python and JavaScript errors.   // v89: language switch translates in place, loading note for lessons and challenges, Ctrl+Enter says why Run is unavailable.   // v88: simpler toolbar with a More menu, language switch keeps the old tab, Reset asks first.   // v87: weekly challenge and opt-in leaderboard.   // v86: anonymous usage counts and the stats terminal.   // v85: audit C11-C13, C15 (challenge language note).   // v84: audit L11-L14 (translated page title, sitemap dates, one closing HTML tag, Live dialog layout, shorter toolbar).   // v83: audit B15 (checked CDN downloads, search time limit, friend links ask first, bundle banners).   // v82: audit B14 (keyboard and screen reader use of tabs, panels and dividers, focus kept, forced colours, bigger touch targets).   // v81: audit A5, A9, A6 (Content-Security-Policy, error report privacy, privacy page and data export, shared preview cannot navigate).   // v80: audit A10 and A11 (empty responses, previous app cache kept, integrity and size caps).   // v79: audit B13c-3d (repository errors, progress and success messages, pull request title and body).   // v78: audit B13c-3c (repository dialog labels, placeholders and hints).   // v77: audit B13c-3b (Gist hints, buttons, progress and errors).   // v76: audit B13c-3a (Gist dialog labels and GitHub dialog titles).   // v75: audit B13c-2b-2b-2 (GitHub connected line, connect and API errors).   // v74: audit B13c-2b-2b-1 (GitHub sign-in hints, offline and not-connected texts).   // v73: audit B13c-2b-2a (GitHub warnings and message labels).   // v72: audit B13c-2b-1 (GitHub Connect dialog labels and toasts).   // v71: audit B13c-2a (GitHub Settings texts and needs-internet label).   // v70: audit B13c-1 (example titles in all languages).   // v69: audit B13a and C7 (language links, sub-folder paths, data checks).   // v68: audit B12 (run time limit, state between runs, Ruby spare VM, C++ end of input).   // v67: audit B10 (load caps, save failures shown, access code per session) and B11 (shared tabs sync only with consent, version byte cap, safer relink).   // v66: audit part 6 (B7 npm preload in safe mode, B8 gist and GitHub fixes).   // v65: audit part 5 (lesson starter, C++ return, tab limit, share link, 404, download sizes).   // v64: audit part 4b-2b (lessons in the other 15 interface languages).   // v63: audit part 4b-2 (settings tooltips translated; Arabic, Persian and Spanish lessons).   // v62: audit part 4b-1 (right-to-left order, full redraw on language change).   // v61: audit part 4 (dead server languages marked, Input box end-of-input, backup keeps and restores everything).   // v60: audit part 2 (worker messages checked, one egress rule for shared code, live host proof).   // v59: live session tabs run in safe mode until trusted.   // v58: phone header: More button shows every button; Run, Debug, Stop stay on one row.   // v57: autocomplete no longer crashes on names with regex characters (CRONOFF-1).   // v56: index.html split into style.css, runners.js, layout.js and app.js (Part 7i batch 3).   // v55: Live close and time limit, view-only guests, host rejoin (Part 7i batch 2).   // v54: backup file, Live sync state and typing lock (Part 7i batch 1).   // v53: streak, daily challenge, score, learning path, friends (Part 7h).   // v52: Hebrew lessons and challenges, lesson checks, meta and icons (Part 7g).   // v51: header, touch targets, contrast, tabs, Escape, typing-stop switch, settings checks (Part 7f).   // v50: less work while typing, printing and idle (Part 7e batch 3).   // v49: offline, update and ready-for-offline indicators (Part 7e batch 2).   // v48: small install, the rest downloads after the page asks; network timeout; vendor cache named by version (Part 7e batch 1).   // v47: safe mode for shared code (Part 7d batch 4b).   // v46: share links (Part 7d batch 4a).   // v45: tabs (Part 7d batch 3).   // v44: runtimes (Part 7d batch 2).   // v43: run, output and input fixes (Part 7d batch 1).   // v42: debugger, formatter, shortcut and history messages translated.   // v41: folder notes, run output and status bar lines translated.   // v40: more file dialogs and folder terminal notes translated.   // v39: file dialogs and sidebar mode text translated.   // v38: folder permission, sidebar mode and tab messages translated.   // v37: more folder messages translated.   // v36: folder new/delete dialogs translated.   // v35: About page in all 19 non-English languages.   // v34: translated About page (/i18n/about-*.json).   // v33: more translated buttons.   // v32: languages and right-to-left.   // v31: live fixes; /collab-lib.js is no longer precached (saved only once Live is used).   // v30: fixes (lessons, saving, output cap, live size cap, HTML preview).   // v29: live pair coding (/collab.js and /collab-lib.js, fetched network-first like github.js and saved for offline use; the 670 KB library is only loaded when a live session starts).   // v28: interface languages (/i18n.js and /i18n/*.json, 20 languages; they are small, fetched network-first like index.html, and saved for offline use).   // v27: tests, challenges and lessons (/challenges.json, /challenges.en.json, /lessons.json, /lessons.en.json; translations will be added as challenges.LANG.json and lessons.LANG.json).   // v26: Format button + search and replace (vendor/prettier, sqlformatter, ruff; the 11 MB ruff wasm is saved when Python is first formatted).   // v25: examples gallery (/examples.json).   // v24: templates, search all tabs, time limit, run time, clickable lines.   // v23 (Phase 12): split-pane layout engine is inline in index.html (no new files). // v21 (regression pass): VENDOR_CORE precache fixed (full URLs).    // v20 (Phase 11): step debugger, acorn added. v19 (Phase 10): smart completion. Its code is inline in index.html; the two engines are NOT in any precache list (every user would pay for them): Jedi (/vendor/jedi/, about 5 MB, loaded only when "Python smart completion" is on) is saved in its own cache JEDI_CACHE, the TypeScript service (/vendor/typescript/, about 4 MB) in TS_CACHE, both the first time they are used. v18 (Phase 9): GitHub (Gist + repository push) lives in the new /github.js, listed in OPTIONAL below and fetched network-first; its dialog and the Settings section are inline in index.html. v17 (Phase 8): autosave, sync and history are inline in index.html; the only changed vendor file is /vendor/codemirror/cm.js (now with the merge view for the History panel), listed in OPTIONAL below and fetched network-first. v16 (Phase 7): share links (dialog, codec, viewer) are inline in index.html
const PYO_VERSION = "0.26.4";   // pinned: same as PYODIDE in local-server/get-vendor.js and PYODIDE_VERSION in index.html
// New cache names on purpose: they drop any broken Pyodide copy an older worker may have saved.
const PYO_CACHE = "cronoff-pyodide-" + PYO_VERSION + "-v4";
const LIB_CACHE = "cronoff-libs-v1";
// The runtimes served from this site. The cache name carries their versions, so a new version can never be served an old saved file.
// tests/offline-7e.mjs fails if these do not match vendor/manifest.json and the committed vendor files.
const SQL_VERSION = "1.14.2";
const LUA_VERSION = "1.16.0";
const VENDOR_HASH = "29c28b6269";   // prettier, sqlformatter, ruff, fonts, acorn
const VENDOR_CACHE = "cronoff-vendor-py" + PYO_VERSION + "-sql" + SQL_VERSION + "-lua" + LUA_VERSION + "-" + VENDOR_HASH;
const OLD_VENDOR_CACHE = "cronoff-vendor-v4";   // same files: moved over once, not downloaded again
const NET_TIMEOUT = 4000;   // ms before a saved package is used instead of a slow network
const OWN_TIMEOUT = 800;    // the same for this site's own files
// Phase 2 (packages): npm modules from esm.sh, and Python packages (PyPI metadata + wheels) so they work offline after the first use.
const ESM_ORIGIN = "https://esm.sh";
const ESM_CACHE = "cronoff-esm-v1";          // the Packages window "Forget saved modules" button deletes this name
const PKG_CACHE = "cronoff-pkgs-v1";
// Phase 10: optional engines, each in its own cache so they can be dropped alone. The Settings toggle "Python smart completion" deletes JEDI_CACHE when switched off.
const JEDI_CACHE = "cronoff-jedi-v1";
const TS_CACHE = "cronoff-ts-v1";
const PYPI_JSON_ORIGIN = "https://pypi.org";
const PYPI_FILES_ORIGIN = "https://files.pythonhosted.org";
const VENDOR_CORE = ["/vendor/pyodide/pyodide.js", "/vendor/pyodide/pyodide.asm.js", "/vendor/pyodide/pyodide.asm.wasm", "/vendor/pyodide/python_stdlib.zip", "/vendor/pyodide/pyodide-lock.json",
  "/vendor/sqljs/sql-wasm.js", "/vendor/sqljs/sql-wasm.wasm", "/vendor/wasmoon/index.js", "/vendor/wasmoon/glue.wasm",
  "/vendor/acorn/acorn.js", "/vendor/prettier/standalone.js", "/vendor/prettier/babel.js", "/vendor/prettier/estree.js", "/vendor/prettier/html.js", "/vendor/prettier/postcss.js", "/vendor/sqlformatter/sql-formatter.min.js", "/vendor/ruff/ruff_wasm.js"];
// Phase 3: editor fonts (committed in vendor/fonts). Saved ahead of time so every font choice works offline. Filenames never change, so they stay in VENDOR_CACHE.
const FONTS = ["/vendor/fonts/jetbrains-mono-latin-wght-normal.woff2", "/vendor/fonts/fira-code-latin-wght-normal.woff2", "/vendor/fonts/cascadia-code-latin-wght-normal.woff2"];
const CDN_ORIGIN = "https://cdn.jsdelivr.net";
const PYO_PATH = "/pyodide/v" + PYO_VERSION + "/full/";
const PYO_BASE = CDN_ORIGIN + PYO_PATH;

// Other languages. Keep these versions in sync with SQL_BASE / LUA_BASE in index.html.
// Ruby (ruby+stdlib.wasm, about 30 MB) is not pre-cached: it is saved the first time Ruby is used.
const LIB_PATHS = ["/npm/sql.js@1.14.2/dist/", "/npm/wasmoon@1.16.0/dist/", "/npm/@ruby/3.4-wasm-wasi@2.8.1/dist/"];
const LIBS = [
  CDN_ORIGIN + "/npm/sql.js@1.14.2/dist/sql-wasm.js",
  CDN_ORIGIN + "/npm/sql.js@1.14.2/dist/sql-wasm.wasm",
  CDN_ORIGIN + "/npm/wasmoon@1.16.0/dist/index.js",
  CDN_ORIGIN + "/npm/wasmoon@1.16.0/dist/glue.wasm",
  CDN_ORIGIN + "/npm/@ruby/3.4-wasm-wasi@2.8.1/dist/browser.umd.js",
];

// micropip + packaging come from the Pyodide CDN (see pyodide-lock.json). Kept ready so Packages works offline. Same version as PYO_VERSION.
const PYO_EXTRA = ["micropip-0.6.0-py3-none-any.whl", "packaging-23.2-py3-none-any.whl"].map((f) => PYO_BASE + f);

const CORE = [
  "pyodide.js",
  "pyodide.asm.js",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
].map((f) => PYO_BASE + f);

// /vendor/codemirror/cm.js is the editor (Phase 1); since Phase 5 it also holds the Vim and Emacs keymaps, and since Phase 8 the side-by-side merge view of the History panel (one file, nothing else to precache). /api/ (tabs and versions) is never cached: offline, changes wait in IndexedDB and are sent when the connection returns. It is our own committed file, so it is fetched network-first like index.html (see the fetch handler) and kept here for offline use.
const OPTIONAL = ["/stats.js", "/github.js", "/progress.js", "/backup.js", "/collab.js", "/manifest.json", "/jscpp.js", "/ts.js", "/scheme.js", "/prolog.js", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/about.html", "/privacy.html", "/privacy.js", "/python-runner.html", "/examples.json", "/challenges.json", "/challenges.en.json", "/challenges.he.json", "/lessons.he.json", "/lessons.ar.json", "/lessons.fa.json", "/lessons.es.json", "/lessons.fr.json", "/lessons.de.json", "/lessons.it.json", "/lessons.pt.json", "/lessons.nl.json", "/lessons.pl.json", "/lessons.ru.json", "/lessons.uk.json", "/lessons.tr.json", "/lessons.hi.json", "/lessons.id.json", "/lessons.vi.json", "/lessons.zh.json", "/lessons.ja.json", "/lessons.ko.json", "/apple-touch-icon.png", "/lessons.json", "/lessons.en.json", "/i18n.js", "/i18n/en.json", "/i18n/he.json", "/i18n/ar.json", "/i18n/fa.json", "/i18n/es.json", "/i18n/fr.json", "/i18n/de.json", "/i18n/it.json", "/i18n/pt.json", "/i18n/nl.json", "/i18n/pl.json", "/i18n/ru.json", "/i18n/uk.json", "/i18n/tr.json", "/i18n/hi.json", "/i18n/id.json", "/i18n/vi.json", "/i18n/zh.json", "/i18n/ja.json", "/i18n/ko.json", "/i18n/about-he.json", "/i18n/about-ar.json", "/i18n/about-es.json", "/i18n/about-fa.json", "/i18n/about-fr.json", "/i18n/about-de.json", "/i18n/about-it.json", "/i18n/about-pt.json", "/i18n/about-nl.json", "/i18n/about-pl.json", "/i18n/about-ru.json", "/i18n/about-uk.json", "/i18n/about-tr.json", "/i18n/about-hi.json", "/i18n/about-id.json", "/i18n/about-vi.json", "/i18n/about-zh.json", "/i18n/about-ja.json", "/i18n/about-ko.json"];

// CDN fallback files of one fixed version: the browser refuses a download that does not match (npm package files; wheel hashes from pyodide-lock.json).
const SRI = {
  [CDN_ORIGIN + "/npm/sql.js@1.14.2/dist/sql-wasm.js"]: "sha384-7Zym2PlgXfg8ap8cqJUwlZrLl+VEwt0NVbzYfhH28IWLnSpAgQOnSCY2+EXo5MtM",
  [CDN_ORIGIN + "/npm/sql.js@1.14.2/dist/sql-wasm.wasm"]: "sha384-x0YkuPkDHnKTZcB1JO4eb6j5+eU36aka+jBA6tOKTFaTz98b9V7fPT0QgZ9qyQW2",
  [CDN_ORIGIN + "/npm/wasmoon@1.16.0/dist/index.js"]: "sha384-5L/cu3YcvA5cVntTMFaEw24CrZg2ka3UYPm+hXLjp3jKXUSROddLvOhoBky9PtwG",
  [CDN_ORIGIN + "/npm/wasmoon@1.16.0/dist/glue.wasm"]: "sha384-txHgNrBRsW+tcBOWQ42NC3sHL0NyMefsw2VSSB2jZUnQ02jMHmPAxS0cPzDbEjQ/",
  [CDN_ORIGIN + "/npm/@ruby/3.4-wasm-wasi@2.8.1/dist/browser.umd.js"]: "sha384-LBf+VE14CMkeDIrg4tNKy8PQyxeRelJ1kSZdrd7Tbl/5BoytQNjEZxXOTofU4lJh",
  [CDN_ORIGIN + "/npm/@ruby/3.4-wasm-wasi@2.8.1/dist/ruby+stdlib.wasm"]: "sha384-vaY+jdhDu8/WtV8oCFHPTwXhG+Ubk+OyplnuYKe8KoyULO8bydngNzZGH2eEcxGP",
  [CDN_ORIGIN + "/pyodide/v0.26.4/full/pyodide.js"]: "sha384-i3R37b3tF+HWudsUf1VSEOY2YxwSNMqY8DQa9Z0O3xh+NkJ9o+yjcGyIi5huj+nB",
  [CDN_ORIGIN + "/pyodide/v0.26.4/full/pyodide.asm.js"]: "sha384-yZKhBBiP0ZceJh1RKKbMUfptsNLc0SyfFA4nZmJysRCsIJg0eYjy5Bonr0NN9U3X",
  [CDN_ORIGIN + "/pyodide/v0.26.4/full/pyodide.asm.wasm"]: "sha384-UPLqVXovAmYvDGP3QsAICvyhkugIB8nhuGo3wgsxZD7DlcFDUSpYlRUfpwfq87uX",
  [CDN_ORIGIN + "/pyodide/v0.26.4/full/python_stdlib.zip"]: "sha384-PawoekFvzx+5AUUlZ8VtwwUSpml23vie0wrGq/euGJEkRjl0FXWCXytybeVgbK5c",
  [CDN_ORIGIN + "/pyodide/v0.26.4/full/pyodide-lock.json"]: "sha384-N3VHChchW0Cig+dw+pboPe9oVagcHuwzNGe4VFUqwaMPrEe/ewVorZ58G5lGQxHc",
  [CDN_ORIGIN + "/pyodide/v0.28.0/full/pyodide.js"]: "sha384-aD6ek5pFVnSSMGK0qubk9ZJdMYGjPs8F6jdJaDJiyZbTcH9jLWR4LJNJ7yY430qI",
  [CDN_ORIGIN + "/pyodide/v0.28.0/full/pyodide.asm.js"]: "sha384-RfvYZpzCf9SYKIZNBuw21RuXYZNMBD6Ii2mPEzEKzYc2JmITmyCcpyW/EswXw0de",
  [CDN_ORIGIN + "/pyodide/v0.28.0/full/pyodide.asm.wasm"]: "sha384-nmltu7flheCw5NzKFX44e8BEt8XM61Av/mLIbzbS4aOf2COxsQxE2u75buNoSrVg",
  [CDN_ORIGIN + "/pyodide/v0.28.0/full/python_stdlib.zip"]: "sha384-4I7VS5rLifhHXDjV2LgkRuzn0jm/4huPn85wbVzDDQsgiVO7MPcb4mBdsehIhBHx",
  [CDN_ORIGIN + "/pyodide/v0.28.0/full/pyodide-lock.json"]: "sha384-2t7FpZqshEP49Av2AHAvKgiBBKi4lIjL2MqLocHFbE+bqa7/KYAhcqVPtO37bir1",
  [PYO_BASE + "micropip-0.6.0-py3-none-any.whl"]: "sha256-2XwMAXSN28UqGZRMameIxqiWntExWMBrxjxusCd5zZg=",
  [PYO_BASE + "packaging-23.2-py3-none-any.whl"]: "sha256-PDD+ZomjVSDyBA9JY+ro299qqo4yZnShO8o/EVFMZ0o=",
};
const cors = (url) => (SRI[url] ? { mode: "cors", credentials: "omit", integrity: SRI[url] } : { mode: "cors", credentials: "omit" });
// Saved packages are capped: past this many files the ones saved longest ago are dropped.
const CAPS = { [ESM_CACHE]: 800, [PKG_CACHE]: 200 };
const trimming = {};
function trim(name, cache) {
  if (!trimming[name]) trimming[name] = cache.keys()
    .then((keys) => Promise.all(keys.slice(0, Math.max(0, keys.length - CAPS[name])).map((k) => cache.delete(k))))
    .finally(() => { delete trimming[name]; });
  return trimming[name];
}

// Only save a response that is really the file: 200, not a web page (SPA/404 page), right type for .wasm, whole body.
function good(res, url) {
  if (!res || res.status !== 200 || res.type === "opaque") return false;
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (ct.indexOf("text/html") >= 0 && !/\.html?$|\/$/.test(new URL(url).pathname)) return false;
  if (/\.wasm$/.test(new URL(url).pathname) && ct && ct.indexOf("wasm") < 0 && ct.indexOf("octet-stream") < 0) return false;
  return true;
}
// Re-wrap a response with the headers that keep the page cross-origin isolated.
function isolate(res) {
  if (!res || res.status < 200) return res; // opaque / opaqueredirect: cannot be rewrapped
  const h = new Headers(res.headers);
  h.delete("content-encoding");
  h.delete("content-length");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "cross-origin");
  const ct = (h.get("content-type") || "").toLowerCase();
  if (res.url && /\.wasm(\?|$)/.test(res.url) && ct.indexOf("wasm") < 0) h.set("Content-Type", "application/wasm");
  const empty = res.status === 204 || res.status === 205 || res.status === 304;   // these may not have a body
  return new Response(empty ? null : res.body, { status: res.status, statusText: res.statusText, headers: h });
}

// The parts of index.html. The ?v= number is the APP_CACHE number and must change with it in index.html too (tests/static.mjs checks),
// so a new index.html is never run with an older saved part.
const SPLIT = ["/style.css", "/runners.js", "/layout.js", "/app.js", "/vendor/codemirror/cm.js"].map((p) => p + "?v=93");

// Install saves only what is needed to open the editor. Everything else is downloaded by warm(), after the page is up.
const SHELL = ["/", ...SPLIT, "/safe-worker.js", "/i18n.js", "/stats.js", "/i18n/en.json", "/github.js", "/manifest.json", "/icon-192.png", "/examples.json"];

// Save one file unless it is already there. Returns false if it could not be saved.
async function save(cache, url, init) {
  try {
    if (await cache.match(url)) return true;
    const r = await fetch(url, SRI[url] ? { ...init, integrity: SRI[url] } : init);
    if (!good(r, url)) return false;
    await cache.put(url, r);
    return true;
  } catch (err) { return false; }
}
const full = (path) => new URL(path, self.location.origin).href;   // good() needs a full URL
const RELOAD = { cache: "reload" };
const CORS = { mode: "cors", credentials: "omit" };

// Files an older version had saved: fetched again during install, so an update never loses offline files.
async function savedBefore() {
  const had = new Set();
  for (const k of await caches.keys()) {
    if (k === APP_CACHE || !k.startsWith("cronoff-app-")) continue;
    for (const rq of await (await caches.open(k)).keys()) had.add(new URL(rq.url).pathname);
  }
  return OPTIONAL.filter((u) => had.has(u));
}
async function moveVendor() {
  if (!(await caches.has(OLD_VENDOR_CACHE))) return;
  const from = await caches.open(OLD_VENDOR_CACHE);
  const to = await caches.open(VENDOR_CACHE);
  for (const rq of await from.keys()) await to.put(rq, await from.match(rq));
  await caches.delete(OLD_VENDOR_CACHE);
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    (async () => {
      // Nothing below may stop the worker from installing: a missing or blocked file is simply fetched when it is first used.
      await moveVendor().catch(() => {});
      const app = await caches.open(APP_CACHE);
      const mine = (self.navigator.languages || []).map((l) => "/i18n/" + l.slice(0, 2).toLowerCase() + ".json").filter((u) => OPTIONAL.includes(u));
      const list = [...new Set(SHELL.concat(mine, await savedBefore()))];
      await Promise.allSettled(list.map((u) => save(app, full(u), RELOAD)));
    })()
  );
});

// Downloaded after the page is up. By default: the app in the visitor's language plus Python. Everything else is saved on first use,
// or all at once when the visitor asks for it (all: true). Already saved files are skipped, so it resumes where it stopped.
const RUNTIMES = ["/jscpp.js", "/ts.js", "/scheme.js", "/prolog.js"];
const LANG_FILE = /^\/(?:i18n\/(?:about-)?|lessons\.|challenges\.)([a-z]{2})\.json$/;
const inBase = (p, langs) => { const m = LANG_FILE.exec(p); return m ? m[1] === "en" || langs.includes(m[1]) : !RUNTIMES.includes(p); };
async function warmAll(all, langs) {
  let ok = true;
  const note = (v) => { if (!v) ok = false; };
  const vendor = await caches.open(VENDOR_CACHE);
  const app = await caches.open(APP_CACHE);
  const files = SPLIT.concat(all ? OPTIONAL : OPTIONAL.filter((p) => inBase(p, langs)));
  const runtimes = all ? VENDOR_CORE : VENDOR_CORE.filter((p) => /\/(pyodide|acorn)\//.test(p));
  // One at a time for the big runtimes would be slow; small groups run together, fonts and app files first.
  (await Promise.all(FONTS.map((p) => save(vendor, full(p), RELOAD)))).forEach(note);
  (await Promise.all(files.map((p) => save(app, full(p), RELOAD)))).forEach(note);
  (await Promise.all(runtimes.map((p) => save(vendor, full(p), RELOAD)))).forEach(note);
  const pyo = await caches.open(PYO_CACHE);
  // Only if the copies on this site are not there: keep the public CDN copy of Python for offline use.
  if (!(await vendor.match(full(VENDOR_CORE[2])))) (await Promise.all(CORE.map((u) => save(pyo, u, CORS)))).forEach(note);
  await Promise.all(PYO_EXTRA.map((u) => save(pyo, u, CORS)));
  if (all) {
    const lib = await caches.open(LIB_CACHE);
    const haveSql = await vendor.match(full("/vendor/sqljs/sql-wasm.js"));
    await Promise.all(LIBS.filter((u) => !(haveSql && /sql\.js|wasmoon/.test(u))).map((u) => save(lib, u, CORS)));
  }
  return ok;
}
let queue = Promise.resolve();   // one download at a time: a later request (more languages, or all) runs after the first
function warm(all, langs) {
  const next = queue.then(() => warmAll(all, langs));
  queue = next.catch(() => {});
  return next;
}
self.addEventListener("message", (e) => {
  if (!e.data || e.data.type !== "cronoff-warm") return;
  const all = e.data.all === true;
  const langs = Array.isArray(e.data.langs) ? e.data.langs : [];
  e.waitUntil(warm(all, langs).then((ok) => { if (e.source) e.source.postMessage({ type: "cronoff-warm-done", ok, all }); }));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      // The app cache of the version before this one stays, so a tab still open on it keeps its own files.
      const ver = (k) => Number((/^cronoff-app-v(\d+)$/.exec(k) || [])[1] || 0);
      const names = await caches.keys();
      const previous = names.filter((k) => ver(k) && ver(k) < ver(APP_CACHE)).sort((a, b) => ver(b) - ver(a))[0];
      for (const k of names) {
        if (k.startsWith("cronoff-") && k !== previous && k !== APP_CACHE && k !== PYO_CACHE && k !== LIB_CACHE && k !== VENDOR_CACHE && k !== ESM_CACHE && k !== PKG_CACHE && k !== JEDI_CACHE && k !== TS_CACHE) await caches.delete(k);
      }
      await self.clients.claim();
    })()
  );
});

// Save a copy without delaying the answer; waitUntil keeps the worker alive until it is written.
function keep(e, cache, key, res) {
  e.waitUntil(cache.put(key, res.clone()).catch(() => {}));
}

// Own files: a saved ?v= file never changes, so it is used at once. The rest is network first (so GitHub updates show up),
// with the saved copy when offline, on a server error, or after OWN_TIMEOUT.
async function networkFirst(e) {
  const req = e.request;
  const cache = await caches.open(APP_CACHE);
  if (new URL(req.url).searchParams.has("v")) {
    const exact = (await cache.match(req)) || (await caches.match(req));
    if (exact) return isolate(exact);
  }
  const hit =
    (await cache.match(req, { ignoreSearch: !new URL(req.url).searchParams.has("v") })) ||
    (req.mode === "navigate" ? await cache.match("/") : undefined) ||
    (new URL(req.url).searchParams.has("v") ? await caches.match(req) : undefined);   // an older tab asking for its own part
  const net = fetch(req).then((res) => {
    if (res.ok) keep(e, cache, req, res);
    return res;
  });
  e.waitUntil(net.catch(() => {}));   // a late answer still refreshes the saved copy
  try {
    if (!hit) return isolate(await net);
    const res = await Promise.race([net, new Promise((done) => setTimeout(done, OWN_TIMEOUT))]);
    return isolate(res && res.status < 500 ? res : hit);
  } catch (err) {
    if (hit) return isolate(hit);
    return new Response("Offline and not cached yet.", {
      status: 503,
      headers: { "Content-Type": "text/plain" },
    });
  }
}

// CDN files (Pyodide + packages like numpy, sql.js, wasmoon): cache first, save anything new that gets fetched.
async function cdnCacheFirst(cacheName, e) {
  const req = e.request;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req.url);
  if (hit && good(hit, req.url)) return isolate(hit);
  if (hit) await cache.delete(req.url);
  const res = await fetch(req.url, cors(req.url));
  if (good(res, req.url)) keep(e, cache, req.url, res);
  return isolate(res);
}

// Fixed versions never change (lodash@4.17.21, /v135/...): cache first. Everything else (lodash, lodash@4): the network first so updates arrive, the saved copy when offline or slow.
async function fetchSaved(cacheName, e, immutable, key) {
  const req = e.request;
  key = key || req.url;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(key);
  if (hit && immutable && good(hit, req.url)) return isolate(hit);
  try {
    const res = await fetch(req.url, { mode: "cors", credentials: "omit", signal: hit && AbortSignal.timeout ? AbortSignal.timeout(NET_TIMEOUT) : undefined });
    if (good(res, req.url)) {
      keep(e, cache, key, res);
      if (CAPS[cacheName]) e.waitUntil(trim(cacheName, cache).catch(() => {}));
      return isolate(res);
    }
    if (hit && good(hit, req.url)) return isolate(hit);   // the server answered with an error page: keep using the saved copy
    return isolate(res);
  } catch (err) {
    if (hit && good(hit, req.url)) return isolate(hit);
    return new Response("Offline and not saved yet: " + req.url, { status: 503, headers: { "Content-Type": "text/plain", "Cross-Origin-Resource-Policy": "cross-origin" } });
  }
}
const esmPinned = (u) => /@\d+\.\d+\.\d+/.test(u.pathname) || /^\/(v\d+|stable)\//.test(u.pathname);

// Runtime files from this site: cache first (they never change for a given version), save what was fetched.
async function vendorCacheFirst(e, cacheName) {
  const req = e.request;
  const cache = await caches.open(cacheName || VENDOR_CACHE);
  const hit = await cache.match(req.url);
  if (hit && good(hit, req.url)) return isolate(hit);
  if (hit) await cache.delete(req.url);
  const res = await fetch(req.url, { cache: "no-cache" });
  if (good(res, req.url)) keep(e, cache, req.url, res);
  return isolate(res);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.searchParams.has("nosw")) return;     // asked to bypass the service worker (used to double-check Pyodide files)
  // Phase 9: api.github.com, gist.githubusercontent.com and github.com are not listed below on purpose: GitHub answers (and the token that goes with them) are never cached by this worker.
  if (url.origin === self.location.origin) {
    // /api/ is never cached: log in state, saved tabs and counters must always come from the server.
    if (url.pathname === "/sw.js" || url.pathname.startsWith("/_vercel") || url.pathname.startsWith("/api/")) return;
    e.respondWith(url.pathname.startsWith("/vendor/jedi/") ? vendorCacheFirst(e, JEDI_CACHE) : url.pathname.startsWith("/vendor/typescript/") ? vendorCacheFirst(e, TS_CACHE) : url.pathname.startsWith("/vendor/") && !url.pathname.startsWith("/vendor/codemirror/") ? vendorCacheFirst(e) : networkFirst(e));
  } else if (url.origin === ESM_ORIGIN) {
    e.respondWith(fetchSaved(ESM_CACHE, e, esmPinned(url)));
  } else if (url.origin === PYPI_JSON_ORIGIN && /^\/(simple\/[^/]+\/?|pypi\/[^/]+(\/[^/]+)?\/json)$/.test(url.pathname)) {
    // micropip reads the "simple" index (JSON or HTML, chosen by the Accept header: saved apart) or the older /pypi/NAME/json.
    e.respondWith(fetchSaved(PKG_CACHE, e, false, req.url + (req.url.indexOf("?") < 0 ? "?" : "&") + "cronoff-accept=" + (/json/i.test(req.headers.get("accept") || "") ? "json" : "other")));
  } else if (url.origin === PYPI_FILES_ORIGIN && /\.(whl|whl\.metadata|tar\.gz|zip)$/.test(url.pathname)) {
    e.respondWith(fetchSaved(PKG_CACHE, e, true));
  } else if (url.origin === CDN_ORIGIN && url.pathname.startsWith(PYO_PATH)) {
    e.respondWith(cdnCacheFirst(PYO_CACHE, e));
  } else if (url.origin === CDN_ORIGIN && LIB_PATHS.some((p) => url.pathname.startsWith(p))) {
    e.respondWith(cdnCacheFirst(LIB_CACHE, e));
  }
});
