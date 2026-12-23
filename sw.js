/* Cronoff (made by yehon106) service worker: offline support + COOP/COEP headers (needed for SharedArrayBuffer) */
const APP_CACHE = "cronoff-app-v47";  // v47: safe mode for shared code (Part 7d batch 4b).   // v46: share links (Part 7d batch 4a).   // v45: tabs (Part 7d batch 3).   // v44: runtimes (Part 7d batch 2).   // v43: run, output and input fixes (Part 7d batch 1).   // v42: debugger, formatter, shortcut and history messages translated.   // v41: folder notes, run output and status bar lines translated.   // v40: more file dialogs and folder terminal notes translated.   // v39: file dialogs and sidebar mode text translated.   // v38: folder permission, sidebar mode and tab messages translated.   // v37: more folder messages translated.   // v36: folder new/delete dialogs translated.   // v35: About page in all 19 non-English languages.   // v34: translated About page (/i18n/about-*.json).   // v33: more translated buttons.   // v32: languages and right-to-left.   // v31: live fixes; /collab-lib.js is no longer precached (saved only once Live is used).   // v30: fixes (lessons, saving, output cap, live size cap, HTML preview).   // v29: live pair coding (/collab.js and /collab-lib.js, fetched network-first like github.js and saved for offline use; the 670 KB library is only loaded when a live session starts).   // v28: interface languages (/i18n.js and /i18n/*.json, 20 languages; they are small, fetched network-first like index.html, and saved for offline use).   // v27: tests, challenges and lessons (/challenges.json, /challenges.en.json, /lessons.json, /lessons.en.json; translations will be added as challenges.LANG.json and lessons.LANG.json).   // v26: Format button + search and replace (vendor/prettier, sqlformatter, ruff; the 11 MB ruff wasm is saved when Python is first formatted).   // v25: examples gallery (/examples.json).   // v24: templates, search all tabs, time limit, run time, clickable lines.   // v23 (Phase 12): split-pane layout engine is inline in index.html (no new files). // v21 (regression pass): VENDOR_CORE precache fixed (full URLs).    // v20 (Phase 11): step debugger, acorn added. v19 (Phase 10): smart completion. Its code is inline in index.html; the two engines are NOT in any precache list (every user would pay for them): Jedi (/vendor/jedi/, about 5 MB, loaded only when "Python smart completion" is on) is saved in its own cache JEDI_CACHE, the TypeScript service (/vendor/typescript/, about 4 MB) in TS_CACHE, both the first time they are used. v18 (Phase 9): GitHub (Gist + repository push) lives in the new /github.js, listed in OPTIONAL below and fetched network-first; its dialog and the Settings section are inline in index.html. v17 (Phase 8): autosave, sync and history are inline in index.html; the only changed vendor file is /vendor/codemirror/cm.js (now with the merge view for the History panel), listed in OPTIONAL below and fetched network-first. v16 (Phase 7): share links (dialog, codec, viewer) are inline in index.html
const PYO_VERSION = "0.26.4";   // pinned: same as PYODIDE in local-server/get-vendor.js and PYODIDE_VERSION in index.html
// New cache names on purpose: they drop any broken Pyodide copy an older worker may have saved.
const PYO_CACHE = "cronoff-pyodide-" + PYO_VERSION + "-v4";
const LIB_CACHE = "cronoff-libs-v1";
// The runtimes served from this site (filled in at deploy time by local-server/get-vendor.js). Bump the v-number when their versions change.
const VENDOR_CACHE = "cronoff-vendor-v4";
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
  "/vendor/prettier/standalone.js", "/vendor/prettier/babel.js", "/vendor/prettier/estree.js", "/vendor/prettier/html.js", "/vendor/prettier/postcss.js", "/vendor/sqlformatter/sql-formatter.min.js", "/vendor/ruff/ruff_wasm.js"];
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
const OPTIONAL = ["/index.html", "/vendor/codemirror/cm.js", "/vendor/acorn/acorn.js", "/github.js", "/collab.js", "/manifest.json", "/jscpp.js", "/ts.js", "/scheme.js", "/prolog.js", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/about.html", "/python-runner.html", "/examples.json", "/challenges.json", "/challenges.en.json", "/lessons.json", "/lessons.en.json", "/i18n.js", "/i18n/en.json", "/i18n/he.json", "/i18n/ar.json", "/i18n/fa.json", "/i18n/es.json", "/i18n/fr.json", "/i18n/de.json", "/i18n/it.json", "/i18n/pt.json", "/i18n/nl.json", "/i18n/pl.json", "/i18n/ru.json", "/i18n/uk.json", "/i18n/tr.json", "/i18n/hi.json", "/i18n/id.json", "/i18n/vi.json", "/i18n/zh.json", "/i18n/ja.json", "/i18n/ko.json", "/i18n/about-he.json", "/i18n/about-ar.json", "/i18n/about-es.json", "/i18n/about-fa.json", "/i18n/about-fr.json", "/i18n/about-de.json", "/i18n/about-it.json", "/i18n/about-pt.json", "/i18n/about-nl.json", "/i18n/about-pl.json", "/i18n/about-ru.json", "/i18n/about-uk.json", "/i18n/about-tr.json", "/i18n/about-hi.json", "/i18n/about-id.json", "/i18n/about-vi.json", "/i18n/about-zh.json", "/i18n/about-ja.json", "/i18n/about-ko.json"];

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
  if (!res || res.status === 0) return res; // opaque / opaqueredirect: cannot be rewrapped
  const h = new Headers(res.headers);
  h.delete("content-encoding");
  h.delete("content-length");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "cross-origin");
  const ct = (h.get("content-type") || "").toLowerCase();
  if (res.url && /\.wasm(\?|$)/.test(res.url) && ct.indexOf("wasm") < 0) h.set("Content-Type", "application/wasm");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    (async () => {
      // Nothing below may stop the worker from installing: a missing or blocked file is simply fetched when it is first used.
      const vendor = await caches.open(VENDOR_CACHE);
      // Phase 3: the editor fonts first. They are small, and a slow Python download must not hold them up.
      await Promise.allSettled(
        FONTS.map(async (path) => {
          const u = new URL(path, self.location.origin).href; // good() needs a full URL
          if (await vendor.match(u)) return;
          const r = await fetch(u, { cache: "reload" });
          if (good(r, u)) await vendor.put(u, r);
        })
      );
      await Promise.allSettled(
        VENDOR_CORE.map(async (path) => {
          const u = new URL(path, self.location.origin).href; // good() needs a full URL (a relative one threw and nothing was saved)
          if (await vendor.match(u)) return;
          const r = await fetch(u, { cache: "reload" });
          if (good(r, u)) await vendor.put(u, r);
        })
      );
      // Only if the copies on this site are not there: keep the public CDN copy of Python for offline use.
      if (!(await vendor.match(VENDOR_CORE[2]))) {
        const pyo = await caches.open(PYO_CACHE);
        await Promise.allSettled(
          CORE.map(async (u) => {
            if (await pyo.match(u)) return;
            const r = await fetch(u, { mode: "cors", credentials: "omit" });
            if (good(r, u)) await pyo.put(u, r);
          })
        );
      }
      {
        const pyo = await caches.open(PYO_CACHE);
        await Promise.allSettled(
          PYO_EXTRA.map(async (u) => {
            if (await pyo.match(u)) return;
            const r = await fetch(u, { mode: "cors", credentials: "omit" });
            if (good(r, u)) await pyo.put(u, r);
          })
        );
      }
      const lib = await caches.open(LIB_CACHE);
      await Promise.allSettled(
        LIBS.map(async (u) => {
          if (await lib.match(u)) return;
          if ((await vendor.match(VENDOR_CORE[6])) && /sql\.js|wasmoon/.test(u)) return;   // already have them from this site
          const r = await fetch(u, { mode: "cors", credentials: "omit" });
          if (good(r, u)) await lib.put(u, r);
        })
      );
      const app = await caches.open(APP_CACHE);
      await Promise.allSettled([new Request("/", { cache: "reload" })].concat(OPTIONAL.map((u) => new Request(u, { cache: "reload" }))).map((rq) => app.add(rq)));
    })()
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) {
        if (k !== APP_CACHE && k !== PYO_CACHE && k !== LIB_CACHE && k !== VENDOR_CACHE && k !== ESM_CACHE && k !== PKG_CACHE && k !== JEDI_CACHE && k !== TS_CACHE) await caches.delete(k);
      }
      await self.clients.claim();
    })()
  );
});

