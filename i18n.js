/* Cronoff Phase 5: interface languages (made by yehon106)
   - t(key, english, vars): the English text is written at the call site, so the page works even if no language file loads.
   - Static HTML is translated with data-i18n="key" (text), data-i18n-html="key" (text with tags) and data-i18n-title / -placeholder / -aria-label / -alt="key".
   - One JSON file per language in i18n/ next to this script (en.json is the source for translators and for tests/i18n-check.mjs). Missing keys fall back to English.
   - The choice is saved in localStorage "cronoff-lang" ("auto" or no value = the browser language). The last language file is also kept in localStorage "cronoff-lang-cache", so the next start (even offline) has the texts at once and no file has to be read before the page starts.
   - Hebrew, Arabic and Persian switch the page to right-to-left; code, editor and output stay left-to-right (see the Phase 5 CSS in index.html). */
(function () {
  "use strict";
  var LANGS = [
    ["en", "English", "ltr"], ["he", "עברית", "rtl"], ["ar", "العربية", "rtl"], ["fa", "فارسی", "rtl"], ["es", "Español", "ltr"],
    ["fr", "Français", "ltr"], ["de", "Deutsch", "ltr"], ["it", "Italiano", "ltr"], ["pt", "Português", "ltr"], ["nl", "Nederlands", "ltr"],
    ["pl", "Polski", "ltr"], ["ru", "Русский", "ltr"], ["uk", "Українська", "ltr"], ["tr", "Türkçe", "ltr"], ["hi", "हिन्दी", "ltr"],
    ["id", "Bahasa Indonesia", "ltr"], ["vi", "Tiếng Việt", "ltr"], ["zh", "简体中文", "ltr"], ["ja", "日本語", "ltr"], ["ko", "한국어", "ltr"]
  ];
  var KEY = "cronoff-lang";
  var ALIAS = { iw: "he", in: "id" };   // old codes. Unsupported languages are skipped, so the next preference of the browser is used
  var dict = null, enDict = null, cur = "en", choice = "auto", loadId = 0, listeners = [];

  // language files sit next to this script, so a copy of the site in a sub-folder finds them
  var BASE = (document.currentScript && document.currentScript.src) || location.origin + "/";
  function langUrl(c) { return new URL("i18n/" + c + ".json", BASE).href; }
  // /?lang=xx counts for this browser tab only; only the Settings picker saves a language for good
  var LINK_KEY = "cronoff-lang-link";

  function known(code) { for (var i = 0; i < LANGS.length; i++) if (LANGS[i][0] === code) return LANGS[i]; return null; }
  function fromTag(tag) {
    var parts = String(tag || "").toLowerCase().split(/[-_]/), p = parts[0];
    // only Simplified Chinese exists: Traditional Chinese readers get their next preference
    if (p === "zh" && parts.indexOf("hans") < 0 && /^(hant|tw|hk|mo)$/.test(parts[1] || "")) return "";
    p = ALIAS[p] || p;
    return known(p) ? p : "";
  }
  function browserLang() {
    var list = [];
    try { list = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) || []; } catch (e) {}
    for (var i = 0; i < list.length; i++) { var c = fromTag(list[i]); if (c) return c; }
    return "en";
  }
  function saved() { try { return localStorage.getItem(KEY) || "auto"; } catch (e) { return "auto"; } }
  function resolve(c) { return c === "auto" || !known(c) ? browserLang() : c; }

  function fill(s, vars) {
    if (!vars) return s;
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return Object.prototype.hasOwnProperty.call(vars, k) && vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m; });
  }
  // t("sync.offline", "Offline, will sync")   t("folder.opened", "Opened folder {name}", { name: n })
  function t(key, en, vars) {
    if (en !== null && typeof en === "object") { vars = en; en = undefined; }
    var s = dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined;
    if (typeof s !== "string" || s === "") s = typeof en === "string" ? en : key;
    return fill(s, vars);
  }

  /* ----- static HTML ----- */
  function lookup(key, el, original) {
    var s = dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined;
    return typeof s === "string" && s !== "" ? s : original;
  }
  function doText(el, html) {
    var key = el.getAttribute(html ? "data-i18n-html" : "data-i18n");
    if (el.__en === undefined) el.__en = html ? el.innerHTML : el.textContent;
    var now = html ? el.innerHTML : el.textContent;
    if (el.__set !== undefined && now !== el.__set) return;         // the program changed this text itself: leave it alone
    if (el.__set === undefined && !html && enDict && typeof enDict[key] === "string" && now.trim() !== enDict[key].trim()) { el.__set = now; return; }   // already changed before the first translation
    var v = lookup(key, el, el.__en);
    if (html) el.innerHTML = v; else el.textContent = v;
    el.__set = html ? el.innerHTML : el.textContent;
  }
  function doAttrs(el) {
    var attrs = el.attributes, i, names = [];
    for (i = 0; i < attrs.length; i++) if (/^data-i18n-(?!html$)/.test(attrs[i].name)) names.push(attrs[i].name);
    if (!names.length) return;
    if (!el.__enA) { el.__enA = {}; el.__setA = {}; }
    names.forEach(function (n) {
      var at = n.slice(10), key = el.getAttribute(n);
      if (el.__enA[at] === undefined) el.__enA[at] = el.getAttribute(at) || "";
      if (el.__setA[at] !== undefined && el.getAttribute(at) !== el.__setA[at]) return;   // changed by the program
      if (el.__setA[at] === undefined && enDict && typeof enDict[key] === "string" && (el.getAttribute(at) || "").trim() !== enDict[key].trim()) { el.__setA[at] = el.getAttribute(at) || ""; return; }
      var v = lookup(key, el, el.__enA[at]);
      el.setAttribute(at, v); el.__setA[at] = v;
    });
  }
  function apply(root) {
    root = root || document;
    var list, i;
    if (root.nodeType === 1) one(root);
    if (!root.querySelectorAll) return;
    list = root.querySelectorAll("*");
    for (i = 0; i < list.length; i++) if (list[i].hasAttributes()) one(list[i]);
  }
  // Nodes added later: each subtree is walked once, and program output and editor text (never translated) are skipped.
  function applyAdded(muts) {
    var added = new Set();
    for (var i = 0; i < muts.length; i++) for (var j = 0; j < muts[i].addedNodes.length; j++) {
      var n = muts[i].addedNodes[j];
      if (n.nodeType !== 1 || !n.isConnected || (!n.firstElementChild && !n.hasAttributes())) continue;
      if (n.closest("#out, .cm-content")) continue;
      added.add(n);
    }
    added.forEach(function (n) {
      for (var p = n.parentElement; p; p = p.parentElement) if (added.has(p)) return;   // its ancestor covers it
      apply(n);
    });
  }
  function hasI18nAttr(el) { var a = el.attributes; for (var i = 0; i < a.length; i++) if (a[i].name.indexOf("data-i18n-") === 0 && a[i].name !== "data-i18n-html") return true; return false; }
  function one(el) {
    if (el.hasAttribute("data-i18n")) doText(el, false);
    if (el.hasAttribute("data-i18n-html")) doText(el, true);
    if (hasI18nAttr(el)) doAttrs(el);
  }

  /* ----- language file ----- */
  function setDir(code) {
    var r = document.documentElement, l = known(code) || LANGS[0];
    r.setAttribute("lang", code);
    r.setAttribute("dir", l[2]);
  }
  function emit() {
    for (var i = 0; i < listeners.length; i++) { try { listeners[i](cur); } catch (e) {} }
    try { window.dispatchEvent(new CustomEvent("cronoff-lang", { detail: { lang: cur, dir: (known(cur) || LANGS[0])[2] } })); } catch (e) {}
  }
  var CACHE_KEY = "cronoff-lang-cache", hadCache = false;
  function readCache(code) {
    try { var o = JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); if (o && o.code === code && o.dict && typeof o.dict === "object") return o.dict; } catch (e) {}
    return null;
  }
  function writeCache(code, d) { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ code: code, dict: d })); } catch (e) {} }
  // a language file that could not be loaded is said in words on the screen, not only kept in api.error
  function notify() {
    var old = document.getElementById("langError");
    if (old) old.remove();
    if (!api.error || !document.body) return;
    var box = document.createElement("div"), btn = document.createElement("button");
    box.id = "langError"; box.setAttribute("role", "alert"); box.dir = "ltr"; box.textContent = api.error + " ";
    box.style.cssText = "position:fixed;left:8px;right:8px;top:8px;z-index:200;padding:8px 12px;border-radius:8px;background:#8a1f28;color:#fff;font:14px system-ui,sans-serif";
    btn.type = "button"; btn.textContent = "OK"; btn.onclick = function () { box.remove(); };
    box.appendChild(btn); document.body.appendChild(box);
  }
  function load(code) {
    var id = ++loadId;
    if (code === "en") { dict = null; return Promise.resolve(); }
    function get(c) { return fetch(langUrl(c), { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
    var wantEn = enDict ? Promise.resolve(enDict) : get("en").catch(function () { return null; });   // en.json tells us which texts the program has already changed
    return Promise.all([get(code), wantEn]).then(function (r) {
      if (id !== loadId) return;
      if (r[0] && typeof r[0] === "object") { dict = r[0]; writeCache(code, dict); }
      if (r[1] && typeof r[1] === "object") enDict = r[1];
    }).catch(function () { if (id === loadId) api.error = "Could not load the " + code + " language file. " + (dict ? "The saved copy is shown." : "English is shown."); if (!dict) notify(); });
  }
  function use(code) {
    cur = code; api.lang = code; api.error = ""; notify();
    setDir(code);
    dict = code === "en" ? null : readCache(code);
    return load(code).then(function () {
      if (cur !== code) return;
      apply(document); syncPicker(); emit();
    });
  }
  function setLang(c) {
    c = c === "auto" || known(c) ? c : "auto";
    choice = c;
    try { if (c === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, c); } catch (e) {}
    try { sessionStorage.removeItem(LINK_KEY); } catch (e) {}
    try {   // the picker wins over the link, also after a reload
      var u = new URL(location.href);
      if (u.searchParams.has("lang")) { u.searchParams.delete("lang"); history.replaceState(null, "", u); }
    } catch (e) {}
    var code = resolve(c);
    // A full reload redraws every text (shortcuts, themes, panels). While a program, a live session or a folder is open, translate in place.
    if (code === cur || (api.canReload && !api.canReload())) return use(code);
    var file = code === "en" ? Promise.resolve(null) : fetch(langUrl(code), { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    return file.then(function (d) {
      if (choice !== c) return;
      if (d) writeCache(code, d);
      try {
        var panel = document.getElementById("setPanel");
        if (panel && !panel.hidden) sessionStorage.setItem("cronoff-lang-reopen", "1");
      } catch (e) {}
      setTimeout(function () { location.reload(); }, 0);
    }).catch(function () { return use(code); });
  }

  /* ----- the picker in Settings (<select id="langPick">) ----- */
  var picker = null;
  function syncPicker() { if (picker) picker.value = choice; }
  function wirePicker() {
    picker = document.getElementById("langPick");
    if (!picker) return;
    if (!picker.querySelector("option[value=\"auto\"]")) {
      var o = document.createElement("option"); o.value = "auto"; o.setAttribute("data-i18n", "lang.auto"); o.textContent = "Automatic (browser language)"; picker.appendChild(o);
    }
    LANGS.forEach(function (l) {
      if (picker.querySelector("option[value=\"" + l[0] + "\"]")) return;
      var o = document.createElement("option"); o.value = l[0]; o.textContent = l[1]; o.lang = l[0]; picker.appendChild(o);
    });
    picker.addEventListener("change", function () { setLang(picker.value); });
    apply(picker); syncPicker();
  }

  var api = {
    t: t, apply: apply, setLang: setLang, languages: LANGS.map(function (l) { return { code: l[0], name: l[1], dir: l[2] }; }),
    lang: "en", choice: function () { return choice; }, dir: function () { return (known(cur) || LANGS[0])[2]; },
    browserLang: browserLang, onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); }, error: "", ready: null
  };
  window.CronoffI18n = api;
  window.t = t;

  // Start: use the copy saved in localStorage, so every t() call that runs while the page starts already has its text (no waiting for a file, also offline).
  choice = saved();
  // The language pages (about-xx.html) link to /?lang=xx. It only counts while no language was chosen here, and is not saved for good.
  if (choice === "auto") {
    var asked = null;
    try { asked = new URLSearchParams(location.search).get("lang"); } catch (e) {}
    if (known(asked)) { choice = asked; try { sessionStorage.setItem(LINK_KEY, asked); } catch (e) {} }
    else try { var kept = sessionStorage.getItem(LINK_KEY); if (known(kept)) choice = kept; } catch (e) {}
  }
  cur = resolve(choice); api.lang = cur; setDir(cur); dict = cur === "en" ? null : readCache(cur); hadCache = !!dict;
  api.ready = Promise.resolve();
  // Then get the current file (the service worker also keeps it for offline use). First time in a language: reload once, so texts made at startup are translated too.
  function refresh() {
    var code = cur, before = dict ? JSON.stringify(dict) : "";
    return load(code).then(function () {
      if (cur !== code || !dict) return;
      if (!hadCache) {
        var f = "cronoff-lang-once";
        try { if (!sessionStorage.getItem(f)) { sessionStorage.setItem(f, "1"); location.reload(); return; } } catch (e) {}
      }
      if (JSON.stringify(dict) !== before) { apply(document); syncPicker(); emit(); }
    });
  }
  // Open Settings again after a language reload, once every script has wired its buttons.
  window.addEventListener("load", function () {
    try {
      if (!sessionStorage.getItem("cronoff-lang-reopen")) return;
      sessionStorage.removeItem("cronoff-lang-reopen");
      var gear = document.getElementById("gear");
      if (gear) gear.click();
    } catch (e) {}
  });
  var started = false;
  // Called by a small script right after the static HTML (before any program code runs): translates the page and starts watching for new nodes.
  api.start = function () {
    if (started) return; started = true;
    wirePicker();
    apply(document);
    if (cur !== "en") refresh();
    if (window.MutationObserver && document.body) {
      new MutationObserver(function (muts) {
        if (!dict) return;                                           // English: nothing to translate
        applyAdded(muts);
      }).observe(document.body, { childList: true, subtree: true });
    }
  };
  if (document.readyState !== "loading") api.start(); else document.addEventListener("DOMContentLoaded", api.start);
})();
