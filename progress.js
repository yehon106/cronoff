/* Cronoff Phase 7h: streak, daily challenge, score, learning path, sharing and friends. No server: everything stays on this device. */
(function () {
  "use strict";
  var LIVE = "https://cronoff.vercel.app/", META = "cronoff-meta", PROG = "cronoff-progress";
  var STR = {
    en: { btn: "Progress", title: "Your progress", score: "Score", streak: "Day streak", daily: "Daily challenge", solve: "Solve today's", done: "✓ Done today", path: "Learning path", l1: "Level 1: Basics", l2: "Level 2: Building blocks", l3: "Level 3: Problem solving", friends: "Friends", none: "No friends yet. Send your results; when a friend sends theirs, open the link here.", you: "You", name: "Your name", share: "Share my results", app: "Share Cronoff", close: "Close", copied: "Link copied", manual: "Copy this link:", bad: "That results link is damaged.", msg: "My Cronoff score: {s}, streak: {k} days. Can you beat it?", appMsg: "Cronoff: run code in your browser.", days: "{k} days", on: "as of {d}", load: "Could not load. Connect once, then it works offline." },
    he: { btn: "התקדמות", title: "ההתקדמות שלך", score: "ניקוד", streak: "רצף ימים", daily: "האתגר היומי", solve: "לפתור את האתגר של היום", done: "✓ בוצע היום", path: "מסלול למידה", l1: "רמה 1: יסודות", l2: "רמה 2: אבני בניין", l3: "רמה 3: פתרון בעיות", friends: "חברים", none: "אין עדיין חברים. שלחו את התוצאות שלכם; כשחבר ישלח את שלו, פתחו את הקישור כאן.", you: "אני", name: "השם שלך", share: "שיתוף התוצאות שלי", app: "שיתוף Cronoff", close: "סגירה", copied: "הקישור הועתק", manual: "העתיקו את הקישור:", bad: "קישור התוצאות פגום.", msg: "הניקוד שלי ב-Cronoff: {s}, רצף: {k} ימים. אפשר לנצח?", appMsg: "Cronoff: להריץ קוד בדפדפן.", days: "{k} ימים", on: "נכון ל-{d}", load: "הטעינה נכשלה. התחברו פעם אחת ואז זה יעבוד גם בלי רשת." }
  };
  function lang() { return window.CronoffI18n && window.CronoffI18n.lang === "he" ? "he" : "en"; }
  function t(k, v) { return STR[lang()][k].replace(/\{(\w)\}/g, function (m, x) { return v[x]; }); }
  function read(key) { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } }
  function meta() { var m = read(META); return { days: m.days || {}, daily: m.daily || {}, friends: Array.isArray(m.friends) ? m.friends : [], name: m.name || "" }; }
  function save(m) { try { localStorage.setItem(META, JSON.stringify(m)); } catch (e) {} }
  function day(d) { d = d || new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  var challenges = [], lessons = [], titles = {}, chTitles = {}, loaded = "";

  function getJson(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }
  function load() {
    var l = lang();
    if (loaded === l) return Promise.resolve();
    return Promise.all([getJson("lessons.json"), getJson("challenges.json"), getJson("lessons." + l + ".json"), getJson("challenges." + l + ".json")]).then(function (a) {
      lessons = a[0].lessons; challenges = a[1].challenges; titles = a[2]; chTitles = a[3]; loaded = l;
    });
  }
  // The same challenge for everyone on the same calendar date.
  function dailyId() { var d = new Date(); return challenges[Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) % challenges.length].id; }
  function activeDays(m) {
    var p = read(PROG), set = Object.assign({}, m.days);
    [p.ls, p.ch].forEach(function (o) { Object.keys(o || {}).forEach(function (id) { set[day(new Date(o[id]))] = 1; }); });
    return set;
  }
  function streak(m) {
    var set = activeDays(m), d = new Date(), n = 0;
    d.setHours(12, 0, 0, 0);
    if (!set[day(d)]) d.setDate(d.getDate() - 1);   // today is still open: yesterday keeps the streak alive
    while (set[day(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function score(m) {
    var p = read(PROG), pts = { easy: 20, medium: 30, hard: 50 };
    var s = Object.keys(p.ls || {}).length * 10 + Object.keys(m.daily).length * 15;
    Object.keys(p.ch || {}).forEach(function (id) { var c = challenges.find(function (x) { return x.id === id; }); if (c) s += pts[c.level] || 20; });
    return s;
  }
  window.addEventListener("cronoff-solved", function (e) {
    var m = meta(), today = day(), d = e.detail || {};
    m.days[today] = 1; save(m);
    load().then(function () { if (d.kind === "ch" && d.id === dailyId()) { var n = meta(); n.daily[today] = d.id; save(n); } if (dlg.open) draw(); }).catch(function () {});
  });

  /* ----- friend links: #vs=<base64url JSON> ----- */
  function pack(o) { return btoa(String.fromCharCode.apply(null, new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function unpack(s) {
    var o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), function (c) { return c.charCodeAt(0); })));
    var name = String(o.n || "").replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 24);
    var ok = function (x) { return Number.isInteger(x) && x >= 0 && x < 1e6; };
    if (!name || !ok(o.s) || !ok(o.k) || !/^\d{4}-\d\d-\d\d$/.test(o.d)) throw new Error("bad");
    return { n: name, s: o.s, k: o.k, d: o.d };
  }
  function fromHash() {
    if (location.hash.indexOf("#vs=") !== 0 || location.hash.length > 600) return;
    var bad = false;
    try {
      var f = unpack(location.hash.slice(4)), m = meta();
      m.friends = [f].concat(m.friends.filter(function (x) { return x.n !== f.n; })).slice(0, 10); save(m);
    } catch (e) { bad = true; }
    history.replaceState(null, "", location.pathname + location.search);
    open().then(function () { if (bad) note.textContent = t("bad"); });
  }

  /* ----- the window ----- */
  function mk(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
  function button(text, fn, cls) { var b = mk("button", text, cls); b.type = "button"; b.onclick = fn; return b; }
  var dlg = mk("dialog"), body = mk("div"), note = mk("p"), link = mk("input");
  dlg.id = "pgDlg"; note.id = "pgNote"; note.setAttribute("role", "status");
  link.id = "pgUrl"; link.readOnly = true; link.hidden = true; link.dir = "ltr";
  dlg.append(body, note, link);
  var css = mk("style", "#pgDlg .pgList{display:flex;flex-direction:column;gap:4px;max-height:30vh;overflow:auto}#pgDlg .pgList button{text-align:start}#pgDlg input{width:100%;box-sizing:border-box}#pgDlg h3{margin:12px 0 6px}");

  function send(text, url) {
    note.textContent = ""; link.hidden = true;
    var copy = function () {
      var manual = function () { note.textContent = t("manual"); link.value = url; link.hidden = false; link.select(); };
      if (!navigator.clipboard) return manual();
      navigator.clipboard.writeText(url).then(function () { note.textContent = t("copied"); }, manual);
    };
    if (navigator.share) navigator.share({ title: "Cronoff", text: text, url: url }).catch(function (e) { if (e.name !== "AbortError") copy(); });
    else copy();
  }
  function draw() {
    var m = meta(), s = score(m), k = streak(m), done = !!m.daily[day()], p = read(PROG).ls || {};
    body.textContent = ""; dlg.dir = lang() === "he" ? "rtl" : "ltr";
    var h = mk("h2", t("title"));
    var stats = mk("p", t("score") + ": " + s + " · " + t("streak") + ": " + k); stats.id = "pgStats";
    var id = dailyId(), daily = mk("div");
    daily.append(mk("h3", t("daily") + ": " + ((chTitles[id] || {}).title || id)));
    if (done) daily.append(mk("p", t("done")));
    var go = button(t("solve"), function () { dlg.close(); window.CronoffTests.openChallenge(id, "py"); }, "primary"); go.id = "pgDaily"; daily.append(go);
    body.append(h, stats, daily, mk("h3", t("path")));
    var list = mk("div", null, "pgList"); list.id = "pgPath";
    [[0, 8, "l1"], [8, 18, "l2"], [18, lessons.length, "l3"]].forEach(function (g) {
      var part = lessons.slice(g[0], g[1]);
      if (!part.length) return;
      list.append(mk("strong", t(g[2]) + " (" + part.filter(function (l) { return p[l.id]; }).length + "/" + part.length + ")"));
      part.forEach(function (l) { list.append(button((p[l.id] ? "✓ " : "") + ((titles[l.id] || {}).title || l.id), function () { dlg.close(); window.CronoffTests.openLesson(l.id); })); });
    });
    body.append(list, mk("h3", t("friends")));
    var rows = m.friends.concat([{ n: t("you"), s: s, k: k }]).sort(function (a, b) { return b.s - a.s; });
    if (!m.friends.length) body.append(mk("p", t("none")));
    var board = mk("ol"); board.id = "pgBoard";
    rows.forEach(function (f) { var li = mk("li"), who = mk("bdi", f.n); li.append(who, " · " + f.s + " · " + t("days", { k: f.k }) + (f.d ? " · " + t("on", { d: f.d }) : "")); board.append(li); });
    body.append(board);
    var name = mk("input"); name.id = "pgName"; name.maxLength = 24; name.value = m.name; name.placeholder = t("name"); name.setAttribute("aria-label", t("name")); name.dir = "auto";
    name.oninput = function () { var n = meta(); n.name = name.value; save(n); };
    var row = mk("div", null, "row");
    var res = button(t("share"), function () {
      var who = name.value.trim() || "?";
      send(t("msg", { s: s, k: k }), LIVE + "#vs=" + pack({ n: who, s: s, k: k, d: day() }));
    }, "primary"); res.id = "pgShare";
    var app = button(t("app"), function () { send(t("appMsg"), LIVE); }); app.id = "pgApp";
    row.append(button(t("close"), function () { dlg.close(); }), app, res);
    body.append(name, row);
  }
  function open() {
    note.textContent = ""; link.hidden = true;
    if (!dlg.open) { body.textContent = ""; dlg.showModal(); }
    return load().then(draw).catch(function (e) { console.warn(e); body.textContent = ""; body.append(mk("p", t("load")), button(t("close"), function () { dlg.close(); })); });
  }

  var after = document.getElementById("chBtn");
  if (!after) return;
  var btn = button(t("btn"), open); btn.id = "pgBtn";
  after.after(btn);
  document.head.append(css); document.body.append(dlg);
  if (window.CronoffI18n) window.CronoffI18n.onChange(function () { btn.textContent = t("btn"); if (dlg.open) open(); });
  window.addEventListener("hashchange", fromHash);
  fromHash();
})();
