// Audit B15: safe file arranging, checked CDN downloads, bundle version banners. Runs offline.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const { arrange } = require("../arrange-files.js");
const errors = [];
const check = (ok, why) => { if (!ok) errors.push(why); };
const text = (f) => fs.readFileSync(path.join(root, f), "utf8");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cronoff-arrange-"));
const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
const get = (f) => fs.readFileSync(path.join(dir, f), "utf8");
put("api/auth.js", "old"); put("api1auth.js", "new"); put("monitor/mine.txt", "keep");
const log = console.log; console.log = () => {};
arrange(dir, "1", false, false);
check(get("api/auth.js") === "old" && fs.existsSync(path.join(dir, "api1auth.js")), "an existing file must not be replaced without --force");
check(fs.existsSync(path.join(dir, "monitor/mine.txt")), "a folder with files in it must not be deleted");
arrange(dir, "1", false, true);
check(get("api/auth.js") === "new", "--force must replace the file");
console.log = log;
fs.rmSync(dir, { recursive: true, force: true });

// the pinned CDN hashes are the same in the page's workers and in the service worker
const table = (src, start) => src.slice(src.indexOf(start), src.indexOf("};", src.indexOf(start)));
const inRunners = [...table(text("runners.js"), "const CDN_SRI = {").matchAll(/"(https:[^"]+)": "(sha384-[^"]+)"/g)];
const sw = table(text("sw.js"), "const SRI = {");
const pyo = text("sw.js").match(/PYO_VERSION = "([^"]+)"/)[1];
check(inRunners.length === 16, "expected 16 pinned CDN files, found " + inRunners.length);
for (const [, url, hash] of inRunners) check(sw.includes(hash), "sw.js lacks the hash of " + url);
for (const f of ["pyodide.js", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) {
  check(inRunners.some(([, u]) => u.endsWith("/v" + pyo + "/full/" + f)), "no hash for the pinned Pyodide " + f);
}
const fallback = text("app.js").match(/PYODIDE_FALLBACK = "([^"]+)"/)[1];
check(inRunners.some(([, u]) => u === fallback + "pyodide.asm.wasm"), "no hash for the Pyodide fallback version");

for (const f of ["ts.js", "jscpp.js", "scheme.js", "prolog.js", "collab-lib.js", "vendor/codemirror/cm.js"]) {
  check(/^\/\*! Cronoff bundle \S+: .*@\d+\.\d+\.\d+/.test(text(f).split("\n")[0]), f + ": no version banner");
}

if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("audit low 3 checks passed");
