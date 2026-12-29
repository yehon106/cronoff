/* Cronoff Phase 7i: back up and restore all tabs with a file (no account, works across domains and devices). */
(function () {
  "use strict";
  var H = window.CronoffLiveHost;
  if (!H || !H.all) return;
  var STR = {
    en: { none: "There is nothing to back up.", bad: "This is not a Cronoff backup file, or it is damaged.", ask: "Restore {n} tabs? Your current tabs are kept." },
    he: { none: "אין מה לגבות.", bad: "זה לא קובץ גיבוי של Cronoff, או שהוא פגום.", ask: "לשחזר {n} לשוניות? הלשוניות הנוכחיות יישארו." }
  };
  function t(k, n) { var l = window.CronoffI18n && window.CronoffI18n.lang === "he" ? "he" : "en"; return STR[l][k].replace("{n}", n); }
  var MAX_FILE = 5 * 1024 * 1024;

  function save() {
    var tabs = H.backupTabs();
    if (!tabs.length) { H.toast(t("none")); return; }
    var text = JSON.stringify({ app: "cronoff", v: 1, saved: new Date().toISOString(), tabs: tabs }, null, 1);
    if (window.cronoffAndroid) {
      var bytes = new TextEncoder().encode(text), bin = "";
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      window.cronoffAndroid.save("cronoff-backup.json", "application/json", btoa(bin));
      return;
    }
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = "cronoff-backup.json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function parse(text) {
    var d = JSON.parse(text);
    if (!d || d.app !== "cronoff" || d.v !== 1 || !Array.isArray(d.tabs) || !d.tabs.length) throw new Error("format");
    return d.tabs.map(function (x) {
      if (!x || typeof x.name !== "string" || typeof x.code !== "string") throw new Error("tab");
      var o = { name: x.name.slice(0, 80), code: x.code };   // the editor checks the rest (CronoffLiveHost.openTabs)
      ["stdin", "tests", "bps", "ch", "ls", "un", "ns"].forEach(function (k) { if (x[k] !== undefined) o[k] = x[k]; });
      return o;
    });
  }

  function restore() {
    var input = document.createElement("input");
    input.type = "file"; input.accept = ".json,application/json";
    input.addEventListener("change", function () {
      var f = input.files && input.files[0];
      if (!f) return;
      if (f.size > MAX_FILE) { H.toast(t("bad")); return; }
      f.text().then(function (text) {
        var tabs = parse(text);
        if (window.confirm(t("ask", tabs.length))) H.openTabs(tabs);
      }).catch(function () { H.toast(t("bad")); });
    });
    input.click();
  }

  window.CronoffBackup = { save: save, restore: restore, _t: { parse: parse } };
})();