// Own files: network first (so GitHub updates show up), cache when offline.
async function networkFirst(req) {
  const cache = await caches.open(APP_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return isolate(res);
  } catch (err) {
    const hit =
      (await cache.match(req, { ignoreSearch: true })) ||
      (req.mode === "navigate" ? await cache.match("/") : undefined);
    if (hit) return isolate(hit);
    return new Response("Offline and not cached yet.", {
      status: 503,
      headers: { "Content-Type": "text/plain" },
    });
  }
}

// CDN files (Pyodide + packages like numpy, sql.js, wasmoon): cache first, save anything new that gets fetched.
async function cdnCacheFirst(cacheName, req) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req.url);
  if (hit && good(hit, req.url)) return isolate(hit);
  if (hit) await cache.delete(req.url);
  const res = await fetch(req.url, { mode: "cors", credentials: "omit" });
  if (good(res, req.url)) cache.put(req.url, res.clone());
  return isolate(res);
}

// Fixed versions never change (lodash@4.17.21, /v135/...): cache first. Everything else (lodash, lodash@4): the network first so updates arrive, the saved copy when offline or slow.
async function fetchSaved(cacheName, req, immutable, key) {
  key = key || req.url;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(key);
  if (hit && immutable && good(hit, req.url)) return isolate(hit);
  try {
    const res = await fetch(req.url, { mode: "cors", credentials: "omit", signal: hit && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined });
    if (good(res, req.url)) { cache.put(key, res.clone()); return isolate(res); }
    if (hit && good(hit, req.url)) return isolate(hit);   // the server answered with an error page: keep using the saved copy
    return isolate(res);
  } catch (err) {
    if (hit && good(hit, req.url)) return isolate(hit);
    return new Response("Offline and not saved yet: " + req.url, { status: 503, headers: { "Content-Type": "text/plain", "Cross-Origin-Resource-Policy": "cross-origin" } });
  }
}
const esmPinned = (u) => /@\d+\.\d+\.\d+/.test(u.pathname) || /^\/(v\d+|stable)\//.test(u.pathname);

