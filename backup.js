/* Cronoff Phase 7i: back up and restore all tabs with a file (no account, works across domains and devices). */
(function () {
  "use strict";
  var H = window.CronoffLiveHost;
  if (!H || !H.all) return;
  var STR = {
    none: function () { return window.t("backup.none", "There is nothing to back up."); },
    bad: function () { return window.t("backup.bad", "This is not a Cronoff backup file, or it is damaged."); },
    ask: function (n) { return window.t("backup.ask", "Restore {n} tabs? Your current tabs are kept.", { n: n }); }
  };
  var MAX_FILE = 5 * 1024 * 1024;

  function save() {
    var tabs = H.backupTabs();
    if (!tabs.length) { H.toast(STR.none()); return; }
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
      if (f.size > MAX_FILE) { H.toast(STR.bad()); return; }
      f.text().then(function (text) {
        var tabs = parse(text);
        if (window.confirm(STR.ask(tabs.length))) H.openTabs(tabs);
      }).catch(function () { H.toast(STR.bad()); });
    });
    input.click();
  }

  window.CronoffBackup = { save: save, restore: restore, _t: { parse: parse } };
})();
