/* Cronoff: download the data this browser keeps for the site. Everything happens on this device. */
(function () {
  "use strict";
  // secrets (access code, live session keys and relay passwords) and a copy of the app's own texts
  var SKIP = /^(cronoff-access|cronoff-live-host|cronoff-live-signal|cronoff-lang-cache)$/;

  function local() {
    var out = {};
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (/^(cronoff|pyro)[-_]/.test(k) && !SKIP.test(k)) out[k] = localStorage.getItem(k);
    }
    return out;
  }

  // Reads the sync database only (tabs and saved versions). Never creates it, never touches the GitHub token database.
  function synced() {
    return new Promise(function (ok, no) {
      var r = indexedDB.open("cronoff-sync");
      r.onupgradeneeded = function () { r.transaction.abort(); };
      r.onerror = function (e) { e.preventDefault(); if (r.error && r.error.name === "AbortError") ok({}); else no(r.error); };
      r.onsuccess = function () {
        var db = r.result, names = Array.prototype.slice.call(db.objectStoreNames), out = {};
        if (!names.length) { db.close(); return ok(out); }
        var t = db.transaction(names, "readonly");
        names.forEach(function (n) { var q = t.objectStore(n).getAll(); q.onsuccess = function () { out[n] = q.result; }; });
        t.oncomplete = function () { db.close(); ok(out); };
        t.onerror = t.onabort = function () { db.close(); no(t.error); };
      };
    });
  }

  function save(text) {
    var name = "cronoff-my-data.json";
    if (window.cronoffAndroid) {
      var bytes = new TextEncoder().encode(text), bin = "";
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      window.cronoffAndroid.save(name, "application/json", btoa(bin));
      return;
    }
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  document.getElementById("export").addEventListener("click", function () {
    var state = document.getElementById("state"), data = { app: "cronoff", kind: "my-data", saved: new Date().toISOString() }, missed = [];
    try { data.localStorage = local(); } catch (e) { data.localStorage = {}; missed.push("settings and tabs"); }
    synced().catch(function () { missed.push("saved versions"); return {}; }).then(function (db) {
      data.savedVersions = db;
      if (missed.length) data.notRead = missed;
      save(JSON.stringify(data, null, 1));
      state.textContent = missed.length ? "Saved, but this browser would not give: " + missed.join(", ") + "." : "Saved.";
    });
  });
})();
