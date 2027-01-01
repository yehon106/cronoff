// Cronoff Native shim: makes the existing Cronoff page talk to the Rust backend instead of a web server.
(function () {
  if (!window.__TAURI_INTERNALS__) return;
  const inv = (c, a) => window.__TAURI_INTERNALS__.invoke(c, a || {});
  window.cronoffDesktop = { isDesktop: true, native: true };
  window.cro = {
    invoke: inv,
    kill: (id) => inv("kill_run", { id }),
    installPkg: (lang, pkg) => inv("install_pkg", { lang, pkg }),
    addLanguage: (source) => inv("add_language", { source }),
    exportLanguage: (id) => inv("export_language", { id }),
    removeLanguage: (id) => inv("remove_language", { id }),
    replStart: (lang) => inv("repl_start", { lang }),
    replSend: (id, text) => inv("repl_send", { id, text }),
    replStop: (id) => inv("repl_stop", { id }),
    lspStart: (lang) => inv("lsp_start", { lang }),
    lspSend: (id, message) => inv("lsp_send", { id, message }),
    lspStop: (id) => inv("lsp_stop", { id }),
    on: (event, fn) => window.__TAURI_INTERNALS__.invoke("plugin:event|listen", {
      event, target: { kind: "Any" },
      handler: window.__TAURI_INTERNALS__.transformCallback((e) => fn(e.payload)),
    }),
  };
  const real = window.fetch.bind(window);
  const json = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json" } });
  let n = 0;
  const sandboxOn = () => { try { return localStorage.getItem("cro-sandbox") === "1"; } catch (e) { return false; } };
  const fail = (stderr) => json({ stdout: "", stderr: stderr + "\n", code: 127, note: "" });

  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    let p = url;
    try { p = new URL(url, location.href).pathname; } catch (e) {}
    if (p === "/api/run") {
      try {
        const list = await inv("list_languages");
        if (!init || !init.method || init.method === "GET") {
          const m = {}; list.forEach((l) => { m[l.id] = l.available; });
          return json({ ready: true, local: true, languages: m });
        }
        const b = JSON.parse(init.body || "{}");
        const L = list.find((x) => x.id === b.lang);
        if (!L) return json({ error: "bad-language", message: "Unknown language." }, 400);
        if (!String(b.code || "").trim()) return json({ error: "empty", message: "Nothing to run." }, 400);
        let note = "";
        if (!L.available) {
          if (!L.mise) return fail(L.name + " is not installed. Install one of: " + (L.bin || []).join(", ") + ".");
          if (!(await inv("mise_status"))) {
            if (!confirm(L.name + " is not installed. Install mise (a tool that downloads languages) now? Needs internet.")) return fail(L.name + " is not installed.");
            const r = await inv("install_mise");
            if (r.code !== 0) return fail("Could not install mise:\n" + r.stderr);
          }
          const r = await inv("ensure_runtime", { lang: L.id });
          if (r.code !== 0) return fail("Could not install " + L.mise + ":\n" + r.stderr);
          note = "Installed " + L.mise + " with mise.";
        }
        const id = "run-" + Date.now() + "-" + (++n);
        if (init.signal) init.signal.addEventListener("abort", () => inv("kill_run", { id }).catch(() => {}));
        const r = await inv("run_code", { id, lang: L.id, files: [{ name: "", content: b.code }], stdin: b.stdin || "", sandbox: sandboxOn() });
        return json({ stdout: r.stdout, stderr: r.stderr, code: r.code, note: [note, r.note].filter(Boolean).join(" ") });
      } catch (e) {
        return json({ error: "runner", message: String(e) }, 500);
      }
    }
    if (p === "/api/auth") return json({ ready: false, user: null });
    if (p.indexOf("/api/") === 0) return json({ error: "not found" }, 404);
    return real(input, init);
  };

  document.addEventListener("DOMContentLoaded", () => {
    const l = document.createElement("label");
    l.title = "Run code in Docker/Podman: no network, 512 MB, 1 CPU";
    l.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:99999;font:12px sans-serif;background:#222;color:#eee;padding:3px 8px;border-radius:6px;opacity:.85;cursor:pointer";
    const c = document.createElement("input");
    c.type = "checkbox"; c.checked = sandboxOn(); c.style.marginRight = "4px";
    c.addEventListener("change", () => { try { localStorage.setItem("cro-sandbox", c.checked ? "1" : "0"); } catch (e) {} });
    l.appendChild(c); l.appendChild(document.createTextNode("Sandbox"));
    document.body.appendChild(l);
  });
})();
