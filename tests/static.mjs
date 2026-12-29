// Static regression checks, no browser. Run from the repo root: node tests/static.mjs
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import { checkData } from "../tools/check-data.mjs";
import { makeLangPages } from "../tools/make-lang-pages.mjs";

const errors = [];
const check = (ok, why) => { if (!ok) errors.push(why); };
const read = (f) => fs.readFileSync(f, "utf8");
const html = read("index.html"), sw = read("sw.js");

const head = html.slice(html.indexOf("<head>") + 6).trimStart().split("\n");
check(head[0].includes("sentry-cdn.com"), "Sentry script must be the first line after <head>");
check((head[1] || "").includes("Sentry DSN"), "Sentry DSN comment must follow the script");
check(html.includes('<link rel="canonical" href="https://cronoff.vercel.app/">'), "canonical link missing or changed");

const list = sw.match(/const OPTIONAL = \[([^\]]*)\]/);
check(!!list, "OPTIONAL list not found in sw.js");
for (const p of list ? JSON.parse("[" + list[1] + "]") : []) check(fs.existsSync("." + p), "sw.js lists a missing file: " + p);
for (const m of html.matchAll(/<script src="\/?([a-z0-9-]+\.js)"[^>]*><\/script>/g)) check(sw.includes('"/' + m[1] + '"'), "not saved for offline use: " + m[1]);

const version = (sw.match(/cronoff-app-v(\d+)/) || [])[1];
for (const p of ["style.css", "runners.js", "layout.js", "app.js"]) {
  check(html.includes('"/' + p + "?v=" + version + '"'), "index.html must load /" + p + "?v=" + version);
  check(sw.includes('"/' + p + '"'), "not saved for offline use: " + p);
}
check(sw.includes('p + "?v=' + version + '"'), "SPLIT in sw.js has an old ?v= number");
errors.push(...checkData("."));
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }   // bad About texts would also stop the page generator
for (const [file, text] of makeLangPages()) check(fs.existsSync(file) && read(file) === text, file + " is out of date: run node tools/make-lang-pages.mjs");

// Audit part 5
check(fs.existsSync("404.html") && read("404.html").includes('href="/"'), "404.html with a link home is missing");
check(!/15 ?MB/.test(html + read("app.js")), "old Jedi download size (15 MB) is back");
check(read("app.js").includes("BIG_FIRST = { rb: 30 }") && sw.includes("about 30 MB"), "Ruby download size differs between app.js and sw.js");

for (const f of fs.readdirSync(".").filter((f) => f.endsWith(".js"))) {
  try { new vm.Script(read(f), { filename: f }); } catch (e) { errors.push(f + ": " + e.message); }
}
for (const dir of [".", "i18n"]) for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const text = read(dir + "/" + f);
  if (text.trim()) try { JSON.parse(text); } catch (e) { errors.push(f + ": " + e.message); }
}

for (const s of JSON.parse(read("manifest.json")).screenshots || []) {
  const png = fs.existsSync(s.src) ? fs.readFileSync(s.src) : null;
  check(png && png.readUInt32BE(16) + "x" + png.readUInt32BE(20) === s.sizes, "manifest screenshot missing or wrong size: " + s.src);
}

// Desktop and Android builds: every vendor folder the site asks for is downloaded (get-vendor.js) or copied (site-files.js).
const { COMMITTED_VENDOR } = createRequire(import.meta.url)("../local-server/site-files.js");
const fetched = [...read("local-server/get-vendor.js").matchAll(/out: "([a-z]+)", (?:optional: true, )?files:/g)].map((m) => m[1]);
for (const f of ["index.html", "app.js", "layout.js", "runners.js", "sw.js"]) for (const m of read(f).matchAll(/vendor\/([a-z]+)\//g))
  check(COMMITTED_VENDOR.includes(m[1]) || fetched.includes(m[1]), f + ": vendor/" + m[1] + " is missing from the desktop and Android builds");
for (const dir of COMMITTED_VENDOR) check(fs.existsSync("vendor/" + dir), "vendor/" + dir + " is listed but not in the repo");
for (const f of ["desktop/scripts/prepare-site.js", "make-android-app.js"]) check(read(f).includes("copyVendor(root, site)"), f + " must copy the committed vendor folders");

// Every test file runs in CI (static.mjs and i18n-check.mjs have their own lines there).
const workflow = read(".github/workflows/test.yml");
for (const f of fs.readdirSync("tests").filter((f) => f.endsWith(".mjs"))) check(new RegExp("(^|[ /])" + f.replace(/\.mjs$/, "") + "([ ;]|\\.mjs|$)", "m").test(workflow), "tests/" + f + " does not run in CI");

if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("static checks passed");