// Runtime files from this site: cache first (they never change for a given version), save what was fetched.
async function vendorCacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName || VENDOR_CACHE);
  const hit = await cache.match(req.url);
  if (hit && good(hit, req.url)) return isolate(hit);
  if (hit) await cache.delete(req.url);
  const res = await fetch(req.url, { cache: "no-cache" });
  if (good(res, req.url)) cache.put(req.url, res.clone());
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
    e.respondWith(url.pathname.startsWith("/vendor/jedi/") ? vendorCacheFirst(req, JEDI_CACHE) : url.pathname.startsWith("/vendor/typescript/") ? vendorCacheFirst(req, TS_CACHE) : url.pathname.startsWith("/vendor/") && !url.pathname.startsWith("/vendor/codemirror/") ? vendorCacheFirst(req) : networkFirst(req));
  } else if (url.origin === ESM_ORIGIN) {
    e.respondWith(fetchSaved(ESM_CACHE, req, esmPinned(url)));
  } else if (url.origin === PYPI_JSON_ORIGIN && /^\/(simple\/[^/]+\/?|pypi\/[^/]+(\/[^/]+)?\/json)$/.test(url.pathname)) {
    // micropip reads the "simple" index (JSON or HTML, chosen by the Accept header: saved apart) or the older /pypi/NAME/json.
    e.respondWith(fetchSaved(PKG_CACHE, req, false, req.url + (req.url.indexOf("?") < 0 ? "?" : "&") + "cronoff-accept=" + (/json/i.test(req.headers.get("accept") || "") ? "json" : "other")));
  } else if (url.origin === PYPI_FILES_ORIGIN && /\.(whl|whl\.metadata|tar\.gz|zip)$/.test(url.pathname)) {
    e.respondWith(fetchSaved(PKG_CACHE, req, true));
  } else if (url.origin === CDN_ORIGIN && url.pathname.startsWith(PYO_PATH)) {
    e.respondWith(cdnCacheFirst(PYO_CACHE, req));
  } else if (url.origin === CDN_ORIGIN && LIB_PATHS.some((p) => url.pathname.startsWith(p))) {
    e.respondWith(cdnCacheFirst(LIB_CACHE, req));
  }
});
