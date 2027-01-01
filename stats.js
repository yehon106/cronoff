/* Cronoff (made by yehon106): anonymous usage counts, and the hidden stats terminal.
   Open it by running a file named main.py whose only line is: open.term(7412) */
(function () {
  "use strict";
  var KEY = "cronoff-stats-day", SECRET = "open.term(7412)";
  // Automated browsers, local copies and "do not track" browsers are not counted.
  var off = navigator.webdriver || navigator.doNotTrack === "1" || navigator.globalPrivacyControl ||
    /^(localhost|127\.0\.0\.1|)$/.test(location.hostname);

  function post(body) {
    if (off || !navigator.onLine) return;
    try {
      fetch("/api/stats", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", "x-cronoff": "1" }, body: JSON.stringify(body) }).catch(function () {});
    } catch (e) {}
  }

  // One visit per browser per day. This file loads before the app saves anything, so a browser with no Cronoff data is new.
  try {
    var today = new Date().toISOString().slice(0, 10), last = localStorage.getItem(KEY);
    if (!off && navigator.onLine && last !== today) {
      var used = Object.keys(localStorage).some(function (k) { return /^(cronoff|pyro)/.test(k); });
      localStorage.setItem(KEY, today);
      post({ e: "visit", fresh: !last && !used });
    }
  } catch (e) {}

  /* ---------- terminal ---------- */
  var dlg, out, input, data;

  function print(text) { out.textContent += text + "\n"; out.scrollTop = out.scrollHeight; }
  function pad(v, n) { v = String(v); while (v.length < n) v = " " + v; return v; }
  function sum(n, name) { return data.days.slice(0, n).reduce(function (a, d) { return a + (d[name] || 0); }, 0); }

  function overview() {
    var t = data.total, a = data.accounts, more = a.more ? "+" : "";
    var row = function (label, name) { return label + pad(sum(1, name), 7) + pad(sum(7, name), 9) + pad(t[name] || 0, 10); };
    print("counting since " + (data.since || "now") + " (days are UTC)");
    print("");
    print("               today   7 days       all");
    print(row("new users   ", "new"));
    print(row("visits      ", "visits"));
    print(row("code runs   ", "runs"));
    print("");
    print("runs per visit (7 days): " + (sum(7, "visits") ? (sum(7, "runs") / sum(7, "visits")).toFixed(1) : "-"));
    print("returning visits (7 days): " + Math.max(0, sum(7, "visits") - sum(7, "new")));
    print("accounts: " + (a.password + a.google) + more + " (password " + a.password + ", Google " + a.google + ")");
    print("accounts with saved tabs: " + a.withSavedTabs + more);
  }
  function days() {
    print("day           new  visits    runs");
    data.days.forEach(function (d) { print(d.day + pad(d["new"] || 0, 5) + pad(d.visits || 0, 8) + pad(d.runs || 0, 8)); });
  }
  function langs() {
    var all = Object.keys(data.langs).sort(function (x, y) { return data.langs[y] - data.langs[x]; });
    if (!all.length) print("no runs yet");
    all.forEach(function (k) { print((k + "            ").slice(0, 12) + pad(data.langs[k], 8)); });
  }

  function load(then) {
    print("loading...");
    fetch("/api/stats?code=7412", { cache: "no-store" })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; }); })
      .then(function (j) { data = j; out.textContent = ""; then(); })
      .catch(function (e) { data = null; print("stats are not available: " + (navigator.onLine ? e.message : "you are offline")); });
  }

  function command(c) {
    print("> " + c);
    if (c === "exit") dlg.close();
    else if (c === "clear") out.textContent = "";
    else if (c === "refresh") load(overview);
    else if (c === "help") print("stats  days  langs  refresh  clear  exit");
    else if (c === "stats" || c === "days" || c === "langs") {
      var show = c === "days" ? days : c === "langs" ? langs : overview;
      if (data) show(); else load(show);
    } else if (c) print("unknown command (type help)");
  }

  function build() {
    dlg = document.createElement("dialog");
    dlg.setAttribute("aria-label", "Stats terminal");
    dlg.dir = "ltr";
    dlg.style.cssText = "width:min(640px,94vw);padding:12px;border:1px solid #2ea043;border-radius:8px;background:#0d1117;color:#7ee787;font:13px/1.5 ui-monospace,Consolas,monospace";
    out = document.createElement("pre");
    out.setAttribute("role", "log");
    out.tabIndex = 0;
    out.style.cssText = "margin:0 0 8px;height:min(360px,55vh);overflow:auto;white-space:pre;font:inherit";
    input = document.createElement("input");
    input.setAttribute("aria-label", "Command");
    input.autocomplete = "off";
    input.spellcheck = false;
    input.autocapitalize = "off";
    input.placeholder = "help";
    input.style.cssText = "box-sizing:border-box;width:100%;padding:8px;background:transparent;color:inherit;border:1px solid #30363d;border-radius:6px;font:inherit";
    input.addEventListener("keydown", function (e) {
      e.stopPropagation();   // editor shortcuts must not fire from here (Escape still closes the window)
      if (e.key !== "Enter") return;
      e.preventDefault();
      var c = input.value.trim().toLowerCase();
      input.value = "";
      command(c);
    });
    dlg.append(out, input);
    document.body.appendChild(dlg);
  }

  // Called by Run. Returns true when the program was the secret line, so nothing else should run.
  function tryOpen(name, code) {
    if (name !== "main.py" || String(code).trim() !== SECRET) return false;
    if (!dlg) build();
    if (!dlg.open) dlg.showModal();
    out.textContent = "";
    data = null;
    load(overview);
    input.focus();
    return true;
  }

  window.CronoffStats = { tryOpen: tryOpen, ran: function (lang) { post({ e: "run", lang: lang }); } };
})();
