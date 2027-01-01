// Which files make up the Cronoff website itself (the ones the desktop app bundles and keeps up to date). (made by yehon106)
"use strict";
const fs = require("fs"), path = require("path");
const SKIP = new Set(["api", "desktop", "local-server", "node_modules", "vendor", "vercel.json", "LICENSE", "app-manifest.json", "package.json", "package-lock.json",
  // build and diagnosis tools, and the Google Search Console proof: the website needs them, the apps do not
  "arrange-files.js", "make-android-app.js", "diag.html", "google4aa64fd960e00912.html"]);
// Folders (besides the top level) whose files belong to the site. Names are always written with "/" (i18n/en.json), on every system.
const SITE_DIRS = { i18n: /^[a-z]{2,3}(-[A-Za-z0-9]+)?\.json$/, screenshots: /^[a-z0-9-]+\.png$/ };   // screenshots: named in manifest.json
// top-level files: index.html, about.html, sw.js, icons, jscpp.js ... plus i18n/ and screenshots/
function listSiteFiles(root) {
  const files = fs.readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isFile() && !SKIP.has(d.name) && !d.name.startsWith(".") && !/\.(md|bat|sh|yml|yaml)$/i.test(d.name) && !/^SETUP/.test(d.name))
    .map((d) => d.name);
  for (const [dir, wanted] of Object.entries(SITE_DIRS)) {
    let inner = [];
    try { inner = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch (e) { continue; }   // no such folder: nothing to add
    for (const d of inner) if (d.isFile() && wanted.test(d.name)) files.push(dir + "/" + d.name);
  }
  return files.sort();
}
// Vendor folders committed in the repo (get-vendor.js downloads the others). The desktop and Android builds copy every one.
// tests/static.mjs fails when the site asks for a vendor folder that is in neither place.
const COMMITTED_VENDOR = ["acorn", "codemirror", "fonts", "jedi", "licenses", "prettier", "ruff", "sqlformatter", "typescript"];
function copyVendor(root, site) {
  for (const dir of COMMITTED_VENDOR) fs.cpSync(path.join(root, "vendor", dir), path.join(site, "vendor", dir), { recursive: true });
}
module.exports = { listSiteFiles, copyVendor, COMMITTED_VENDOR, SKIP, SITE_DIRS };
