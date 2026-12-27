// Static regression checks, no browser. Run from the repo root: node tests/static.mjs
import fs from "node:fs";
import vm from "node:vm";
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
for (const [file, text] of makeLangPages()) check(fs.existsSync(file) && read(file) === text, file + " is out of date: run node tools/make-lang-pages.mjs");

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

if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("static checks passed");
