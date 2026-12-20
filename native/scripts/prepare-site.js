// Copies the cronoff website into native/site (the Tauri frontend). Run from native/ inside the cronoff repo.
"use strict";
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..", ".."), site = path.resolve(__dirname, "..", "site");
fs.rmSync(site, { recursive: true, force: true });
fs.mkdirSync(site, { recursive: true });
const { listSiteFiles } = require(path.join(root, "local-server", "site-files.js"));
for (const name of listSiteFiles(root)) { fs.mkdirSync(path.dirname(path.join(site, name)), { recursive: true }); fs.copyFileSync(path.join(root, name), path.join(site, name)); }   // names like i18n/en.json sit in a folder
fs.cpSync(path.join(root, "vendor"), path.join(site, "vendor"), { recursive: true });
fs.mkdirSync(path.resolve(__dirname, "..", "src-tauri"), { recursive: true });
fs.copyFileSync(path.join(root, "icon-512.png"), path.resolve(__dirname, "..", "src-tauri", "app-icon.png"));

// Native languages from the config folder (window.__croExtra) get entries in the language picker.
const idx = path.join(site, "index.html");
let html = fs.readFileSync(idx, "utf8");
const marker = '"println print readLine String Int Double Boolean List MutableList Map mapOf listOf arrayOf main");';
if (html.split(marker).length !== 2) { console.error("Could not find the place to add native languages in index.html"); process.exit(1); }
html = html.replace(marker, marker + `
  if (window.__croExtra) {
    const taken = new Set(), rem = new Set();
    for (const k in LANGS) { (LANGS[k].exts || []).forEach((e) => taken.add(e)); if (LANGS[k].remote) rem.add(LANGS[k].remote); }
    for (const x of window.__croExtra) if (!taken.has(x.ext) && !rem.has(x.id)) { LANGS["n_" + x.id] = remote(x.name, x.ext, x.id, "text/plain", "", ""); taken.add(x.ext); }
  }`);
fs.writeFileSync(idx, html);
require(path.join(root, "local-server", "get-vendor.js")).ensureVendor({ out: path.join(site, "vendor"), ruby: true }).then((r) => {
  if (r.failed.length) { console.error("Could not download: " + r.failed.map((f) => f.name).join(", ")); process.exit(1); }
  if (!fs.existsSync(path.join(site, "index.html"))) { console.error("Missing index.html"); process.exit(1); }
  console.log("Site ready: " + fs.readdirSync(site).length + " items in native/site");
});
