#!/usr/bin/env node
// Cronoff: download the language runtimes (Python, SQL, Lua, optionally Ruby) so they are served from YOUR site / your PC
// instead of from a public CDN. That is what makes "Failed to load Python" go away: a school network, an outage or a
// blocked CDN can no longer stop them. (made by yehon106)
//
//   node local-server/get-vendor.js [--out DIR] [--ruby] [--soft] [--force] [--quiet]
//
// Runs automatically: on Vercel at every deploy (see vercel.json), when the local server starts, and when the desktop app is built.
// Everything comes from the npm registry. Each download and each file is checked against the hashes pinned below,
// including files that are already there. A file that does not match is removed and downloaded again.
// To change a version: update the version, the integrity value (npm view NAME@VERSION dist.integrity) and the SHA-256 of each file.
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib"), crypto = require("crypto");

const PYODIDE = "0.26.4";          // keep these versions in sync with the ones named in index.html and sw.js
const PYODIDE_CDN = "https://cdn.jsdelivr.net/pyodide/v" + PYODIDE + "/full/";
const PACKAGES = [
  { name: "pyodide", version: PYODIDE, out: "pyodide", files: { "package/pyodide.js": "pyodide.js", "package/pyodide.asm.js": "pyodide.asm.js", "package/pyodide.asm.wasm": "pyodide.asm.wasm", "package/python_stdlib.zip": "python_stdlib.zip", "package/pyodide-lock.json": "pyodide-lock.json" },
    integrity: "sha512-z2CHsjVlhhJi5tYBF0AYAfNEPo3zq/z+xOpFtk1tweJkRaTqU4UK/7pLvo8DBU2VDPH31vB3pSI+8fnoqrVrFg==",
    sha256: { "pyodide.js": "c0069107621d5b942a659e737a12e774cc0451feaa2256f475d72e071d844ec7", "pyodide.asm.js": "919560652ed3dad3707cb3a394785da1e046fb13dc0defa162058ff230cb7eed", "pyodide.asm.wasm": "b7e66a19427a55010ac3367c1b6c64b893f9826f783412945fdf0c3337f3bc94", "python_stdlib.zip": "72894522b791858b9d613ac786b951d8b5094035dcf376313ea24a466810f336", "pyodide-lock.json": "b914fee9c3a17e381fb6bec73fe2c52604eec308b59548e79031bde120336c9c" } },
  { name: "sql.js", version: "1.14.2", out: "sqljs", files: { "package/dist/sql-wasm.js": "sql-wasm.js", "package/dist/sql-wasm.wasm": "sql-wasm.wasm" },
    integrity: "sha512-3ZGPovObMFrdw79zrUHbfdE/DLIsy8jdNdssmMSQuRAymedU6q84asPt0kgiqrdMYlPegDItiIMfmIXzZnYFcw==",
    sha256: { "sql-wasm.js": "f1c84000dbc856c9d87f4f3aabc4d3654bd436165db4be3da13751db3a9c20d7", "sql-wasm.wasm": "38c14f6e379210bc942bdc4ebca44e7bfdb4318ecc1c72ca666a28fdce96670a" } },
  { name: "wasmoon", version: "1.16.0", out: "wasmoon", files: { "package/dist/index.js": "index.js", "package/dist/glue.wasm": "glue.wasm" },
    integrity: "sha512-FlRLb15WwAOz1A9OQDbf6oOKKSiefi5VK0ZRF2wgH9xk3o5SnU11tNPaOnQuAh1Ucr66cwwvVXaeVRaFdRBt5g==",
    sha256: { "index.js": "dc2dcf019449008bb224370052473dc760db28b3ba14fc604e1ca3e8646af35d", "glue.wasm": "95f3f19ddb740125883bc41d5ec670cd0828e7b58c8bdad385323cbff497b55c" } },
  { name: "@ruby/3.4-wasm-wasi", version: "2.8.1", out: "ruby", optional: true, files: { "package/dist/browser.umd.js": "browser.umd.js", "package/dist/ruby+stdlib.wasm": "ruby+stdlib.wasm" },
    integrity: "sha512-lxID0PK2uj669VryTSytMQ9+HflzZgFyzKXLJH+tTOLYOK+VxUjUL8eae0UmCchrhmH1lODfkPPS68MB36uv7A==",
    sha256: { "browser.umd.js": "baf113b0b8d0fc74bf6dbcb360ab0b97bae002a8de0ee1a4c381a4de4c5495a8", "ruby+stdlib.wasm": "338830982f0827c09a43408f5cabef30bf28169cda9954df25a57897111877f8" } },
];

