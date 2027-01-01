// Audit Medium part 4: app packages, manifest screenshots, and one Download click = one file.
// Start the local server first (node local-server/cronoff-server.js --port 3000). Needs: cd tests && npm ci
import fs from "node:fs";
import { createRequire } from "node:module";
import { chromium, devices } from "playwright";
import { quiet, until } from "./harness.mjs";

const require = createRequire(import.meta.url);
const { listSiteFiles, COMMITTED_VENDOR } = require("../local-server/site-files.js");
const errors = [];
const check = (ok, why) => { if (!ok) errors.push(why); };

const files = listSiteFiles(".");
for (const f of ["arrange-files.js", "make-android-app.js", "diag.html", "google4aa64fd960e00912.html"]) check(!files.includes(f), "app packages must not contain " + f);
check(fs.existsSync("google4aa64fd960e00912.html"), "the Google verification file must stay in the repo");
for (const s of JSON.parse(fs.readFileSync("manifest.json", "utf8")).screenshots) check(files.includes(s.src), "app packages are missing " + s.src);
check(COMMITTED_VENDOR.includes("licenses") && fs.existsSync("vendor/licenses/THIRD-PARTY-NOTICES.txt"), "apps must ship the third-party notices");
check(fs.readFileSync("desktop/updater.js", "utf8").includes("(?:i18n|screenshots)"), "the desktop updater must accept screenshots/");

const browser = await chromium.launch();
for (const [name, options] of [["desktop", {}], ["Pixel 7", devices["Pixel 7"]]]) {
  const context = await browser.newContext({ ...options, acceptDownloads: true });
  const page = await context.newPage();
  let count = 0;
  page.on("download", () => count++);
  await page.goto("http://localhost:3000/");
  await page.waitForSelector(".cm-content");
  await page.waitForFunction(() => window.CronoffShare);
  await page.evaluate(() => document.getElementById("download").click());
  await until(() => count, name + ": a download");
  await quiet();   // a second file must not arrive
  check(count === 1, name + ": Download saved " + count + " files, expected 1");
  await context.close();
}
await browser.close();
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("audit medium 4 checks passed");