async function getBuffer(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error("HTTP " + r.status + " for " + url);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { last = e; await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); }
  }
  throw last;
}
// the files of a .tgz, as { "package/x": Buffer } for the wanted names only
function untar(tgz, wanted) {
  const tar = zlib.gunzipSync(tgz), out = {};
  let off = 0, longName = null;
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    let name = h.toString("utf8", 0, 100).replace(/\0.*$/, "");
    const prefix = h.toString("utf8", 345, 500).replace(/\0.*$/, "");
    const size = parseInt(h.toString("utf8", 124, 136).replace(/\0.*$/, "").trim() || "0", 8), type = String.fromCharCode(h[156] || 48);
    off += 512;
    const data = tar.subarray(off, off + size);
    off += Math.ceil(size / 512) * 512;
    if (type === "L") { longName = data.toString("utf8").replace(/\0.*$/, ""); continue; }   // GNU long file name
    if (longName) { name = longName; longName = null; } else if (prefix) name = prefix + "/" + name;
    if (type === "0" || type === "\0") if (wanted.includes(name)) out[name] = Buffer.from(data);
  }
  return out;
}
// Packages such as numpy stay on the public CDN (they are big and rarely needed); their addresses are written into the lock file in full.
function rewriteLock(buf) {
  const lock = JSON.parse(buf.toString("utf8"));
  for (const k of Object.keys(lock.packages)) {
    const f = lock.packages[k].file_name;
    if (f && !/^https?:/.test(f)) lock.packages[k].file_name = PYODIDE_CDN + f;
  }
  return Buffer.from(JSON.stringify(lock));
}
const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");
async function fetchPackage(p, outRoot, log) {
  const base = p.name.split("/").pop();
  const tgz = await getBuffer("https://registry.npmjs.org/" + p.name + "/-/" + base + "-" + p.version + ".tgz");
  if ("sha512-" + crypto.createHash("sha512").update(tgz).digest("base64") !== p.integrity)
    throw new Error("the download of " + p.name + " does not match its pinned hash; refusing to use it");
  const files = untar(tgz, Object.keys(p.files));
  // every file is checked before any file is written
  const ready = Object.entries(p.files).map(([src, dst]) => {
    if (!files[src]) throw new Error(p.name + " is missing " + src);
    const data = p.name === "pyodide" && dst === "pyodide-lock.json" ? rewriteLock(files[src]) : files[src];
    if (sha256(data) !== p.sha256[dst]) throw new Error(p.name + ": " + dst + " does not match its pinned hash; refusing to use it");
    return [dst, data];
  });
  const dir = path.join(outRoot, p.out);
  fs.mkdirSync(dir, { recursive: true });
  for (const [dst, data] of ready) {
    const tmp = path.join(dir, dst + ".part");
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, path.join(dir, dst));
  }
  log("  ok  " + p.name + "@" + p.version + "  (" + (ready.reduce((a, [, b]) => a + b.length, 0) / 1048576).toFixed(1) + " MB)");
}
// true when every file of the package is there and matches. Damaged or changed files are removed, so they are never served.
function have(p, outRoot, log) {
  let all = true;
  for (const dst of Object.values(p.files)) {
    const file = path.join(outRoot, p.out, dst);
    let data;
    try { data = fs.readFileSync(file); } catch { all = false; continue; }
    if (sha256(data) === p.sha256[dst]) continue;
    all = false;
    log("  removed  " + p.out + "/" + dst + ": it does not match its pinned hash");
    try { fs.unlinkSync(file); } catch {}
  }
  return all;
}
// Makes sure the runtime files exist. Returns { ok:[names], failed:[{name, error}] }. Never throws.
async function ensureVendor(opts = {}) {
  const outRoot = path.resolve(opts.out || path.join(__dirname, "..", "vendor")), log = opts.quiet ? () => {} : opts.log || console.log;
  const res = { ok: [], failed: [] };
  let manifest = {};
  try { manifest = JSON.parse(fs.readFileSync(path.join(outRoot, "manifest.json"), "utf8")); } catch {}
  for (const p of PACKAGES) {
    if (p.optional && !opts.ruby) continue;
    const good = have(p, outRoot, log);
    if (good && !opts.force) { manifest[p.name] = p.version; res.ok.push(p.name); continue; }
    try { await fetchPackage(p, outRoot, log); manifest[p.name] = p.version; res.ok.push(p.name); }
    catch (e) {
      if (!good) delete manifest[p.name];
      res.failed.push({ name: p.name, error: String((e && e.message) || e) }); log("  FAILED  " + p.name + ": " + ((e && e.message) || e));
    }
  }
  try { fs.mkdirSync(outRoot, { recursive: true }); fs.writeFileSync(path.join(outRoot, "manifest.json"), JSON.stringify(manifest, null, 1)); } catch {}
  return res;
}
module.exports = { ensureVendor, PACKAGES, PYODIDE };

if (require.main === module) {
  const a = process.argv.slice(2), i = a.indexOf("--out");
  const opts = { out: i >= 0 ? a[i + 1] : undefined, ruby: a.includes("--ruby"), force: a.includes("--force"), quiet: a.includes("--quiet") };
  console.log("Cronoff: getting the language runtimes (served from your own site, so no CDN can break them)...");
  ensureVendor(opts).then((r) => {
    console.log(r.failed.length ? "Some downloads failed; Cronoff will fall back to the public CDN for those." : "Done.");
    process.exit(r.failed.length && !a.includes("--soft") ? 1 : 0);
  });
}
